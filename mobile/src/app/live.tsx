import Constants, { ExecutionEnvironment } from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { VIDEO_MISSED_BEFORE_CAMERA } from '@/camera/previewStatus';
import { isVideoRecorderReady, startVideoRecording, stopVideoRecording, subscribeVideoRecorder } from '@/camera/videoRecordingRegistry';
import { RearCameraPreview } from '@/components/rear-camera-preview';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { connectRelay } from '@/telemetry/connectRelay';
import { parseTelemetry } from '@/telemetry/parseTelemetry';
import { formatCapture, type ReceivedTelemetry } from '@/telemetry/relayStream';
import type { FootPeakTelemetry, StatsTelemetry } from '@/telemetry/types';
import {
  applyTelemetryBatch,
  captureFileName,
  completeSaveAttempt,
  createCaptureId,
  enqueueCaptures,
  releaseActiveCapture,
  type OpenCapture,
} from '@/telemetry/workoutCapture';
import { WorkoutVideoSync } from '@/telemetry/syncWorkoutVideo';

type CapturePhase = 'idle' | 'recording' | 'saving' | 'retry';

async function writeCapture(capture: OpenCapture) {
  // The file name includes the capture id, so replacing a partial write of this
  // workout cannot replace a different workout.
  const file = new File(Paths.document, captureFileName(capture));
  file.create({ overwrite: true });
  await file.write(formatCapture(capture.rows));
  return file;
}

function Action({ label, onPress, disabled = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed || disabled ? 0.5 : 1 })}>
      <ThemedView type="backgroundSelected" style={styles.action}>
        <ThemedText type="smallBold">{label}</ThemedText>
      </ThemedView>
    </Pressable>
  );
}

function Reading({ label, load }: { label: string; load?: number }) {
  return (
    <View style={styles.reading}>
      <ThemedText themeColor="textSecondary">{label}</ThemedText>
      <ThemedText type="smallBold">{load === undefined ? '—' : `${load.toFixed(1)} lb`}</ThemedText>
    </View>
  );
}

