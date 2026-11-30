import type { PoseProcessingResult } from '../../modules/pose-landmarker/src/index.ts';
import type { SavedVideoRecording } from '@/camera/types.ts';

export type PoseLandmark = {
  x: number;
  y: number;
  z: number;
  visibility: number | null;
  presence: number | null;
};

export type PoseFrame = {
  frameIndex: number;
  timestampMs: number;
  landmarks: PoseLandmark[] | null;
};

/**
 * Pose time and telemetry time are different clocks.
 * `timestampMs` is the video frame's presentation time.
 * `receivedAtMs` is the wall clock when a BLE notification was parsed.
 * `recordingReadyAtMs` is the wall clock when the recorder reported that it had started.
 * Those clocks are stored so a later step can estimate alignment. This version does not
 * claim the first video frame and the first telemetry record are the same instant.
 */
export const POSE_TIMING_NOTE =
  'Pose timestampMs is the video presentation time in milliseconds, not a wall clock. ' +
  'Telemetry receivedAtMs is the wall clock when the BLE notification was parsed, and elapsedMs is still time since the JavaScript runtime started. ' +
  'videoStartRequestedAtMs is the wall clock when recording was requested. ' +
  'videoRecordingReadyAtMs is the wall clock when startRecording resolved, and videoStartDelayMs is only the gap between those two. ' +
  'Neither value is the exposure time of the first frame, so pose frames are not assumed to line up with telemetry records.';

export type WorkoutMetadata = {
  workoutId: string;
  videoFileUri: string;
  videoFileName: string;
  telemetryFileUri: string;
  telemetryFileName: string;
  poseFileUri: string | null;
  poseFileName: string | null;
  videoWidth: number;
  videoHeight: number;
  nominalFps: number;
  videoDurationMs: number;
  recordedDurationMs: number;
  videoStartRequestedAtMs: number;
  videoRecordingReadyAtMs: number;
  videoStartDelayMs: number;
  videoStoppedAtMs: number;
  telemetryCaptureStartedAtMs: number;
  poseProcessingCompletedAtMs: number | null;
  poseFrameCount: number | null;
  poseError: string | null;
  timingNote: string;
};

export type TelemetryArtifact = {
  workoutId: string;
  telemetryFileUri: string;
  telemetryFileName: string;
  telemetryCaptureStartedAtMs: number;
};

export function fileNameFromUri(uri: string): string {
  const path = uri.split('?')[0] ?? uri;
  const name = path.split('/').pop() ?? '';
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function parsePoseNdjson(text: string): PoseFrame[] {
  const frames: PoseFrame[] = [];
  const lines = text.split('\n');
  for (const [lineNumber, line] of lines.entries()) {
    if (line.trim() === '') continue;
    const parsed: unknown = JSON.parse(line);
    frames.push(poseFrame(parsed, lineNumber + 1));
  }
  return frames;
}

export function buildWorkoutMetadata(input: {
  telemetry: TelemetryArtifact;
  video: SavedVideoRecording;
  pose: PoseProcessingResult | null;
  poseError: string | null;
  completedAtMs: number | null;
}): WorkoutMetadata {
  const pose = input.pose;
  return {
    workoutId: input.telemetry.workoutId,
    videoFileUri: input.video.uri,
    videoFileName: fileNameFromUri(input.video.uri),
    telemetryFileUri: input.telemetry.telemetryFileUri,
    telemetryFileName: input.telemetry.telemetryFileName,
    poseFileUri: pose?.poseFileUri ?? null,
    poseFileName: pose ? 'pose.ndjson' : null,
    videoWidth: pose?.width ?? input.video.width,
    videoHeight: pose?.height ?? input.video.height,
    nominalFps: pose?.fps ?? input.video.fps,
    videoDurationMs: pose?.durationMs ?? input.video.durationMs,
    recordedDurationMs: input.video.durationMs,
    videoStartRequestedAtMs: input.video.startedAtMs,
    videoRecordingReadyAtMs: input.video.recordingReadyAtMs,
    videoStartDelayMs: input.video.recordingReadyAtMs - input.video.startedAtMs,
    videoStoppedAtMs: input.video.stoppedAtMs,
    telemetryCaptureStartedAtMs: input.telemetry.telemetryCaptureStartedAtMs,
    poseProcessingCompletedAtMs: pose ? input.completedAtMs : null,
    poseFrameCount: pose?.frameCount ?? null,
    poseError: input.poseError,
    timingNote: POSE_TIMING_NOTE,
  };
}

function poseFrame(value: unknown, lineNumber: number): PoseFrame {
  if (!isRecord(value)) throw new Error(`Pose line ${lineNumber} is not an object.`);
  const frameIndex = value.frameIndex;
  const timestampMs = value.timestampMs;
  if (typeof frameIndex !== 'number' || typeof timestampMs !== 'number') {
    throw new Error(`Pose line ${lineNumber} is missing frameIndex or timestampMs.`);
  }
  return {
    frameIndex,
    timestampMs,
    landmarks: landmarks(value.landmarks, lineNumber),
  };
}

function landmarks(value: unknown, lineNumber: number): PoseLandmark[] | null {
  if (value === null) return null;
  if (!Array.isArray(value)) throw new Error(`Pose line ${lineNumber} has landmarks that are not an array.`);
  return value.map((landmark, index) => {
    if (!isRecord(landmark)) throw new Error(`Pose line ${lineNumber} landmark ${index} is not an object.`);
    return {
      x: score(landmark.x, lineNumber, index, 'x'),
      y: score(landmark.y, lineNumber, index, 'y'),
      z: score(landmark.z, lineNumber, index, 'z'),
      visibility: optionalScore(landmark.visibility, lineNumber, index, 'visibility'),
      presence: optionalScore(landmark.presence, lineNumber, index, 'presence'),
    };
  });
}

function score(value: unknown, lineNumber: number, index: number, field: string): number {
  if (typeof value !== 'number') {
    throw new Error(`Pose line ${lineNumber} landmark ${index} is missing ${field}.`);
  }
  return value;
}

function optionalScore(value: unknown, lineNumber: number, index: number, field: string): number | null {
  if (value === null) return null;
  return score(value, lineNumber, index, field);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
