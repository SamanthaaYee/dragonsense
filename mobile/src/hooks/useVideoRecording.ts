import { Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';
import type { CameraVideoOutput } from 'react-native-vision-camera';

import type { ReadyRecordingFormat, RecordingState } from '@/camera/videoRecordingController';
import { idleRecordingState, VideoRecordingController } from '@/camera/videoRecordingController';
import { publishSavedVideo, registerVideoRecording } from '@/camera/videoRecordingRegistry';
import { buildVideoFileTarget } from '@/camera/videoFile';

/**
 * Bind recording controls to the video output already attached to the live preview.
 * Starting a recording creates a Recorder on that output and does not rebuild the camera session.
 */
export function useVideoRecording(
  videoOutput: CameraVideoOutput | null,
  format: ReadyRecordingFormat | null,
): RecordingState {
  const [state, setState] = useState<RecordingState>(idleRecordingState);

  useEffect(() => {
    if (!videoOutput || !format) {
      setState(idleRecordingState);
      return undefined;
    }

    const controller = new VideoRecordingController(
      format,
      {
        prepare: async (filePath) => {
          const recorder = await videoOutput.createRecorder({ filePath });
          return {
            recordedDurationSeconds: () => recorder.recordedDuration,
            start: (handlers) => recorder.startRecording(handlers.onFinished, handlers.onError),
            stop: () => recorder.stopRecording(),
            cancel: () => recorder.cancelRecording(),
          };
        },
      },
      () => videoOutput.currentResolution,
      (startedAtMs, id) => buildVideoFileTarget(Paths.document.uri, startedAtMs, id),
    );
    const unsubscribe = controller.subscribe((next) => {
      setState(next);
      if (next.lastSaved) publishSavedVideo(next.lastSaved);
    });
    const unregister = registerVideoRecording({
      start: (workoutId) => controller.start(workoutId),
      stop: () => controller.stop(),
    });
    setState(controller.getState());

    return () => {
      unsubscribe();
      unregister();
      void controller.dispose();
    };
  }, [videoOutput, format]);

  return state;
}
