import type { OpenCapture, TelemetryBatchResult } from "./workoutCapture.ts";

export type VideoSyncAction =
  | { readonly type: "none" }
  | { readonly type: "start"; readonly workoutId: string }
  | { readonly type: "stop" }
  | { readonly type: "start-then-stop"; readonly workoutId: string };

export type WorkoutVideoPorts = {
  isReady: () => boolean;
  start: (workoutId: string) => Promise<void>;
  stop: () => Promise<unknown>;
};

/**
 * Decide from the telemetry transition. A capture that appears in `finished`
 * while nothing was open was both started and stopped by this batch.
 */
export function videoSyncAction(
  previous: OpenCapture | null,
  result: TelemetryBatchResult,
): VideoSyncAction {
  const finished = result.finished[0];
  if (previous === null && finished)
    return { type: "start-then-stop", workoutId: finished.id };
  if (previous === null && result.active)
    return { type: "start", workoutId: result.active.id };
  if (finished) return { type: "stop" };
  return { type: "none" };
}

/**
 * Start and stop video from telemetry transitions.
 * Callers must not wait on these operations before saving telemetry.
 */
export class WorkoutVideoSync {
  private activeCaptureId: string | null = null;
  private pendingStartId: string | null = null;
  private startingId: string | null = null;
  private startedId: string | null = null;
  private abandonedId: string | null = null;
  private readonly ports: WorkoutVideoPorts;

  constructor(ports: WorkoutVideoPorts) {
    this.ports = ports;
  }

  onWorkoutStarted(workoutId: string): void {
    this.activeCaptureId = workoutId;
    this.requestStart(workoutId, true);
  }

  onWorkoutStopped(): void {
    const workoutId = this.activeCaptureId;
    this.activeCaptureId = null;

    if (workoutId && this.pendingStartId === workoutId) {
      this.pendingStartId = null;
    }

    this.requestStop();
  }

  onTelemetry(
    previous: OpenCapture | null,
    result: TelemetryBatchResult,
  ): void {
    const action = videoSyncAction(previous, result);
    this.activeCaptureId = result.active?.id ?? null;
    const closedId = result.finished[0]?.id;
    if (closedId && this.pendingStartId === closedId)
      this.pendingStartId = null;

    if (action.type === "start") this.requestStart(action.workoutId, true);
    if (action.type === "start-then-stop")
      this.requestStart(action.workoutId, false);
    if (action.type === "stop" || action.type === "start-then-stop")
      this.requestStop();
  }

  onRecorderReady(): void {
    const workoutId = this.pendingStartId;
    if (!workoutId || workoutId !== this.activeCaptureId) return;
    this.requestStart(workoutId, true);
  }

  private requestStart(workoutId: string, allowDeferred: boolean): void {
    if (
      this.abandonedId === workoutId ||
      this.startedId === workoutId ||
      this.startingId === workoutId
    )
      return;
    if (!this.ports.isReady()) {
      if (allowDeferred && this.activeCaptureId === workoutId)
        this.pendingStartId = workoutId;
      return;
    }

    if (this.pendingStartId === workoutId) this.pendingStartId = null;
    this.startingId = workoutId;
    void this.ports.start(workoutId).then(
      () => {
        if (this.startingId === workoutId) this.startingId = null;
        this.startedId = workoutId;
      },
      () => {
        if (this.startingId === workoutId) this.startingId = null;
        this.abandonedId = workoutId;
        if (this.pendingStartId === workoutId) this.pendingStartId = null;
      },
    );
  }

  private requestStop(): void {
    void this.ports.stop().catch(() => undefined);
  }
}
