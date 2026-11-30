import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ReadyRecordingFormat } from './videoRecordingController.ts';
import { VideoRecordingController, type ActiveVideoRecorder, type RecordingHandlers, type VideoRecordingSink } from './videoRecordingController.ts';
import type { VideoFileTarget } from './videoFile.ts';

const format: ReadyRecordingFormat = { available: true, width: 1920, height: 1080, fps: 60 };

function targetFor(startedAtMs: number): VideoFileTarget {
  return {
    uri: `file:///Documents/videos/clip-${startedAtMs}.mp4`,
    filePath: `/Documents/videos/clip-${startedAtMs}.mp4`,
    fileName: `clip-${startedAtMs}.mp4`,
  };
}

type FakeCalls = { prepare: string[]; stop: number; cancel: number };

function createSink(durationSeconds = 2.5): {
  calls: FakeCalls;
  sink: VideoRecordingSink;
  fail: (message: string) => void;
} {
  const calls: FakeCalls = { prepare: [], stop: 0, cancel: 0 };
  let handlers: RecordingHandlers | undefined;
  let filePath = '';
  const sink: VideoRecordingSink = {
    prepare: async (path) => {
      calls.prepare.push(path);
      filePath = path;
      const recorder: ActiveVideoRecorder = {
        recordedDurationSeconds: () => durationSeconds,
        start: async (next) => {
          handlers = next;
        },
        stop: async () => {
          calls.stop += 1;
          handlers?.onFinished(filePath, 'stopped');
        },
        cancel: async () => {
          calls.cancel += 1;
        },
      };
      return recorder;
    },
  };
  return {
    calls,
    sink,
    fail: (message) => handlers?.onError(new Error(message)),
  };
}

function controller(
  sink: VideoRecordingSink,
  readResolution: () => { width: number; height: number } | undefined = () => ({ width: 1920, height: 1080 }),
  now: () => number = () => 5_000,
): VideoRecordingController {
  return new VideoRecordingController(
    format,
    sink,
    readResolution,
    (startedAtMs) => targetFor(startedAtMs),
    now,
    () => 'clip-1',
  );
}

async function assertRejects(run: () => Promise<unknown>): Promise<void> {
  let rejected = false;
  try {
    await run();
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
}

describe('VideoRecordingController', () => {
  it('starts and stops on the prepared file and returns the selected 1080p format', async () => {
    const fake = createSink();
    const recording = controller(fake.sink, undefined, () => 5_000);
    await recording.start();
    const saved = await recording.stop();

    assert.deepEqual(fake.calls.prepare, ['/Documents/videos/clip-5000.mp4']);
    assert.equal(fake.calls.stop, 1);
    assert.equal(saved.uri, 'file:///Documents/videos/clip-5000.mp4');
    assert.equal(saved.filePath, '/Documents/videos/clip-5000.mp4');
    assert.equal(saved.width, 1920);
    assert.equal(saved.height, 1080);
    assert.equal(saved.fps, 60);
    assert.equal(saved.workoutId, 'clip-1');
    assert.equal(saved.startedAtMs, 5_000);
    assert.equal(saved.recordingReadyAtMs, 5_000);
    assert.equal(saved.durationMs, 2500);
    assert.equal(saved.finishReason, 'stopped');
    assert.equal(recording.getState().status, 'idle');
    assert.equal(recording.getState().lastSaved, saved);
  });

  it('names the file with the telemetry workout id', async () => {
    const ids: string[] = [];
    const fake = createSink();
    const recording = new VideoRecordingController(
      format,
      fake.sink,
      () => ({ width: 1920, height: 1080 }),
      (startedAtMs, id) => {
        ids.push(id);
        return targetFor(startedAtMs);
      },
      () => 5_000,
      () => 'generated-id',
    );
    await recording.start('workout-1');
    const saved = await recording.stop();
    assert.deepEqual(ids, ['workout-1']);
    assert.equal(saved.workoutId, 'workout-1');
  });

  it('records the delay between the recording request and the recorder start', async () => {
    const fake = createSink();
    let time = 1_000;
    const recording = new VideoRecordingController(
      format,
      fake.sink,
      () => ({ width: 1920, height: 1080 }),
      (startedAtMs) => targetFor(startedAtMs),
      () => {
        const current = time;
        time += 40;
        return current;
      },
      () => 'clip-1',
    );
    await recording.start('workout-1');
    const saved = await recording.stop();
    assert.equal(saved.startedAtMs, 1_000);
    assert.equal(saved.recordingReadyAtMs, 1_040);
    assert.equal(saved.stoppedAtMs, 1_080);
  });

  it('refuses a second start while a recording is open', async () => {
    const fake = createSink();
    const recording = controller(fake.sink);
    await recording.start();
    await assertRejects(() => recording.start());
    assert.equal(fake.calls.prepare.length, 1);
    await recording.stop();
  });

  it('refuses to stop when nothing is recording', async () => {
    const fake = createSink();
    const recording = controller(fake.sink);
    await assertRejects(() => recording.stop());
    assert.equal(fake.calls.stop, 0);
  });

  it('does not open a recorder when the live session is not 1080p', async () => {
    const fake = createSink();
    const recording = controller(fake.sink, () => ({ width: 1280, height: 720 }));
    await assertRejects(() => recording.start());
    assert.deepEqual(fake.calls.prepare, []);
    assert.equal(recording.getState().status, 'idle');
    assert.equal(recording.getState().error, 'The rear camera is not configured for 1080p.');
  });

  it('returns to idle when the recorder reports an error', async () => {
    const fake = createSink();
    const recording = controller(fake.sink);
    await recording.start();
    fake.fail('disk full');
    assert.equal(recording.getState().status, 'idle');
    assert.equal(recording.getState().error, 'disk full');
  });

  it('cancels an open recording when the camera owner is closed', async () => {
    const fake = createSink();
    const recording = controller(fake.sink);
    await recording.start();
    await recording.dispose();
    assert.equal(fake.calls.cancel, 1);
    assert.equal(recording.getState().status, 'idle');
    await assertRejects(() => recording.start());
  });

  it('stops a recording if stop is requested while start is still preparing', async () => {
    let release: ((recorder: ActiveVideoRecorder) => void) | undefined;
    const calls: FakeCalls = { prepare: [], stop: 0, cancel: 0 };
    const sink: VideoRecordingSink = {
      prepare: (filePath) => {
        calls.prepare.push(filePath);
        return new Promise((resolve) => {
          release = (recorder) => resolve(recorder);
        });
      },
    };
    const recording = controller(sink);
    const starting = recording.start();
    const stopping = recording.stop();
    assert.equal(recording.getState().status, 'starting');

    let handlers: RecordingHandlers | undefined;
    release?.({
      recordedDurationSeconds: () => 1,
      start: async (next) => {
        handlers = next;
      },
      stop: async () => {
        calls.stop += 1;
        handlers?.onFinished('/Documents/videos/clip-5000.mp4', 'stopped');
      },
      cancel: async () => {
        calls.cancel += 1;
      },
    });

    await starting;
    const saved = await stopping;
    assert.equal(calls.stop, 1);
    assert.equal(saved.durationMs, 1000);
    assert.equal(saved.fps, 60);
  });
});
