import Constants, { ExecutionEnvironment } from "expo-constants";
import { useKeepAwake } from "expo-keep-awake";
import { useRouter } from "expo-router";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Platform } from "react-native";

import {
  isVideoRecorderReady,
  startVideoRecording,
  stopVideoRecording,
  subscribeVideoRecorder,
} from "../camera/videoRecordingRegistry";
import { useCapture } from "../sessions/useCapture";
import { sendWorkout } from "../workouts/plan";
import { connectRelay, type PergLink } from "./connectRelay";
import type { FootPeakTelemetry, StatsTelemetry } from "./types";

import { WorkoutVideoSync } from "./syncWorkoutVideo";
export const canUseBluetooth =
  (Platform.OS === "ios" || Platform.OS === "android") &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

type Connection = {
  transport: ReturnType<typeof connectRelay>;
  ready: Promise<PergLink>;
  reject: (error: Error) => void;
  link?: PergLink;
};

type ConnectionState = "idle" | "connecting" | "connected" | "closing";
type Controller = {
  state: ConnectionState;
  status: string;
  hasTelemetry: boolean;
  transferring: boolean;
  stats?: StatsTelemetry;
  peak: FootPeakTelemetry["loads"];
  connectLive: () => void;
  disconnectLive: () => Promise<void>;
  transfer: (
    line: string,
    onProgress: (status: string) => void,
    workout?: string,
  ) => Promise<boolean>;
  capture: ReturnType<typeof useCapture>;
};

const Context = createContext<Controller | null>(null);
const IDLE = "Connect to the Freenove to receive live readings.";

function KeepCaptureAwake() {
  useKeepAwake("dragonsense-workout");
  return null;
}

export function PergConnectionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConnectionState>("idle");
  const [status, setStatus] = useState(IDLE);
  const [stats, setStats] = useState<StatsTelemetry>();
  const [peak, setPeak] = useState<FootPeakTelemetry["loads"]>(null);
  const [hasTelemetry, setHasTelemetry] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const current = useRef<Connection | null>(null);
  const closing = useRef<Promise<void> | null>(null);
  const sending = useRef(false);
  const router = useRouter();
  const capture = useCapture(
    ({ id }) => router.navigate({ pathname: "/", params: { captureId: id } }),
    {
      onVideoStart: (workoutId) =>
        videoSync.current.onWorkoutStarted(workoutId),

      onVideoStop: () => videoSync.current.onWorkoutStopped(),
    },
  );

  const videoSync = useRef(
    new WorkoutVideoSync({
      isReady: isVideoRecorderReady,
      start: startVideoRecording,
      stop: stopVideoRecording,
    }),
  );

  useEffect(
    () => subscribeVideoRecorder(() => videoSync.current.onRecorderReady()),
    [],
  );

  function close(connection: Connection, message: string) {
    if (current.current !== connection)
      return closing.current ?? Promise.resolve();
    current.current = null;
    capture.disconnected();
    connection.reject(new Error(message));
    setState("closing");
    setStatus(message);
    setStats(undefined);
    setPeak(null);
    setHasTelemetry(false);
    closing.current = connection.transport
      .close()
      .catch(() => {
        setStatus("Bluetooth cleanup failed. Try connecting again.");
      })
      .finally(() => {
        closing.current = null;
        setState("idle");
      });
    return closing.current;
  }

  useEffect(
    () => () => {
      const connection = current.current;
      current.current = null;
      if (connection) {
        connection.reject(
          new Error("The app closed the Bluetooth connection."),
        );
        void connection.transport.close().catch(() => undefined);
      }
    },
    [],
  );

  function open(onProgress?: (status: string) => void) {
    if (current.current) return current.current;
    let resolve!: (link: PergLink) => void;
    let reject!: (error: Error) => void;
    const ready = new Promise<PergLink>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    setState("connecting");
    setStatus("Starting Bluetooth…");
    const connection: Connection = {
      ready,
      reject,
      transport: connectRelay({
        onStatus(message) {
          setStatus(message);
          onProgress?.(message);
        },
        onReady(link) {
          connection.link = link;
          setHasTelemetry(link.telemetry);
          setState("connected");
          setStatus(
            link.telemetry
              ? "Connected. Waiting for telemetry…"
              : "Connected. Live telemetry requires the phone-relay firmware.",
          );
          resolve(link);
        },
        onData(records) {
          for (const { message } of records) {
            if (message.type === "stats") {
              setStats(message);
              setStatus("Receiving live data from the Freenove.");
            } else if (message.type === "foot_peak") {
              setPeak(message.loads);
            }
          }
          if (current.current === connection) capture.receive(records);
        },
        onError: (message) => void close(connection, message),
      }),
    };
    current.current = connection;
    return connection;
  }

  function connectLive() {
    if (!canUseBluetooth || sending.current || closing.current) return;
    void open().ready.catch(() => undefined);
  }

  async function disconnectLive() {
    if (current.current && !sending.current)
      await close(current.current, "Disconnected.");
  }

  async function transfer(
    line: string,
    onProgress: (status: string) => void,
    workout?: string,
  ) {
    if (!canUseBluetooth)
      throw new Error(
        "Open DragonSense in a native development build to send a workout.",
      );
    if (sending.current || closing.current)
      throw new Error(
        "Wait for the current Bluetooth operation and try again.",
      );
    if (capture.blocksTransfer())
      throw new Error("Finish saving the current capture first.");
    const temporary = !current.current;
    let keepConnected = false;
    sending.current = true;
    setTransferring(true);
    onProgress(temporary ? "Starting Bluetooth…" : "Waiting for the Freenove…");
    const connection = open(onProgress);
    try {
      const link = await connection.ready;
      if (workout && !link.telemetry)
        throw new Error(
          "Install the Freenove phone-relay firmware to save workouts automatically.",
        );
      if (!link.workout)
        throw new Error(
          "Workout controls are unavailable. Update the Freenove firmware and try again.",
        );
      onProgress(
        line === "W1" ? "Clearing the monitor workout…" : "Sending workout…",
      );
      await sendWorkout(line, link.writeWorkout, link.readWorkout);
      if (current.current !== connection)
        throw new Error(
          "The monitor disconnected. Reconnect and send the workout again.",
        );
      if (workout) {
        if (!capture.begin({ name: workout, line }))
          throw new Error("Finish saving the current capture first.");
        keepConnected = true;
      } else capture.cancelWaiting();
      return link.autoArm;
    } finally {
      if (
        (temporary && !keepConnected) ||
        (current.current === connection && !connection.link)
      ) {
        await close(connection, IDLE);
      }
      sending.current = false;
      setTransferring(false);
    }
  }

  return (
    <Context.Provider
      value={{
        state,
        status,
        hasTelemetry,
        transferring,
        stats,
        peak,
        connectLive,
        disconnectLive,
        transfer,
        capture,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function usePergConnection() {
  const controller = useContext(Context);
  if (!controller) throw new Error("The PERG connection provider is missing.");
  return controller;
}
