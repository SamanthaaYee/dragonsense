import { requireNativeModule } from 'expo';

export type PoseLandmark = {
  x: number;
  y: number;
  z: number;
  visibility: number | null;
  presence: number | null;
};

export type StillPoseResult = {
  poseDetected: boolean;
  landmarkCount: number;
  landmarks: PoseLandmark[] | null;
};

export type PoseProcessingResult = {
  workoutId: string;
  poseFileUri: string;
  frameCount: number;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
};

type PoseDetectionModule = {
  detectPoseInImage(imageUri: string): Promise<StillPoseResult>;
  processVideo(videoUri: string, workoutId: string): Promise<PoseProcessingResult>;
};

let nativeModule: PoseDetectionModule | null = null;

/** Loads the native module on first use. Importing this file does not touch native code. */
export function getPoseDetection(): PoseDetectionModule {
  if (!nativeModule) nativeModule = requireNativeModule<PoseDetectionModule>('PoseDetection');
  return nativeModule;
}
