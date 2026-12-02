import type { RecordingState } from './videoRecordingController.ts';

export type WorkoutCapturePhase = 'idle' | 'recording' | 'saving' | 'retry';

export const PREVIEW_INSTRUCTION = 'Place your phone on the tripod and begin your workout';

export const VIDEO_WAITING_FOR_CAMERA =
  'Workout is running. Video will start when the camera is ready.';

export const VIDEO_MISSED_BEFORE_CAMERA =
  'This workout ended before the camera was ready, so no video was recorded.';

export const VIDEO_CAMERA_BLOCKED =
  'Video recording is unavailable. This workout is not being recorded.';

/** Closing the preview disposes the recorder, which cancels an open recording. */
export function isVideoCloseLocked(status: RecordingState['status']): boolean {
  return status === 'starting' || status === 'recording' || status === 'stopping';
}

/**
 * Recording line for the preview overlay.
 * An in-progress video wins. A workout that is already running stays visible
 * until the preview session registers the recorder.
 */
export function videoOverlayDetail(input: {
  capturePhase: WorkoutCapturePhase;
  video: RecordingState;
  sessionReady: boolean;
  cameraBlocked: boolean;
  missedNotice: string | null;
}): string {
  const { capturePhase, video, sessionReady, cameraBlocked, missedNotice } = input;
  if (video.status === 'starting') return 'Starting video';
  if (video.status === 'recording') return 'Recording';
  if (video.status === 'stopping') return 'Saving video';
  if (video.error) return video.error;
  if (capturePhase === 'recording' && cameraBlocked) return VIDEO_CAMERA_BLOCKED;
  if (capturePhase === 'recording' && !sessionReady) return VIDEO_WAITING_FOR_CAMERA;
  if (capturePhase === 'recording') return 'Starting video';
  if (missedNotice) return missedNotice;
  if (capturePhase === 'saving') return 'Saving workout';
  if (capturePhase === 'retry') return 'Could not save the workout';
  return 'Not recording';
}
