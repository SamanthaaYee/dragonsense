import type { PoseProcessingResult } from '../../modules/pose-landmarker/src/index.ts';
import type { SavedVideoRecording } from '@/camera/types.ts';

import { buildWorkoutMetadata, type TelemetryArtifact, type WorkoutMetadata } from './workoutMetadata.ts';

export type WorkoutPosePorts = {
  processVideo: (videoUri: string, workoutId: string) => Promise<PoseProcessingResult>;
  writeMetadata: (metadata: WorkoutMetadata) => Promise<void>;
  now: () => number;
  onComplete?: (metadata: WorkoutMetadata) => void;
  onError?: (error: Error) => void;
};

/**
 * Starts pose processing only after both the existing telemetry file and the existing
 * video file for the same workout id are known. It does not move either file.
 */
export function createWorkoutPoseCoordinator(ports: WorkoutPosePorts) {
  const telemetry = new Map<string, TelemetryArtifact>();
  const videos = new Map<string, SavedVideoRecording>();
  const tasks = new Map<string, Promise<void>>();

  function noteTelemetry(artifact: TelemetryArtifact): Promise<void> {
    telemetry.set(artifact.workoutId, artifact);
    return track(artifact.workoutId);
  }

  function noteVideo(video: SavedVideoRecording): Promise<void> {
    videos.set(video.workoutId, video);
    return track(video.workoutId);
  }

  function track(workoutId: string): Promise<void> {
    const existing = tasks.get(workoutId);
    if (existing) return existing;
    const capture = telemetry.get(workoutId);
    const video = videos.get(workoutId);
    if (!capture || !video) return Promise.resolve();
    const task = run(capture, video);
    tasks.set(workoutId, task);
    return task;
  }

  async function run(capture: TelemetryArtifact, video: SavedVideoRecording): Promise<void> {
    try {
      const pose = await ports.processVideo(video.uri, capture.workoutId);
      const metadata = buildWorkoutMetadata({
        telemetry: capture,
        video,
        pose,
        poseError: null,
        completedAtMs: ports.now(),
      });
      await ports.writeMetadata(metadata);
      ports.onComplete?.(metadata);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error('Pose processing failed.');
      const metadata = buildWorkoutMetadata({
        telemetry: capture,
        video,
        pose: null,
        poseError: failure.message,
        completedAtMs: null,
      });
      try {
        await ports.writeMetadata(metadata);
      } catch {
        // The telemetry file is already saved. Metadata is additional.
      }
      ports.onError?.(failure);
    }
  }

  return { noteTelemetry, noteVideo };
}
