import { useEffect, useRef, useState } from "react";

import { formatSessionCsv } from "../csv/sessionCsv";
import type { ReceivedTelemetry } from "../telemetry/relayStream";
import { errorMessage, localId } from "./localFiles";
import { saveSession, type SavedSession } from "./storage";
import {
  collectWorkout,
  type CaptureEnd,
  type WorkoutCapture,
} from "./workoutCapture";

type ViewState = "idle" | "waiting" | "recording" | "saving" | "retry";
type SentWorkout = { name: string; line: string };
type PendingCapture = WorkoutCapture & {
  id: string;
  workout?: SentWorkout;
  end?: CaptureEnd;
  videoStopped?: boolean;
};

type VideoCallbacks = {
  onVideoStart?: (workoutId: string) => void;
  onVideoStop?: () => void;
};

export function useCapture(
  onComplete: (session: SavedSession) => void,
  video?: VideoCallbacks,
) {
  const capture = useRef<PendingCapture | undefined>(undefined);
  const saving = useRef(false);
  const statsTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(statsTimer.current), []);
  const [state, setState] = useState<ViewState>("idle");
  const [samples, setSamples] = useState(0);
  const [saved, setSaved] = useState<SavedSession>();
  const [error, setError] = useState("");

  function begin(workout?: SentWorkout) {
    if (capture.current && capture.current.phase !== "waiting") return false;
    const now = new Date();
    capture.current = {
      id: localId(now),
      workout,
      phase: workout ? "waiting" : "recording",
      startedAt: workout ? undefined : now.getTime(),
      rows: [],
    };
    setState(workout ? "waiting" : "recording");
    setSamples(0);
    setSaved(undefined);
    setError("");
    return true;
  }

  async function finish(end?: CaptureEnd) {
    const pending = capture.current;
    if (!pending || pending.startedAt === undefined || saving.current) return;
    if (pending.workout && !pending.videoStopped) {
      pending.videoStopped = true;
      video?.onVideoStop?.();
    }
    clearTimeout(statsTimer.current);
    pending.phase = "finished";
    pending.end ??= end;
    setError("");
    if (!pending.rows.length) {
      capture.current = undefined;
      setState("idle");
      setError("No telemetry arrived during this capture.");
      return;
    }
    saving.current = true;
    setState("saving");
    let session: SavedSession;
    try {
      const recordedAt = new Date(pending.startedAt).toISOString();
      const filePrefix = pending.workout?.name.slice(0, 60) || "dragonsense";
      session = await saveSession(
        {
          id: pending.id,
          name: `${filePrefix}-${pending.id}.csv`,
          recordedAt,
          savedAt: new Date().toISOString(),
          source: "live",
          workout: pending.workout
            ? { ...pending.workout, end: pending.end ?? "interrupted" }
            : undefined,
        },
        formatSessionCsv(pending.rows, pending.startedAt),
      );
    } catch (failure) {
      setError(
        errorMessage(
          failure,
          "Could not save the capture. Retry saving when storage is available.",
        ),
      );
      setState("retry");
      return;
    } finally {
      saving.current = false;
    }
    capture.current = undefined;
    setSaved(session);
    setState("idle");
    if (pending.workout) onComplete(session);
  }

  function receive(records: ReceivedTelemetry[]) {
    const pending = capture.current;
    if (!pending || pending.phase === "finished") return;
    if (pending.workout) {
      const before = pending.phase;
      const next = collectWorkout(pending, records);
      if (before === "waiting" && next === "recording") {
        setState("recording");
        video?.onVideoStart?.(pending.id);
      }
      if (next === "finished") {
        void finish("stopped");
      } else if (
        next === "recording" &&
        records.some(({ message }) => message.type === "stats")
      ) {
        clearTimeout(statsTimer.current);
        statsTimer.current = setTimeout(() => void finish("interrupted"), 5000);
      }
    } else {
      for (const record of records) pending.rows.push(record);
    }
    if (pending.phase !== "waiting") setSamples(pending.rows.length);
  }

  function cancelWaiting() {
    if (capture.current?.phase !== "waiting") return false;
    capture.current = undefined;
    setState("idle");
    return true;
  }

  function disconnected() {
    if (cancelWaiting()) {
      setError(
        "Connection lost before START. Reconnect and send the workout again to record it.",
      );
    } else if (capture.current?.phase === "recording")
      void finish("interrupted");
  }

  return {
    state,
    samples,
    saved,
    error,
    begin,
    receive,
    finish,
    cancelWaiting,
    disconnected,
    blocksTransfer: () =>
      !!capture.current && capture.current.phase !== "waiting",
    isAutomatic: !!capture.current?.workout,
  };
}
