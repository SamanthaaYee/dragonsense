import type { SavedVideoRecording } from './types.ts';

export const VIDEO_RECORDER_NOT_READY = 'The rear camera is not ready to record.';

type VideoRecordingControls = {
  start: (workoutId?: string) => Promise<void>;
  stop: () => Promise<SavedVideoRecording>;
};

let active: VideoRecordingControls | null = null;
const readyListeners = new Set<() => void>();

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
