import type { ReceivedTelemetry } from '../telemetry/relayStream.ts';

export type CapturePhase = 'waiting' | 'recording' | 'finished';
export type CaptureEnd = 'stopped' | 'interrupted';
export type WorkoutCapture = { phase: CapturePhase; startedAt?: number; rows: ReceivedTelemetry[] };

export function collectWorkout(capture: WorkoutCapture, batch: ReceivedTelemetry[]) {
  for (const record of batch) {
    if (capture.phase === 'finished') break;
    const { message } = record;
    if (capture.phase === 'waiting') {
      if (message.type !== 'stats' || !message.running) continue;
      capture.phase = 'recording';
      capture.startedAt = record.receivedAtMs;
    }
    capture.rows.push(record);
    if (message.type === 'stats' && !message.running) capture.phase = 'finished';
  }
  return capture.phase;
}
