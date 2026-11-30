import { useEffect, useState } from 'react';
import type { CameraDevice } from 'react-native-vision-camera';

import { discoverRearCamera, probeVerifiedVideoModes } from '@/camera/probeVideoModes';
import { selectRecordingFormat } from '@/camera/selectRecordingFormat';
import type { CameraUnavailableReason, SelectedRecordingFormat } from '@/camera/types';

export type RearCameraSetup =
  | { status: 'idle' }
  | { status: 'discovering' }
  | {
      status: 'ready';
      device: CameraDevice;
      format: Extract<SelectedRecordingFormat, { available: true }>;
    }
  | { status: 'unavailable'; reason: CameraUnavailableReason };

export function useRearCamera(hasPermission: boolean): RearCameraSetup {
  const [setup, setSetup] = useState<RearCameraSetup>({ status: 'idle' });

  useEffect(() => {
    if (!hasPermission) return undefined;

    let cancelled = false;
    setSetup({ status: 'discovering' });

    async function inspectRearCamera() {
      const device = await discoverRearCamera();
      if (cancelled) return;
      if (!device) {
        setSetup({ status: 'unavailable', reason: 'no-rear-camera' });
        return;
      }

      const modes = await probeVerifiedVideoModes(device);
      if (cancelled) return;
      const format = selectRecordingFormat(modes);
      if (!format.available) {
        setSetup({ status: 'unavailable', reason: 'unsupported-format' });
        return;
      }
      setSetup({ status: 'ready', device, format });
    }

    inspectRearCamera().catch(() => {
      if (!cancelled) setSetup({ status: 'unavailable', reason: 'probe-failed' });
    });

    return () => {
      cancelled = true;
    };
  }, [hasPermission]);

  return setup;
}