export default function LiveTestScreen() {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState('Connect to the Freenove to receive live readings.');
  const [link, setLink] = useState<'idle' | 'connecting' | 'connected' | 'closing'>('idle');
  const [stats, setStats] = useState<StatsTelemetry>();
  const [peak, setPeak] = useState<FootPeakTelemetry['loads']>(null);
  const [capturePhase, setCapturePhase] = useState<CapturePhase>('idle');
  const [captureLabel, setCaptureLabel] = useState('Recording starts when START is pressed on the monitor.');
  const [samples, setSamples] = useState(0);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [savingNow, setSavingNow] = useState(false);
  const [savedFile, setSavedFile] = useState<File>();
  const [fileError, setFileError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [closeLocked, setCloseLocked] = useState(false);
  const [videoNotice, setVideoNotice] = useState<string | null>(null);
  const connection = useRef<ReturnType<typeof connectRelay> | null>(null);
  const recording = useRef<OpenCapture | null>(null);
  const videoSync = useRef(new WorkoutVideoSync({
    isReady: isVideoRecorderReady,
    start: startVideoRecording,
    stop: () => stopVideoRecording(),
  }));
  const saveQueue = useRef<OpenCapture[]>([]);
  const draining = useRef(false);
  const unmounted = useRef(false);
  const videoBegan = useRef(false);
  const capturePhaseRef = useRef<CapturePhase>('idle');

  useEffect(() => {
    const previous = capturePhaseRef.current;
    if (previous !== 'recording' && capturePhase === 'recording') {
      videoBegan.current = false;
      setVideoNotice(null);
    } else if (previous === 'recording' && capturePhase !== 'recording' && !videoBegan.current) {
      setVideoNotice(VIDEO_MISSED_BEFORE_CAMERA);
    }
    capturePhaseRef.current = capturePhase;
  }, [capturePhase]);

  const onRecordingActiveChange = useCallback((active: boolean) => {
    setCloseLocked(active);
    if (active) {
      videoBegan.current = true;
      setVideoNotice(null);
    }
  }, []);

  function flushPendingWrites() {
    if (!unmounted.current || draining.current) return;
    const pending = saveQueue.current;
    if (pending.length === 0) return;
    saveQueue.current = [];
    for (const capture of pending) void writeCapture(capture).catch(console.error);
  }

  useEffect(() => subscribeVideoRecorder(() => videoSync.current.onRecorderReady()), []);

  useEffect(() => () => {
    unmounted.current = true;
    void connection.current?.close().catch(() => undefined);
    const released = releaseActiveCapture(recording.current);
    recording.current = null;
    if (released.finished.length > 0) {
      saveQueue.current = enqueueCaptures(saveQueue.current, released.finished);
    }
    flushPendingWrites();
  }, []);

  const canUseBluetooth = (Platform.OS === 'ios' || Platform.OS === 'android') &&
    Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

  async function drainSaves() {
    if (draining.current) return;
    draining.current = true;
    if (!unmounted.current) setSavingNow(true);
    try {
      while (saveQueue.current.length > 0) {
        const capture = saveQueue.current[0];
        if (!unmounted.current && !recording.current) {
          setCapturePhase('saving');
          setCaptureLabel('Saving workout…');
        }
        try {
          const file = await writeCapture(capture);
          const settled = completeSaveAttempt(saveQueue.current, true);
          saveQueue.current = settled.pending;
          if (unmounted.current) continue;
          setSavedFile(file);
          setFileError('');
          setPendingSaves(saveQueue.current.length);
          if (!recording.current && saveQueue.current.length === 0) {
            setCapturePhase('idle');
            setCaptureLabel('Workout saved.');
          }
        } catch (error) {
          saveQueue.current = completeSaveAttempt(saveQueue.current, false).pending;
          if (!unmounted.current) {
            setFileError(error instanceof Error ? error.message : 'Could not save the workout.');
            setPendingSaves(saveQueue.current.length);
            if (recording.current) {
              setCapturePhase('recording');
            } else {
              setCapturePhase('retry');
              setCaptureLabel('Could not save the workout.');
            }
          }
          return;
        }
      }
    } finally {
      draining.current = false;
      if (!unmounted.current) setSavingNow(false);
      flushPendingWrites();
    }
  }

  function queueFinished(finished: OpenCapture[]) {
    if (finished.length === 0) return;
    saveQueue.current = enqueueCaptures(saveQueue.current, finished);
    if (unmounted.current) {
      flushPendingWrites();
      return;
    }
    setSamples(finished[finished.length - 1].rows.length);
    setPendingSaves(saveQueue.current.length);
    if (!recording.current) {
      setCapturePhase('saving');
      setCaptureLabel('Saving workout…');
    }
    void drainSaves();
  }

  async function disconnect(message = 'Disconnected.') {
    const active = connection.current;
    if (!active) return;
    setLink('closing');
    setStatus(message);
    setStats(undefined);
    setPeak(null);
    const released = releaseActiveCapture(recording.current);
    recording.current = null;
    queueFinished(released.finished);
    try {
      await active.close();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Bluetooth cleanup failed.');
    } finally {
      connection.current = null;
      setLink('idle');
    }
  }

  function ingestRecords(records: ReceivedTelemetry[]) {
    for (const { message } of records) {
      if (message.type === 'stats') {
        setStats(message);
        setLink('connected');
        setStatus('Receiving live data from the Freenove.');
      } else if (message.type === 'foot_peak') {
        setPeak(message.loads);
      }
    }
    const previousCapture = recording.current;
    const result = applyTelemetryBatch(previousCapture, records, createCaptureId);
    recording.current = result.active;
    videoSync.current.onTelemetry(previousCapture, result);
    if (result.active) {
      setSamples(result.active.rows.length);
      setCapturePhase('recording');
      setCaptureLabel('Recording workout from the monitor.');
    }
    queueFinished(result.finished);
  }

  function connect() {
    if (connection.current) return;
    setLink('connecting');
    setStatus('Starting Bluetooth…');
    connection.current = connectRelay({
      onStatus: setStatus,
      onError: (message) => void disconnect(message),
      onData: ingestRecords,
    });
  }

  function feedMockStats(running: boolean) {
    const line = `stats,${running ? '1' : '0'},0.0,0.0,0.0,0.0,0,0.0,0.0`;
    const parsed = parseTelemetry(line);
    if (!parsed.ok) return;
    ingestRecords([{
      receivedAtMs: Date.now(),
      elapsedMs: performance.now(),
      line,
      message: parsed.message,
    }]);
  }

  async function shareCapture() {
    if (!savedFile) return;
    try {
      if (!(await isAvailableAsync())) throw new Error('Sharing is unavailable on this phone.');
      await shareAsync(savedFile.uri, { mimeType: 'application/x-ndjson', dialogTitle: 'Share PERG capture' });
    } catch (error) {
      setFileError(error instanceof Error ? error.message : 'Could not share the capture.');
    }
  }

  const retryLabel = pendingSaves > 1 ? `Retry saving ${pendingSaves} workouts` : 'Retry saving workout';
  const connectionLabel = link === 'connected'
    ? 'Connected'
    : link === 'connecting'
      ? 'Connecting'
      : link === 'closing'
        ? 'Disconnecting'
        : 'Not connected';

  function closeCamera() {
    if (closeLocked) return;
    setCameraOpen(false);
  }

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.cameraSection}>
          <Action label="Start your workout" onPress={() => setCameraOpen(true)} />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Live Test</ThemedText>
          <ThemedText themeColor="textSecondary">
            {canUseBluetooth ? status : 'Open DragonSense in a native development build to test Bluetooth.'}
          </ThemedText>
          {canUseBluetooth && (
            <ThemedText themeColor="textSecondary">{captureLabel}</ThemedText>
          )}
          {videoNotice && <ThemedText>{videoNotice}</ThemedText>}
          {__DEV__ && (
            <ThemedView type="backgroundElement" style={styles.panel}>
              <ThemedText type="smallBold">Development test controls</ThemedText>
              <ThemedText themeColor="textSecondary">
                Sends a mock PERG stats line through the normal capture path. Open the camera first, then press START, to record. These buttons are not in production builds.
              </ThemedText>
              <Action label="START" onPress={() => feedMockStats(true)} />
              <Action label="STOP" onPress={() => feedMockStats(false)} />
            </ThemedView>
          )}
          {canUseBluetooth && (
            <Action
              label={link === 'idle' ? 'Connect to Freenove' : link === 'connecting' ? 'Cancel connection' : 'Disconnect'}
              onPress={link === 'idle' ? connect : () => void disconnect()}
              disabled={link === 'closing'}
            />
          )}

          <ThemedView type="backgroundElement" style={styles.panel}>
            <ThemedText type="smallBold">Foot force</ThemedText>
            <Reading label="Left top" load={stats?.footLoads?.leftTop} />
            <Reading label="Left bottom" load={stats?.footLoads?.leftBottom} />
            <Reading label="Right top" load={stats?.footLoads?.rightTop} />
            <Reading label="Right bottom" load={stats?.footLoads?.rightBottom} />
          </ThemedView>
          <ThemedView type="backgroundElement" style={styles.panel}>
            <Reading label="Last stroke peak" load={peak ? peak.left + peak.right : undefined} />
            <Reading label="Left at peak" load={peak?.left} />
            <Reading label="Right at peak" load={peak?.right} />
          </ThemedView>

          {canUseBluetooth && (
            <>
              {(capturePhase === 'recording' || savedFile) && (
                <ThemedText themeColor="textSecondary">{samples} messages captured</ThemedText>
              )}
              {pendingSaves > 0 && !savingNow && (
                <Action label={retryLabel} onPress={() => void drainSaves()} />
              )}
              {savedFile && (
                <Action label="Share saved capture" onPress={() => void shareCapture()} />
              )}
              {fileError !== '' && <ThemedText>{fileError}</ThemedText>}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
      <Modal
        visible={cameraOpen}
        animationType="fade"
        presentationStyle="fullScreen"
        statusBarTranslucent
        supportedOrientations={['portrait']}
        onRequestClose={closeCamera}>
        <View style={styles.fill}>
          <RearCameraPreview
            connectionLabel={connectionLabel}
            capturePhase={capturePhase}
            missedNotice={videoNotice}
            onClose={closeCamera}
            onRecordingActiveChange={onRecordingActiveChange}
          />
          {__DEV__ && (
            <View style={[styles.devOverlay, { top: insets.top + Spacing.three }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Simulate workout start"
                onPress={() => feedMockStats(true)}
                style={({ pressed }) => [styles.devButton, pressed && styles.devButtonPressed]}>
                <ThemedText type="smallBold" style={styles.devButtonLabel}>START</ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Simulate workout stop"
                onPress={() => feedMockStats(false)}
                style={({ pressed }) => [styles.devButton, pressed && styles.devButtonPressed]}>
                <ThemedText type="smallBold" style={styles.devButtonLabel}>STOP</ThemedText>
              </Pressable>
            </View>
          )}
        </View>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  safeArea: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  cameraSection: { paddingHorizontal: Spacing.four, paddingTop: Spacing.three },
  content: { padding: Spacing.four, paddingBottom: BottomTabInset + Spacing.four, gap: Spacing.three },
  action: { borderRadius: Spacing.three, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  panel: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  reading: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  devOverlay: {
    position: 'absolute',
    right: Spacing.three,
    zIndex: 3,
    flexDirection: 'row',
    gap: Spacing.two,
  },
  devButton: {
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  devButtonPressed: { opacity: 0.7 },
  devButtonLabel: { color: '#FFFFFF' },
});
