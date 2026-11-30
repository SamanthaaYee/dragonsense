import { isFullHd } from './selectRecordingFormat.ts';
import type { FrameSize, SavedVideoRecording, SelectedRecordingFormat, VideoFinishReason } from './types.ts';
import { buildVideoFileTarget, createVideoId, type VideoFileTarget } from './videoFile.ts';

export type ReadyRecordingFormat = Extract<SelectedRecordingFormat, { available: true }>;

export type RecordingState = {
  readonly status: 'idle' | 'starting' | 'recording' | 'stopping';
  readonly error: string | null;
  readonly lastSaved: SavedVideoRecording | null;
};

export const idleRecordingState: RecordingState = { status: 'idle', error: null, lastSaved: null };

export type RecordingHandlers = {
  onFinished: (filePath: string, reason: VideoFinishReason) => void;
  onError: (error: Error) => void;
};

/** Native recorder operations. Tests supply a fake; the hook adapts Vision Camera. */
export type ActiveVideoRecorder = {
  recordedDurationSeconds: () => number;
  start: (handlers: RecordingHandlers) => Promise<void>;
  stop: () => Promise<void>;
  cancel: () => Promise<void>;
};

export type VideoRecordingSink = {
  prepare: (filePath: string) => Promise<ActiveVideoRecorder>;
};

type StopWait = {
  promise: Promise<SavedVideoRecording>;
  resolve: (video: SavedVideoRecording) => void;
  reject: (error: Error) => void;
};

export class VideoRecordingController {
  private state: RecordingState = idleRecordingState;
  private recorder: ActiveVideoRecorder | null = null;
  private pending: {
    startedAtMs: number;
    recordingReadyAtMs: number;
    workoutId: string;
    target: VideoFileTarget;
  } | null = null;
  private stopRequested = false;
  private stopWait: StopWait | null = null;
  private disposed = false;
  private readonly listeners = new Set<(state: RecordingState) => void>();
  private readonly format: ReadyRecordingFormat;
  private readonly sink: VideoRecordingSink;
  private readonly readResolution: () => FrameSize | undefined;
  private readonly allocateTarget: (startedAtMs: number, id: string) => VideoFileTarget;
  private readonly now: () => number;
  private readonly allocateId: () => string;

  constructor(
    format: ReadyRecordingFormat,
    sink: VideoRecordingSink,
    readResolution: () => FrameSize | undefined = () => undefined,
    allocateTarget: (startedAtMs: number, id: string) => VideoFileTarget = (startedAtMs, id) =>
      buildVideoFileTarget('file:///videos', startedAtMs, id),
    now: () => number = Date.now,
    allocateId: () => string = createVideoId,
  ) {
    this.format = format;
    this.sink = sink;
    this.readResolution = readResolution;
    this.allocateTarget = allocateTarget;
    this.now = now;
    this.allocateId = allocateId;
  }

  getState(): RecordingState {
    return this.state;
  }

  subscribe(listener: (state: RecordingState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(workoutId?: string): Promise<void> {
    if (this.disposed) throw new Error('The video recorder has been closed.');
    if (this.state.status !== 'idle') throw new Error('A video recording is already in progress.');

    this.update({ status: 'starting', error: null, lastSaved: this.state.lastSaved });
    const startedAtMs = this.now();
    const workout = workoutId ?? this.allocateId();
    const target = this.allocateTarget(startedAtMs, workout);
    this.pending = { startedAtMs, recordingReadyAtMs: startedAtMs, workoutId: workout, target };

    try {
      const size = this.readResolution();
      if (size && !isFullHd(size)) {
        throw new Error('The rear camera is not configured for 1080p.');
      }
      const recorder = await this.sink.prepare(target.filePath);
      this.recorder = recorder;
      if (this.disposed) {
        await recorder.cancel().catch(() => undefined);
        this.recorder = null;
        return;
      }
      await recorder.start({
        onFinished: (filePath, reason) => this.handleFinished(filePath, reason),
        onError: (error) => this.handleError(error),
      });
      if (this.pending) this.pending = { ...this.pending, recordingReadyAtMs: this.now() };
      this.update({ status: 'recording', error: null, lastSaved: this.state.lastSaved });
      if (this.stopRequested) {
        this.stopRequested = false;
        await this.stop();
      }
    } catch (error) {
      const failure = error instanceof Error ? error : new Error('Video recording could not start.');
      this.recorder = null;
      this.pending = null;
      this.stopRequested = false;
      this.update({ status: 'idle', error: failure.message, lastSaved: this.state.lastSaved });
      this.stopWait?.reject(failure);
      this.stopWait = null;
      throw failure;
    }
  }

  async stop(): Promise<SavedVideoRecording> {
    if (this.state.status === 'starting') {
      this.stopRequested = true;
      return this.ensureStopWait();
    }
    if (this.state.status !== 'recording' || !this.recorder || !this.pending) {
      throw new Error('Video recording is not in progress.');
    }

    const recorder = this.recorder;
    this.recordedDurationMs = Math.round(recorder.recordedDurationSeconds() * 1000);
    this.update({ status: 'stopping', error: null, lastSaved: this.state.lastSaved });
    const saved = this.ensureStopWait();
    await recorder.stop();
    return saved;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const recorder = this.recorder;
    this.recorder = null;
    this.stopRequested = false;
    if (recorder) await recorder.cancel().catch(() => undefined);
    this.pending = null;
    this.update({ status: 'idle', error: null, lastSaved: this.state.lastSaved });
    this.stopWait?.reject(new Error('The video recorder has been closed.'));
    this.stopWait = null;
  }

  private recordedDurationMs = 0;

  private handleFinished(filePath: string, reason: VideoFinishReason): void {
    const pending = this.pending;
    if (!pending || this.disposed) return;
    const stoppedAtMs = this.now();
    const saved: SavedVideoRecording = {
      uri: pending.target.uri,
      filePath,
      workoutId: pending.workoutId,
      width: this.format.width,
      height: this.format.height,
      fps: this.format.fps,
      startedAtMs: pending.startedAtMs,
      recordingReadyAtMs: pending.recordingReadyAtMs,
      stoppedAtMs,
      durationMs: this.recordedDurationMs > 0 ? this.recordedDurationMs : Math.max(0, stoppedAtMs - pending.startedAtMs),
      finishReason: reason,
    };
    this.recorder = null;
    this.pending = null;
    this.recordedDurationMs = 0;
    this.update({ status: 'idle', error: null, lastSaved: saved });
    this.stopWait?.resolve(saved);
    this.stopWait = null;
  }

  private handleError(error: Error): void {
    this.recorder = null;
    this.pending = null;
    this.stopRequested = false;
    this.recordedDurationMs = 0;
    this.update({ status: 'idle', error: error.message, lastSaved: this.state.lastSaved });
    this.stopWait?.reject(error);
    this.stopWait = null;
  }

  private ensureStopWait(): Promise<SavedVideoRecording> {
    if (!this.stopWait) {
      let resolve: (video: SavedVideoRecording) => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      const promise = new Promise<SavedVideoRecording>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      this.stopWait = { promise, resolve, reject };
    }
    return this.stopWait.promise;
  }

  private update(state: RecordingState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}
