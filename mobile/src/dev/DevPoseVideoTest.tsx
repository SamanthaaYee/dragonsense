import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getPoseDetection, type PoseProcessingResult } from '../../modules/pose-landmarker/src/index.ts';

/**
 * Temporary development test for iOS and Android. Delete this file and the one
 * line that renders it from the Live Test screen when pose processing has been
 * checked on device.
 */

const canTestPoseVideo = Platform.OS === 'ios' || Platform.OS === 'android';

function videoDocumentTypes(): string[] {
  // public.mpeg-4 is the iOS file type for MP4. Android filters by MIME type.
  if (Platform.OS === 'ios') return ['video/mp4', 'public.mpeg-4'];
  return ['video/mp4'];
}

type PoseTestState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; result: PoseProcessingResult }
  | { status: 'error'; message: string };

function testWorkoutId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `test-${uuid}`;
  const suffix = Math.floor(Math.random() * 0xffffffff).toString(16);
  return `test-${Date.now().toString(16)}-${suffix}`;
}

function isMp4(name: string, mimeType: string | undefined): boolean {
  const mime = (mimeType ?? '').toLowerCase();
  return name.toLowerCase().endsWith('.mp4') || mime === 'video/mp4';
}

function failureMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  return 'Pose detection failed.';
}

function ResultRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <ThemedText themeColor="textSecondary">{label}</ThemedText>
      <ThemedText type="smallBold" style={styles.value}>{value}</ThemedText>
    </View>
  );
}

export function DevPoseVideoTest() {
  const theme = useTheme();
  const [state, setState] = useState<PoseTestState>({ status: 'idle' });
  const [shareError, setShareError] = useState('');

  if (!__DEV__ || !canTestPoseVideo) return null;

  async function testPoseDetection() {
    setShareError('');
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: videoDocumentTypes(),
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;

      const asset = picked.assets[0];
      if (!isMp4(asset.name, asset.mimeType)) {
        setState({ status: 'error', message: 'Select an MP4 video.' });
        return;
      }

      setState({ status: 'loading' });
      const result = await getPoseDetection().processVideo(asset.uri, testWorkoutId());
      setState({ status: 'success', result });
    } catch (error) {
      setState({ status: 'error', message: failureMessage(error) });
    }
  }

  async function sharePoseFile() {
    if (state.status !== 'success') return;
    try {
      if (!(await isAvailableAsync())) throw new Error('Sharing is unavailable on this phone.');
      await shareAsync(state.result.poseFileUri, {
        mimeType: 'application/x-ndjson',
        dialogTitle: 'Share pose results',
      });
      setShareError('');
    } catch (error) {
      setShareError(failureMessage(error));
    }
  }

  const busy = state.status === 'loading';

  return (
    <ThemedView type="backgroundElement" style={styles.panel}>
      <ThemedText type="smallBold">Development pose test</ThemedText>
      <ThemedText themeColor="textSecondary">
        Pick a saved MP4. This does not use the sensor or start a workout.
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void testPoseDetection()}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: theme.backgroundSelected, opacity: pressed || busy ? 0.7 : 1 },
        ]}>
        <ThemedText type="smallBold">Test Pose Detection</ThemedText>
      </Pressable>

      {busy && (
        <View style={styles.loading}>
          <ActivityIndicator color={theme.text} />
          <ThemedText themeColor="textSecondary">Processing video…</ThemedText>
        </View>
      )}

      {state.status === 'error' && (
        <>
          <ThemedText type="smallBold">Failed</ThemedText>
          <ThemedText themeColor="textSecondary">{state.message}</ThemedText>
        </>
      )}

      {state.status === 'success' && (
        <>
          <ThemedText type="smallBold">Success</ThemedText>
          <ResultRow label="Pose file" value={state.result.poseFileUri} />
          <ResultRow label="Frames" value={String(state.result.frameCount)} />
          <ResultRow label="Duration" value={`${state.result.durationMs} ms`} />
          <ResultRow label="Decoded size" value={`${state.result.width} × ${state.result.height}`} />
          <ResultRow label="Nominal FPS" value={String(state.result.fps)} />
          <Pressable
            accessibilityRole="button"
            onPress={() => void sharePoseFile()}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: theme.backgroundSelected, opacity: pressed ? 0.7 : 1 },
            ]}>
            <ThemedText type="smallBold">Share pose.ndjson</ThemedText>
          </Pressable>
          {shareError !== '' && <ThemedText themeColor="textSecondary">{shareError}</ThemedText>}
        </>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  panel: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  button: { borderRadius: Spacing.three, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  row: { gap: Spacing.one },
  value: { flexShrink: 1 },
});
