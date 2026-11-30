import type { SavedVideoRecording } from './types.ts';

type VideoRecordingControls = {
  start: () => Promise<void>;
  stop: () => Promise<SavedVideoRecording>;
};

let active: VideoRecordingControls | null = null;

export function registerVideoRecording(controls: VideoRecordingControls): () => void {
  active = controls;
  return () => {
    if (active === controls) active = null;
  };
}

export function startVideoRecording(): Promise<void> {
  if (!active) return Promise.reject(new Error('The rear camera is not ready to record.'));
  return active.start();
}

export function stopVideoRecording(): Promise<SavedVideoRecording> {
  if (!active) return Promise.reject(new Error('The rear camera is not ready to record.'));
  return active.stop();
}
