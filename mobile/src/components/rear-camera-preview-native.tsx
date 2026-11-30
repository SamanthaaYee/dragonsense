import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import {
  Camera,
  CommonResolutions,
  useCameraPermission,
  useVideoOutput,
} from 'react-native-vision-camera';

import { isFullHd } from '@/camera/selectRecordingFormat';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useRearCamera } from '@/hooks/useRearCamera';
import { useVideoRecording } from '@/hooks/useVideoRecording';

function Message({ title, body }: { title: string; body: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.message}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText themeColor="textSecondary">{body}</ThemedText>
    </ThemedView>
  );
}

export default function RearCameraPreviewNative() {
  const permission = useCameraPermission();
  const videoOutput = useVideoOutput({
    targetResolution: CommonResolutions.FHD_16_9,
    enableAudio: false,
    fileType: 'mp4',
  });
  const setup = useRearCamera(permission.hasPermission);
  const asked = useRef(false);
  const [requestFailed, setRequestFailed] = useState(false);
  const [liveRejected, setLiveRejected] = useState(false);

  useEffect(() => {
    if (!permission.canRequestPermission || asked.current) return;
    asked.current = true;
    permission.requestPermission().catch(() => setRequestFailed(true));
  }, [permission.canRequestPermission, permission.requestPermission]);

  const format = setup.status === 'ready' && !liveRejected ? setup.format : null;
  useVideoRecording(format ? videoOutput : null, format);
  const constraints = useMemo(
    () => (format ? [{ fps: format.fps }, { resolutionBias: videoOutput }] : []),
    [format, videoOutput],
  );

  if (requestFailed) {
    return (
      <Message
        title="Camera permission failed"
        body="DragonSense could not request the camera. Bluetooth capture still works."
      />
    );
  }

  if (!permission.hasPermission) {
    if (permission.status === 'not-determined') {
      return <Message title="Camera" body="Requesting camera access…" />;
    }
    return (
      <ThemedView type="backgroundElement" style={styles.message}>
        <ThemedText type="smallBold">Camera access is off</ThemedText>
        <ThemedText themeColor="textSecondary">
          DragonSense can still collect Bluetooth readings. Enable the camera in Settings to preview the rear side view.
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          onPress={() => void Linking.openSettings()}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
          <ThemedView type="backgroundSelected" style={styles.action}>
            <ThemedText type="smallBold">Open Settings</ThemedText>
          </ThemedView>
        </Pressable>
      </ThemedView>
    );
  }

  if (setup.status === 'idle' || setup.status === 'discovering') {
    return <Message title="Rear camera" body="Checking 1080p at 60 and 30 FPS…" />;
  }

  if (setup.status === 'unavailable' || liveRejected) {
    const body = setup.status === 'unavailable' && setup.reason === 'no-rear-camera'
      ? 'No rear camera is available. Video recording is unavailable. Bluetooth capture still works.'
      : setup.status === 'unavailable' && setup.reason === 'probe-failed'
        ? 'The rear camera could not be checked. Video recording is unavailable. Bluetooth capture still works.'
        : 'Video recording is unavailable. This phone cannot record 1080p at 30 or 60 FPS. Bluetooth capture still works.';
    return <Message title="Video recording unavailable" body={body} />;
  }

  return (
    <View style={styles.previewBlock}>
      <View style={styles.preview}>
        <Camera
          style={StyleSheet.absoluteFill}
          device={setup.device}
          isActive
          outputs={[videoOutput]}
          constraints={constraints}
          mirrorMode="off"
          resizeMode="cover"
          onSessionConfigSelected={(config) => {
            const size = videoOutput.currentResolution;
            const fpsMatches = config.selectedFPS === setup.format.fps;
            const sizeMatches = size ? isFullHd(size) : true;
            if (!fpsMatches || !sizeMatches) setLiveRejected(true);
          }}
          onPreviewStarted={() => {
            const size = videoOutput.currentResolution;
            if (size && !isFullHd(size)) setLiveRejected(true);
          }}
        />
      </View>
      <ThemedText themeColor="textSecondary">
        {`Rear camera ready · 1080p at ${setup.format.fps} FPS. Line up your head and feet.`}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  message: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  action: {
    borderRadius: Spacing.three,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBlock: { gap: Spacing.two },
  preview: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: Spacing.three,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
});
