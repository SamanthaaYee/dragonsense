import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  CommonResolutions,
  useCameraPermission,
  useVideoOutput,
} from 'react-native-vision-camera';

import { isFullHd } from '@/camera/selectRecordingFormat';
import {
  PREVIEW_INSTRUCTION,
  isVideoCloseLocked,
  videoOverlayDetail,
  type WorkoutCapturePhase,
} from '@/camera/previewStatus';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useRearCamera } from '@/hooks/useRearCamera';
import { useVideoRecording } from '@/hooks/useVideoRecording';

export type RearCameraPreviewProps = {
  connectionLabel: string;
  capturePhase: WorkoutCapturePhase;
  missedNotice: string | null;
  onClose: () => void;
  onRecordingActiveChange: (active: boolean) => void;
};

function Message({ title, body }: { title: string; body: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.message}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText themeColor="textSecondary">{body}</ThemedText>
    </ThemedView>
  );
}

export default function RearCameraPreviewNative({
  connectionLabel,
  capturePhase,
  missedNotice,
  onClose,
  onRecordingActiveChange,
}: RearCameraPreviewProps) {
  const insets = useSafeAreaInsets();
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
  const [sessionReady, setSessionReady] = useState(false);
  const onRecordingActiveChangeRef = useRef(onRecordingActiveChange);
  onRecordingActiveChangeRef.current = onRecordingActiveChange;

  useEffect(() => {
    if (!permission.canRequestPermission || asked.current) return;
    asked.current = true;
    permission.requestPermission().catch(() => setRequestFailed(true));
  }, [permission.canRequestPermission, permission.requestPermission]);

  const ready = setup.status === 'ready' && !liveRejected ? setup : null;
  // Register only after the preview session is showing. WorkoutVideoSync starts
  // as soon as a recorder exists, and it does not retry a start that was rejected.
  const confirmedFormat = ready && sessionReady ? ready.format : null;
  const recording = useVideoRecording(confirmedFormat ? videoOutput : null, confirmedFormat);
  const closeLocked = isVideoCloseLocked(recording.status);
  const constraints = useMemo(
    () => (ready ? [{ fps: ready.format.fps }, { resolutionBias: videoOutput }] : []),
    [ready, videoOutput],
  );
  const readyDeviceId = setup.status === 'ready' ? setup.device.id : null;
  const seenDeviceId = useRef(readyDeviceId);
  if (seenDeviceId.current !== readyDeviceId) {
    seenDeviceId.current = readyDeviceId;
    if (sessionReady) setSessionReady(false);
  }

  useEffect(() => {
    onRecordingActiveChangeRef.current(closeLocked);
  }, [closeLocked]);

  useEffect(() => () => onRecordingActiveChangeRef.current(false), []);

  const cameraBlocked = requestFailed
    || !permission.hasPermission
    || setup.status === 'unavailable'
    || liveRejected;
  const statusLine = `${connectionLabel} · ${videoOverlayDetail({
    capturePhase,
    video: recording,
    sessionReady,
    cameraBlocked,
    missedNotice,
  })}`;

  let body = (
    <View style={styles.messageWrap}>
      <Message title="Rear camera" body="Checking 1080p at 60 and 30 FPS…" />
    </View>
  );

  if (requestFailed) {
    body = (
      <View style={styles.messageWrap}>
        <Message
          title="Camera permission failed"
          body="DragonSense could not request the camera. Bluetooth capture still works."
        />
      </View>
    );
  } else if (!permission.hasPermission) {
    body = permission.status === 'not-determined' ? (
      <View style={styles.messageWrap}>
        <Message title="Camera" body="Requesting camera access…" />
      </View>
    ) : (
      <View style={styles.messageWrap}>
        <ThemedView type="backgroundElement" style={styles.message}>
          <ThemedText type="smallBold">Camera access is off</ThemedText>
          <ThemedText themeColor="textSecondary">
            DragonSense can still collect Bluetooth readings. Enable the camera in Settings to preview the rear camera.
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
      </View>
    );
  } else if (setup.status === 'unavailable' || liveRejected) {
    const unavailableBody = setup.status === 'unavailable' && setup.reason === 'no-rear-camera'
      ? 'No rear camera is available. Video recording is unavailable. Bluetooth capture still works.'
      : setup.status === 'unavailable' && setup.reason === 'probe-failed'
        ? 'The rear camera could not be checked. Video recording is unavailable. Bluetooth capture still works.'
        : 'Video recording is unavailable. This phone cannot record 1080p at 30 or 60 FPS. Bluetooth capture still works.';
    body = (
      <View style={styles.messageWrap}>
        <Message title="Video recording unavailable" body={unavailableBody} />
      </View>
    );
  } else if (ready) {
    body = (
      <Camera
        style={StyleSheet.absoluteFill}
        device={ready.device}
        isActive
        outputs={[videoOutput]}
        constraints={constraints}
        mirrorMode="off"
        resizeMode="cover"
        onSessionConfigSelected={(config) => {
          const size = videoOutput.currentResolution;
          const fpsMatches = config.selectedFPS === ready.format.fps;
          const sizeMatches = size ? isFullHd(size) : true;
          if (!fpsMatches || !sizeMatches) {
            setLiveRejected(true);
            setSessionReady(false);
          }
        }}
        onPreviewStarted={() => {
          const size = videoOutput.currentResolution;
          if (size && !isFullHd(size)) {
            setLiveRejected(true);
            setSessionReady(false);
            return;
          }
          setSessionReady(true);
        }}
      />
    );
  }

  return (
    <View style={styles.fill}>
      {body}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        accessibilityState={{ disabled: closeLocked }}
        disabled={closeLocked}
        onPress={onClose}
        style={({ pressed }) => [
          styles.close,
          { top: insets.top + Spacing.three },
          closeLocked && styles.closeLocked,
          pressed && !closeLocked && styles.closePressed,
        ]}>
        <Text style={styles.closeLabel}>Close</Text>
      </Pressable>
      <View style={[styles.bar, { paddingBottom: insets.bottom + Spacing.three }]}>
        {ready && (
          <Text style={styles.instruction}>{PREVIEW_INSTRUCTION}</Text>
        )}
        <Text style={styles.status}>{statusLine}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000000' },
  message: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  messageWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
  },
  action: {
    borderRadius: Spacing.three,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: {
    position: 'absolute',
    left: Spacing.three,
    zIndex: 2,
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  closeLocked: { opacity: 0.35 },
  closePressed: { opacity: 0.7 },
  closeLabel: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
    gap: Spacing.one,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    backgroundColor: '#3A3A3A',
  },
  instruction: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  status: { color: '#D0D0D0', fontSize: 14 },
});
