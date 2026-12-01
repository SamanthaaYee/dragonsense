import {
  isVideoRecorderReady,
  startVideoRecording,
  stopVideoRecording,
  subscribeVideoRecorder,
} from "@/camera/videoRecordingRegistry";
import { RearCameraPreview } from "@/components/rear-camera-preview";
import { ForceReadings, SessionMetrics } from "@/components/session-readings";
import { Action, Feedback, TrainingScreen } from "@/components/training-ui";
import { Spacing } from "@/constants/theme";
import { errorMessage } from "@/sessions/localFiles";
import { exportSession } from "@/sessions/storage";
import { canUseBluetooth, usePergConnection } from "@/telemetry/pergConnection";
import { WorkoutVideoSync } from "@/telemetry/syncWorkoutVideo";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

export default function LiveScreen() {
  const [fileError, setFileError] = useState("");
  const videoSync = useRef(
    new WorkoutVideoSync({
      isReady: isVideoRecorderReady,
      start: startVideoRecording,
      stop: () => stopVideoRecording(),
    }),
  );
  const perg = usePergConnection();
  const { state, stats, capture } = perg;

  useEffect(
    () => subscribeVideoRecorder(() => videoSync.current.onRecorderReady()),
    [],
  );

  async function exportCapture() {
    if (!capture.saved) return;
    setFileError("");
    try {
      await exportSession(capture.saved);
    } catch (error) {
      setFileError(
        errorMessage(
          error,
          "Could not export the capture. Try again from Sessions.",
        ),
      );
    }
  }

  return (
    <TrainingScreen title="Live training">
      <View style={styles.cameraSection}>
        <RearCameraPreview />
      </View>
      <Feedback>
        {canUseBluetooth
          ? perg.status
          : "Connect to the Freenove in the native DragonSense development build."}
      </Feedback>
      {canUseBluetooth && (
        <>
          <Action
            primary={state === "idle"}
            disabled={state === "closing" || perg.transferring}
            onPress={
              state === "idle"
                ? perg.connectLive
                : () => void perg.disconnectLive()
            }
          >
            {state === "idle"
              ? "Connect to Freenove"
              : state === "connecting"
                ? "Cancel connection"
                : "Disconnect"}
          </Action>
          {capture.state === "waiting" && (
            <Feedback>Ready to record. Tap START on the monitor.</Feedback>
          )}
          {capture.state === "recording" && capture.isAutomatic && (
            <Feedback>{`Recording workout · ${capture.samples} messages. The CSV will save when the monitor stops.`}</Feedback>
          )}
          {capture.state === "saving" && <Feedback>Saving capture…</Feedback>}
          {capture.state === "retry" && (
            <Action primary onPress={() => void capture.finish()}>
              Retry saving capture
            </Action>
          )}
          {capture.saved && (
            <Feedback>{`Saved to Sessions as ${capture.saved.name}`}</Feedback>
          )}
          <Feedback error>{capture.error || fileError}</Feedback>
        </>
      )}
      <SessionMetrics metrics={stats} live />
      <ForceReadings loads={stats?.footLoads} peak={perg.peak} />
      {canUseBluetooth && (
        <>
          {capture.state === "idle" && (
            <Action
              primary
              disabled={
                state !== "connected" ||
                !perg.hasTelemetry ||
                !stats ||
                perg.transferring
              }
              onPress={() => capture.begin()}
            >
              Start manual capture
            </Action>
          )}
          {capture.state === "recording" && !capture.isAutomatic && (
            <Action primary onPress={() => void capture.finish()}>
              Stop and save
            </Action>
          )}
          {capture.saved && (
            <Action onPress={() => void exportCapture()}>Export CSV</Action>
          )}
        </>
      )}
    </TrainingScreen>
  );
}

const styles = StyleSheet.create({
  cameraSection: { paddingHorizontal: Spacing.four, paddingTop: Spacing.three },
});
