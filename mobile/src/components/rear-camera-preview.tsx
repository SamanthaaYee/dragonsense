import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import type { RearCameraPreviewProps } from '@/components/rear-camera-preview-native';

const RearCameraPreviewNative = lazy(() => import('@/components/rear-camera-preview-native'));

function canUseNativeCamera(): boolean {
  return (Platform.OS === 'ios' || Platform.OS === 'android')
    && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

function Status({ title, body }: { title: string; body: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.message}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText themeColor="textSecondary">{body}</ThemedText>
    </ThemedView>
  );
}

function FallbackScreen({
  title,
  body,
  connectionLabel,
  onClose,
  onRecordingActiveChange,
}: {
  title: string;
  body: string;
  connectionLabel: string;
  onClose: () => void;
  onRecordingActiveChange: (active: boolean) => void;
}) {
  const insets = useSafeAreaInsets();

  useEffect(() => {
    onRecordingActiveChange(false);
  }, [onRecordingActiveChange]);

  return (
    <View style={styles.fill}>
      <View style={styles.messageWrap}>
        <Status title={title} body={body} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={({ pressed }) => [
          styles.close,
          { top: insets.top + Spacing.three },
          pressed && styles.closePressed,
        ]}>
        <Text style={styles.closeLabel}>Close</Text>
      </Pressable>
      <View style={[styles.bar, { paddingBottom: insets.bottom + Spacing.three }]}>
        <Text style={styles.status}>{connectionLabel} · Not recording</Text>
      </View>
    </View>
  );
}

type BoundaryProps = {
  children: ReactNode;
  connectionLabel: string;
  onClose: () => void;
  onRecordingActiveChange: (active: boolean) => void;
};

type BoundaryState = { failed: boolean };

class CameraLoadBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <FallbackScreen
          title="Camera preview unavailable"
          body="Rebuild the development client to include the camera. Bluetooth capture still works."
          connectionLabel={this.props.connectionLabel}
          onClose={this.props.onClose}
          onRecordingActiveChange={this.props.onRecordingActiveChange}
        />
      );
    }
    return this.props.children;
  }
}

export function RearCameraPreview({
  connectionLabel,
  capturePhase,
  missedNotice,
  onClose,
  onRecordingActiveChange,
}: RearCameraPreviewProps) {
  if (!canUseNativeCamera()) {
    return (
      <FallbackScreen
        title="Rear camera"
        body="Open DragonSense in a native development build to preview the rear camera."
        connectionLabel={connectionLabel}
        onClose={onClose}
        onRecordingActiveChange={onRecordingActiveChange}
      />
    );
  }

  return (
    <CameraLoadBoundary
      connectionLabel={connectionLabel}
      onClose={onClose}
      onRecordingActiveChange={onRecordingActiveChange}>
      <Suspense
        fallback={(
          <FallbackScreen
            title="Rear camera"
            body="Loading camera…"
            connectionLabel={connectionLabel}
            onClose={onClose}
            onRecordingActiveChange={onRecordingActiveChange}
          />
        )}>
        <RearCameraPreviewNative
          connectionLabel={connectionLabel}
          capturePhase={capturePhase}
          missedNotice={missedNotice}
          onClose={onClose}
          onRecordingActiveChange={onRecordingActiveChange}
        />
      </Suspense>
    </CameraLoadBoundary>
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
  closePressed: { opacity: 0.7 },
  closeLabel: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: Spacing.one,
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    backgroundColor: '#3A3A3A',
  },
  status: { color: '#D0D0D0', fontSize: 14 },
});
