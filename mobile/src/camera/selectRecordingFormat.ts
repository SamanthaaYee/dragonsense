import {
  FULL_HD_LONG_EDGE,
  FULL_HD_SHORT_EDGE,
  RECORDING_FPS_CANDIDATES,
  type FrameSize,
  type SelectedRecordingFormat,
  type VerifiedVideoMode,
} from './types.ts';

export function isFullHd(size: FrameSize): boolean {
  const longEdge = Math.max(size.width, size.height);
  const shortEdge = Math.min(size.width, size.height);
  return longEdge === FULL_HD_LONG_EDGE && shortEdge === FULL_HD_SHORT_EDGE;
}

/**
 * Choose 1080p at 60 FPS, then 1080p at 30 FPS.
 * Anything else, including 1080p at a different rate or 60 FPS below 1080p, is unavailable.
 */
export function selectRecordingFormat(modes: readonly VerifiedVideoMode[]): SelectedRecordingFormat {
  for (const fps of RECORDING_FPS_CANDIDATES) {
    const match = modes.find((mode) => mode.fps === fps && isFullHd(mode));
    if (match) {
      return {
        available: true,
        width: match.width,
        height: match.height,
        fps,
      };
    }
  }
  return { available: false };
}
