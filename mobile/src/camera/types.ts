export const FULL_HD_LONG_EDGE = 1920;
export const FULL_HD_SHORT_EDGE = 1080;

/** Preferred recording rates, highest first. A mode must match one of these exactly. */
export const RECORDING_FPS_CANDIDATES = [60, 30] as const;

export type RecordingFps = (typeof RECORDING_FPS_CANDIDATES)[number];

export type FrameSize = {
  readonly width: number;
  readonly height: number;
};

/** A resolution and frame rate that were confirmed together, not independently. */
export type VerifiedVideoMode = FrameSize & {
  readonly fps: number;
};

export type SelectedRecordingFormat =
  | {
      readonly available: true;
      readonly width: number;
      readonly height: number;
      readonly fps: RecordingFps;
    }
  | { readonly available: false };

export type CameraUnavailableReason = 'no-rear-camera' | 'unsupported-format' | 'probe-failed';

export type VideoFinishReason = 'stopped' | 'max-duration-reached' | 'max-file-size-reached';

/** A completed local recording. `durationMs` is the recorder's media duration when it reports one. */
export type SavedVideoRecording = {
  readonly uri: string;
  readonly filePath: string;
  readonly width: number;
  readonly height: number;
  readonly fps: RecordingFps;
  readonly startedAtMs: number;
  readonly stoppedAtMs: number;
  readonly durationMs: number;
  readonly finishReason: VideoFinishReason;
};
