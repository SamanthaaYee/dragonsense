import type { SavedVideoRecording } from './types.ts';

export const VIDEO_RECORDER_NOT_READY = 'The rear camera is not ready to record.';

type VideoRecordingControls = {
  start: (workoutId?: string) => Promise<void>;
  stop: () => Promise<SavedVideoRecording>;
};

let active: VideoRecordingControls | null = null;
const readyListeners = new Set<() => void>();
const savedListeners = new Set<(video: SavedVideoRecording) => void>();
let publishedVideoPath: string | null = null;

export function isVideoRecorderReady(): boolean {
  return active !== null;
}

export function subscribeVideoRecorder(listener: () => void): () => void {
  readyListeners.add(listener);
  if (active) listener();
  return () => {
    readyListeners.delete(listener);
  };
}

export function registerVideoRecording(controls: VideoRecordingControls): () => void {
  active = controls;
  for (const listener of readyListeners) listener();
  return () => {
    if (active === controls) active = null;
  };
}

export function startVideoRecording(workoutId?: string): Promise<void> {
  if (!active) return Promise.reject(new Error(VIDEO_RECORDER_NOT_READY));
  return active.start(workoutId);
}

export function stopVideoRecording(): Promise<SavedVideoRecording> {
  if (!active) return Promise.reject(new Error(VIDEO_RECORDER_NOT_READY));
  return active.stop();
}

/** Notify listeners once per saved file. Recording start and stop are unchanged. */
export function publishSavedVideo(video: SavedVideoRecording): void {
  if (publishedVideoPath === video.filePath) return;
  publishedVideoPath = video.filePath;
  for (const listener of savedListeners) listener(video);
}

export function subscribeSavedVideo(listener: (video: SavedVideoRecording) => void): () => void {
  savedListeners.add(listener);
  return () => {
    savedListeners.delete(listener);
  };
}
