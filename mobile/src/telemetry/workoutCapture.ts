import type { ReceivedTelemetry } from './relayStream.ts';

/**
 * One workout opened by `stats.running === true`.
 * `startedAt` is the triggering record's wall clock (`receivedAtMs`).
 * `originElapsedMs` is that record's monotonic clock (`elapsedMs`), which
 * still means time since the JavaScript runtime started. Workout-relative
 * time is `record.elapsedMs - originElapsedMs` and is not stored in NDJSON.
 */
export interface OpenCapture {
  id: string;
  startedAt: number;
  originElapsedMs: number;
  rows: ReceivedTelemetry[];
}

export interface TelemetryBatchResult {
  active: OpenCapture | null;
  /** Captures closed by `running: false` in this batch. At most one. */
  finished: OpenCapture[];
}

/**
 * Apply one notification batch in order.
 * A stop record is included, then the rest of the batch is ignored.
 * The active capture's `rows` array is appended in place.
 */
export function applyTelemetryBatch(
  active: OpenCapture | null,
  records: readonly ReceivedTelemetry[],
  allocateId: () => string,
): TelemetryBatchResult {
  let current = active;
  const finished: OpenCapture[] = [];
  let stopped = false;

  for (const record of records) {
    if (stopped) break;
    const running = record.message.type === 'stats' ? record.message.running : null;

    if (current === null) {
      if (running === true) {
        current = {
          id: allocateId(),
          startedAt: record.receivedAtMs,
          originElapsedMs: record.elapsedMs,
          rows: [record],
        };
      }
      continue;
    }

    current.rows.push(record);
    if (running === false) {
      finished.push(current);
      current = null;
      stopped = true;
    }
  }

  return { active: current, finished };
}

/** Hand an open capture to the saver. Used when the link drops before STOP. */
export function releaseActiveCapture(active: OpenCapture | null): TelemetryBatchResult {
  if (active === null || active.rows.length === 0) return { active: null, finished: [] };
  return { active: null, finished: [active] };
}

export function enqueueCaptures(
  pending: readonly OpenCapture[],
  finished: readonly OpenCapture[],
): OpenCapture[] {
  return [...pending, ...finished];
}

/**
 * `ok` removes the capture at the head. A failure leaves the queue untouched
 * so a later workout can be appended behind it.
 */
export function completeSaveAttempt(
  pending: readonly OpenCapture[],
  ok: boolean,
): { pending: OpenCapture[]; saved: OpenCapture | null } {
  if (pending.length === 0 || !ok) return { pending: [...pending], saved: null };
  return { pending: pending.slice(1), saved: pending[0] };
}

/**
 * New id for each workout. `crypto.randomUUID` is provided by Node and by Expo,
 * so a remount or an app restart does not reuse an earlier id.
 */
export function createCaptureId(): string {
  const webCrypto = globalThis.crypto;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Unique per capture id, so two workouts started in the same millisecond do not share a file. */
export function captureFileName(capture: OpenCapture): string {
  const stamp = new Date(capture.startedAt).toISOString().replace(/[:.]/g, '-');
  const id = capture.id.replace(/[^a-zA-Z0-9_-]/g, '');
  return `dragonsense-live-${stamp}-${id}.ndjson`;
}
