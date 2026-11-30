import { useEffect, useRef, useState } from "react";

import {
  isVideoRecorderReady,
  startVideoRecording,
  stopVideoRecording,
  subscribeVideoRecorder,
} from "@/camera/videoRecordingRegistry";
import { RearCameraPreview } from "@/components/rear-camera-preview";
import { ForceReadings, SessionMetrics } from "@/components/session-readings";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Action, Feedback, TrainingScreen } from "@/components/training-ui";
import { BottomTabInset, MaxContentWidth, Spacing } from "@/constants/theme";
import { errorMessage } from "@/sessions/localFiles";
import { exportSession } from "@/sessions/storage";
import { connectRelay } from "@/telemetry/connectRelay";
import { usePergConnection } from "@/telemetry/pergConnection";
import { formatCapture } from "@/telemetry/relayStream";
import { WorkoutVideoSync } from "@/telemetry/syncWorkoutVideo";
import type { FootPeakTelemetry, StatsTelemetry } from "@/telemetry/types";
import {
  applyTelemetryBatch,
  captureFileName,
  completeSaveAttempt,
  createCaptureId,
  enqueueCaptures,
  releaseActiveCapture,
  type OpenCapture,
} from "@/telemetry/workoutCapture";

type CapturePhase = "idle" | "waiting" | "recording" | "saving" | "retry";

async function writeCapture(capture: OpenCapture) {
  // The file name includes the capture id, so replacing a partial write of this
  // workout cannot replace a different workout.
  const file = new File(Paths.document, captureFileName(capture));
  file.create({ overwrite: true });
  await file.write(formatCapture(capture.rows));
  return file;
}

function Reading({ label, load }: { label: string; load?: number }) {
  return (
    <View style={styles.reading}>
      <ThemedText themeColor="textSecondary">{label}</ThemedText>
      <ThemedText type="smallBold">
        {load === undefined ? "—" : `${load.toFixed(1)} lb`}
      </ThemedText>
    </View>
  );
}

