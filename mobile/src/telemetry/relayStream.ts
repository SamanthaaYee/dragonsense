import { Buffer } from 'buffer';

import { LineFramer } from './lineFramer.ts';
import { parseTelemetry } from './parseTelemetry.ts';
import type { TelemetryMessage } from './types.ts';

/**
 * Wall-clock and monotonic clocks, both in milliseconds.
 * `receivedAtMs` is Unix epoch time (`Date.now`).
 * `elapsedMs` is monotonic time (`performance.now`) and is not comparable
 * to `receivedAtMs`.
 */
export interface TelemetryClock {
  receivedAtMs: () => number;
  elapsedMs: () => number;
}

export const systemTelemetryClock: TelemetryClock = {
  receivedAtMs: Date.now,
  elapsedMs: () => performance.now(),
};

export interface ReceivedTelemetry {
  receivedAtMs: number;
  elapsedMs: number;
  line: string;
  message: TelemetryMessage;
}

export class RelayStream {
  private readonly framer = new LineFramer();
  private readonly clock: TelemetryClock;

  constructor(clock: TelemetryClock = systemTelemetryClock) {
    this.clock = clock;
  }

  /**
   * Decode one BLE notification. Both clocks are read once here, when the
   * notification arrives, and that pair is copied onto every line this
   * notification completes. A later file write does not sample the clocks again.
   */
  push(base64: string): ReceivedTelemetry[] {
    const receivedAtMs = this.clock.receivedAtMs();
    const elapsedMs = this.clock.elapsedMs();
    const received: ReceivedTelemetry[] = [];
    const chunk = Buffer.from(base64, 'base64').toString('utf8');
    for (const line of this.framer.push(chunk)) {
      const result = parseTelemetry(line);
      if (result.ok) received.push({ receivedAtMs, elapsedMs, line, message: result.message });
    }
    return received;
  }
}

export function formatCapture(records: ReceivedTelemetry[]): string {
  return records
    .map((record) => JSON.stringify({
      receivedAtMs: record.receivedAtMs,
      elapsedMs: record.elapsedMs,
      line: record.line,
      message: record.message,
    }) + '\n')
    .join('');
}
