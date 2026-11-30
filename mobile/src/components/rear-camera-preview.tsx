import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Component, lazy, Suspense, type ReactNode } from 'react';
import { Platform, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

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

type BoundaryState = { failed: boolean };

class CameraLoadBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Status
          title="Camera preview unavailable"
          body="Rebuild the development client to include the camera. Bluetooth capture still works."
        />
      );
    }
    return this.props.children;
  }
}

export function RearCameraPreview() {
  if (!canUseNativeCamera()) {
    return (
      <Status
        title="Rear camera"
        body="Open DragonSense in a native development build to preview the rear camera."
      />
    );
  }

  return (
    <CameraLoadBoundary>
      <Suspense fallback={<Status title="Rear camera" body="Loading camera…" />}>
        <RearCameraPreviewNative />
      </Suspense>
    </CameraLoadBoundary>
  );
}

const styles = StyleSheet.create({
  message: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
});