export default function LiveTestScreen() {
  const [status, setStatus] = useState(
    "Connect to the Freenove to receive live readings.",
  );
  const [link, setLink] = useState<
    "idle" | "connecting" | "connected" | "closing"
  >("idle");
  const [stats, setStats] = useState<StatsTelemetry>();
  const [peak, setPeak] = useState<FootPeakTelemetry["loads"]>(null);
  const [capturePhase, setCapturePhase] = useState<CapturePhase>("idle");
  const [captureLabel, setCaptureLabel] = useState(
    "Recording starts when START is pressed on the monitor.",
  );
  const [samples, setSamples] = useState(0);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [savingNow, setSavingNow] = useState(false);
  const [savedFile, setSavedFile] = useState<File>();
  const [fileError, setFileError] = useState("");
  const connection = useRef<ReturnType<typeof connectRelay> | null>(null);
  const recording = useRef<OpenCapture | null>(null);
  const videoSync = useRef(
    new WorkoutVideoSync({
      isReady: isVideoRecorderReady,
      start: startVideoRecording,
      stop: () => stopVideoRecording(),
    }),
  );
  const saveQueue = useRef<OpenCapture[]>([]);
  const draining = useRef(false);
  const unmounted = useRef(false);

  const perg = usePergConnection();
  const { stats, capture } = perg;

  function flushPendingWrites() {
    if (!unmounted.current || draining.current) return;
    const pending = saveQueue.current;
    if (pending.length === 0) return;
    saveQueue.current = [];
    for (const capture of pending)
      void writeCapture(capture).catch(console.error);
  }

  useEffect(
    () => subscribeVideoRecorder(() => videoSync.current.onRecorderReady()),
    [],
  );

  useEffect(
    () => () => {
      unmounted.current = true;
      void connection.current?.close().catch(() => undefined);
      const released = releaseActiveCapture(recording.current);
      recording.current = null;
      if (released.finished.length > 0) {
        saveQueue.current = enqueueCaptures(
          saveQueue.current,
          released.finished,
        );
      }
      flushPendingWrites();
    },
    [],
  );

  const canUseBluetooth =
    (Platform.OS === "ios" || Platform.OS === "android") &&
    Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

  async function drainSaves() {
    if (draining.current) return;
    draining.current = true;
    if (!unmounted.current) setSavingNow(true);
    try {
      while (saveQueue.current.length > 0) {
        const capture = saveQueue.current[0];
        if (!unmounted.current && !recording.current) {
          setCapturePhase("saving");
          setCaptureLabel("Saving workout…");
        }
        try {
          const file = await writeCapture(capture);
          const settled = completeSaveAttempt(saveQueue.current, true);
          saveQueue.current = settled.pending;
          if (unmounted.current) continue;
          setSavedFile(file);
          setFileError("");
          setPendingSaves(saveQueue.current.length);
          if (!recording.current && saveQueue.current.length === 0) {
            setCapturePhase("idle");
            setCaptureLabel("Workout saved.");
          }
        } catch (error) {
          saveQueue.current = completeSaveAttempt(
            saveQueue.current,
            false,
          ).pending;
          if (!unmounted.current) {
            setFileError(
              error instanceof Error
                ? error.message
                : "Could not save the workout.",
            );
            setPendingSaves(saveQueue.current.length);
            if (recording.current) {
              setCapturePhase("recording");
            } else {
              setCapturePhase("retry");
              setCaptureLabel("Could not save the workout.");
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
      setCapturePhase("saving");
      setCaptureLabel("Saving workout…");
    }
    void drainSaves();
  }

  async function disconnect(message = "Disconnected.") {
    const active = connection.current;
    if (!active) return;
    setLink("closing");
    setStatus(message);
    setStats(undefined);
    setPeak(null);
    const released = releaseActiveCapture(recording.current);
    recording.current = null;
    queueFinished(released.finished);
    try {
      await active.close();
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Bluetooth cleanup failed.",
      );
    } finally {
      connection.current = null;
      setLink("idle");
    }
  }

  function connect() {
    if (connection.current) return;
    setLink("connecting");
    setStatus("Starting Bluetooth…");
    connection.current = connectRelay({
      onStatus: setStatus,
      onError: (message) => void disconnect(message),
      onData(records) {
        for (const { message } of records) {
          if (message.type === "stats") {
            setStats(message);
            setLink("connected");
            setStatus("Receiving live data from the Freenove.");
          } else if (message.type === "foot_peak") {
            setPeak(message.loads);
          }
        }
        const previousCapture = recording.current;
        const result = applyTelemetryBatch(
          previousCapture,
          records,
          createCaptureId,
        );
        recording.current = result.active;
        videoSync.current.onTelemetry(previousCapture, result);
        if (result.active) {
          setSamples(result.active.rows.length);
          setCapturePhase("recording");
          setCaptureLabel("Recording workout from the monitor.");
        }
        queueFinished(result.finished);
      },
    });
  }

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

  async function shareCapture() {
    if (!savedFile) return;
    try {
      if (!(await isAvailableAsync()))
        throw new Error("Sharing is unavailable on this phone.");
      await shareAsync(savedFile.uri, {
        mimeType: "application/x-ndjson",
        dialogTitle: "Share PERG capture",
      });
    } catch (error) {
      setFileError(
        error instanceof Error ? error.message : "Could not share the capture.",
      );
    }
  }

  const retryLabel =
    pendingSaves > 1
      ? `Retry saving ${pendingSaves} workouts`
      : "Retry saving workout";

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
        <View style={styles.cameraSection}>
          <RearCameraPreview />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Live Test</ThemedText>
          <ThemedText themeColor="textSecondary">
            {canUseBluetooth
              ? status
              : "Open DragonSense in a native development build to test Bluetooth."}
          </ThemedText>
          {canUseBluetooth && (
            <ThemedText themeColor="textSecondary">{captureLabel}</ThemedText>
          )}
          {canUseBluetooth && (
            <Action
              label={
                link === "idle"
                  ? "Connect to Freenove"
                  : link === "connecting"
                    ? "Cancel connection"
                    : "Disconnect"
              }
              onPress={link === "idle" ? connect : () => void disconnect()}
              disabled={link === "closing"}
            />
          )}

          <ThemedView type="backgroundElement" style={styles.panel}>
            <ThemedText type="smallBold">Foot force</ThemedText>
            <Reading label="Left top" load={stats?.footLoads?.leftTop} />
            <Reading label="Left bottom" load={stats?.footLoads?.leftBottom} />
            <Reading label="Right top" load={stats?.footLoads?.rightTop} />
            <Reading
              label="Right bottom"
              load={stats?.footLoads?.rightBottom}
            />
          </ThemedView>
          <ThemedView type="backgroundElement" style={styles.panel}>
            <Reading
              label="Last stroke peak"
              load={peak ? peak.left + peak.right : undefined}
            />
            <Reading label="Left at peak" load={peak?.left} />
            <Reading label="Right at peak" load={peak?.right} />
          </ThemedView>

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
              {capture.state === "saving" && (
                <Feedback>Saving capture…</Feedback>
              )}
              {capture.state === "retry" && (
                <Action primary onPress={() => void capture.finish()}>
                  Retry saving capture
                </Action>
              )}
              {capture.saved && (
                <Feedback>{`Saved to Sessions as ${capture.saved.name}`}</Feedback>
              )}
              <Feedback error>{capture.error || fileError}</Feedback>

              {(capturePhase === "recording" || savedFile) && (
                <ThemedText themeColor="textSecondary">
                  {samples} messages captured
                </ThemedText>
              )}
              {pendingSaves > 0 && !savingNow && (
                <Action label={retryLabel} onPress={() => void drainSaves()} />
              )}
              {savedFile && (
                <Action
                  label="Share saved capture"
                  onPress={() => void shareCapture()}
                />
              )}
              {fileError !== "" && <ThemedText>{fileError}</ThemedText>}
            </>
          )}
          <SessionMetrics metrics={stats} live />
          <ForceReadings loads={stats?.footLoads} peak={perg.peak} />

          <TrainingScreen title="Live training">
            <Feedback>
              {canUseBluetooth
                ? perg.status
                : "Connect to the Freenove in the native DragonSense development build."}
            </Feedback>
          </TrainingScreen>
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
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  safeArea: {
    flex: 1,
    width: "100%",
    maxWidth: MaxContentWidth,
    alignSelf: "center",
  },
  cameraSection: { paddingHorizontal: Spacing.four, paddingTop: Spacing.three },
  content: {
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  action: {
    borderRadius: Spacing.three,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  panel: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  reading: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
});
