import { File } from "expo-file-system";
import { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import {
  isVideoRecorderReady,
  startVideoRecording,
  stopVideoRecording,
  subscribeSavedVideo,
  subscribeVideoRecorder,
} from "@/camera/videoRecordingRegistry";
import ConnectBTE from "@/components/connect-bte";
import { RearCameraPreview } from "@/components/rear-camera-preview";
import { ForceReadings, SessionMetrics } from "@/components/session-readings";
import { Action, Feedback, TrainingScreen } from "@/components/training-ui";
import { Spacing } from "@/constants/theme";
import { createWorkoutPoseCoordinator } from "@/pose/workoutPoseCoordinator";
import { writeWorkoutMetadata } from "@/pose/writeWorkoutMetadata";
import { documentsFolder, errorMessage } from "@/sessions/localFiles";
import { exportSession, type SavedSession } from "@/sessions/storage";
import { canUseBluetooth, usePergConnection } from "@/telemetry/pergConnection";
import { WorkoutVideoSync } from "@/telemetry/syncWorkoutVideo";
import { getPoseDetection } from "../../modules/pose-landmarker/src/index.ts";

const poseOnDevice = Platform.OS === "ios" || Platform.OS === "android";

function sessionTelemetryFile(session: SavedSession) {
  return new File(documentsFolder("Sessions"), session.id, session.name);
}

export default function LiveScreen() {
  const [fileError, setFileError] = useState("");
  const [poseNote, setPoseNote] = useState("");
  const unmounted = useRef(false);
  const videoSync = useRef(
    new WorkoutVideoSync({
      isReady: isVideoRecorderReady,
      start: startVideoRecording,
      stop: () => stopVideoRecording(),
    }),
  );
  const poseCoordinator = useRef(
    createWorkoutPoseCoordinator({
      processVideo: (videoUri, workoutId) =>
        getPoseDetection().processVideo(videoUri, workoutId),
      writeMetadata: writeWorkoutMetadata,
      now: () => Date.now(),
      onComplete: () => {
        if (!unmounted.current) setPoseNote("Pose results saved.");
      },
      onError: (error) => {
        if (!unmounted.current) setPoseNote(error.message);
      },
    }),
  );
  const perg = usePergConnection();
  const { state, stats, capture } = perg;

  useEffect(
    () => subscribeVideoRecorder(() => videoSync.current.onRecorderReady()),
    [],
  );

  useEffect(
    () => () => {
      unmounted.current = true;
    },
    [],
  );

  useEffect(() => {
    if (!poseOnDevice) return undefined;
    return subscribeSavedVideo((video) => {
      void poseCoordinator.current.noteVideo(video);
    });
  }, []);

  useEffect(() => {
    const session = capture.saved;
    if (!poseOnDevice || !session) return;
    const startedAt = Date.parse(session.recordedAt ?? session.savedAt);
    if (!Number.isFinite(startedAt)) return;
    const file = sessionTelemetryFile(session);
    void poseCoordinator.current.noteTelemetry({
      workoutId: session.id,
      telemetryFileUri: file.uri,
      telemetryFileName: session.name,
      telemetryCaptureStartedAtMs: startedAt,
    });
  }, [capture.saved]);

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
      <ConnectBTE perg={perg} />
      {canUseBluetooth && (
        <>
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
          {poseNote !== "" && <Feedback>{poseNote}</Feedback>}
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
