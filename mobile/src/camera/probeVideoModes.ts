import {
  CommonResolutions,
  VisionCamera,
  getCameraDevice,
  type CameraDevice,
  type CameraSessionConfig,
  type CameraVideoOutput,
  type Size,
} from 'react-native-vision-camera';

import { isFullHd } from './selectRecordingFormat.ts';
import { RECORDING_FPS_CANDIDATES, type RecordingFps, type VerifiedVideoMode } from './types.ts';

const CONFIG_TIMEOUT_MS = 4000;
const RESOLUTION_WAIT_MS = 1500;

async function waitForResolvedSize(output: CameraVideoOutput): Promise<Size | undefined> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < RESOLUTION_WAIT_MS) {
    if (output.currentResolution) return output.currentResolution;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return output.currentResolution;
}

/**
 * Open a temporary rear-camera session and keep the mode only when the
 * resolved size and frame rate are exactly 1080p at the requested rate.
 * The session is stopped before this returns so the live preview can open the camera.
 */
async function probeCandidate(device: CameraDevice, fps: RecordingFps): Promise<VerifiedVideoMode | undefined> {
  const videoOutput = VisionCamera.createVideoOutput({
    targetResolution: CommonResolutions.FHD_16_9,
    enableAudio: false,
  });
  const session = await VisionCamera.createCameraSession(false);
  try {
    const selected = await new Promise<CameraSessionConfig>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Camera format probe timed out.')), CONFIG_TIMEOUT_MS);
      session.configure(
        [
          {
            input: device,
            outputs: [{ output: videoOutput, mirrorMode: 'off' }],
            constraints: [{ fps }, { resolutionBias: videoOutput }],
            onSessionConfigSelected(config) {
              clearTimeout(timer);
              resolve(config);
            },
          },
        ],
      ).catch((error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('Camera format probe failed.'));
      });
    });

    if (selected.selectedFPS !== fps || !device.isSessionConfigSupported(selected)) return undefined;

    let size = videoOutput.currentResolution;
    if (!size) {
      await session.start();
      size = await waitForResolvedSize(videoOutput);
    }
    if (!size || !isFullHd(size)) return undefined;
    return { width: size.width, height: size.height, fps };
  } finally {
    await session.stop().catch(() => undefined);
  }
}

export async function discoverRearCamera(): Promise<CameraDevice | undefined> {
  const factory = await VisionCamera.createDeviceFactory();
  const device = getCameraDevice(factory, 'back');
  if (!device || device.position !== 'back') return undefined;
  return device;
}

export async function probeVerifiedVideoModes(device: CameraDevice): Promise<VerifiedVideoMode[]> {
  if (device.position !== 'back') return [];

  const videoResolutions = device.getSupportedResolutions('video');
  if (!videoResolutions.some((size) => isFullHd(size))) return [];

  const verified: VerifiedVideoMode[] = [];
  let attemptFailed = false;
  for (const fps of RECORDING_FPS_CANDIDATES) {
    if (!device.supportsFPS(fps)) continue;
    try {
      const mode = await probeCandidate(device, fps);
      if (mode) {
        verified.push(mode);
        if (fps === 60) break;
      }
    } catch {
      attemptFailed = true;
    }
  }

  if (verified.length === 0 && attemptFailed) {
    throw new Error('The rear camera format check failed.');
  }
  return verified;
}
