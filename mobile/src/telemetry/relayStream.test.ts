import assert from 'node:assert/strict';
import { Buffer } from 'buffer';
import { describe, it } from 'node:test';

import { parseTelemetry } from './parseTelemetry.ts';
import { formatCapture, RelayStream, type TelemetryClock } from './relayStream.ts';

const STATS = 'stats,1,85.5,120.5,250.0,45.2,120,28.0,-5.0,11.1,22.2,33.3,44.4';
const STOPPED = 'stats,0,0,0,0,0,0,0,0';
const PEAK = 'foot_peak,33.3,77.7';

function encode(text: string): string {
  return Buffer.from(text).toString('base64');
}

function fixedClock(receivedAtMs: number, elapsedMs: number): TelemetryClock {
  return {
    receivedAtMs: () => receivedAtMs,
    elapsedMs: () => elapsedMs,
  };
}

describe('current Freenove relay', () => {
  it('decodes all four loads in the logger’s wire order', () => {
    const result = parseTelemetry(STATS);
    assert.equal(result.ok, true);
    if (!result.ok || result.message.type !== 'stats') return;
    assert.deepEqual(result.message.footLoads, {
      leftBottom: 11.1,
      leftTop: 22.2,
      rightTop: 33.3,
      rightBottom: 44.4,
    });
    assert.equal(parseTelemetry(STATS.replace('11.1', '-1')).ok, false);
    assert.equal(parseTelemetry(STATS.replace('44.4', 'NaN')).ok, false);
  });

  it('decodes a simultaneous peak and the peak reset', () => {
    assert.deepEqual(parseTelemetry(PEAK), {
      ok: true,
      message: { type: 'foot_peak', loads: { left: 33.3, right: 77.7 } },
    });
    assert.deepEqual(parseTelemetry('foot_peak'), {
      ok: true,
      message: { type: 'foot_peak', loads: null },
    });
    assert.equal(parseTelemetry('foot_peak,33.3,-1').ok, false);
  });

  it('reassembles base64 notification fragments and saves timestamped records', () => {
    let receivedAtMs = 0;
    let elapsedMs = 0;
    const stream = new RelayStream({
      receivedAtMs: () => receivedAtMs,
      elapsedMs: () => elapsedMs,
    });
    const drive = 'drive,' + '00ff'.repeat(16);
    const input = [STATS, drive, PEAK, 'foot_peak', 'bad line'].join('\n') + '\n';
    const rows = [];
    for (let index = 0; index < input.length; index += 20) {
      receivedAtMs = 1000 + index;
      elapsedMs = 5000 + index;
      const chunk = Buffer.from(input.slice(index, index + 20)).toString('base64');
      rows.push(...stream.push(chunk));
    }
    assert.deepEqual(rows.map((row) => row.line), [STATS, drive, PEAK, 'foot_peak']);
    assert.deepEqual(rows.map((row) => row.message.type), ['stats', 'drive', 'foot_peak', 'foot_peak']);
    assert.equal(rows[0].receivedAtMs, 1060);
    assert.equal(rows[0].elapsedMs, 5060);
    const saved = formatCapture(rows).trimEnd().split('\n').map((row) => JSON.parse(row));
    assert.deepEqual(saved, rows);
  });

  it('stores both timestamps from the injected clock and keeps them in the NDJSON', () => {
    const stream = new RelayStream(fixedClock(1_736_000_000_000, 12.5));
    const [row] = stream.push(encode(`${STOPPED}\n`));
    assert.equal(row.receivedAtMs, 1_736_000_000_000);
    assert.equal(row.elapsedMs, 12.5);
    assert.equal(row.line, STOPPED);
    const parsed = parseTelemetry(STOPPED);
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.deepEqual(row.message, parsed.message);

    const saved = JSON.parse(formatCapture([row]).trim());
    assert.deepEqual(saved, {
      receivedAtMs: 1_736_000_000_000,
      elapsedMs: 12.5,
      line: STOPPED,
      message: row.message,
    });
  });

  it('preserves monotonic elapsed timestamps taken when the notification arrives', () => {
    let receivedAtMs = 1_736_000_000_000;
    let elapsedMs = 10;
    const stream = new RelayStream({
      receivedAtMs: () => receivedAtMs,
      elapsedMs: () => elapsedMs,
    });
    const first = stream.push(encode(`${STOPPED}\n`));
    receivedAtMs = 1_736_000_000_040;
    elapsedMs = 25.5;
    const second = stream.push(encode('drive,\n'));
    receivedAtMs = 1_736_000_009_999;
    elapsedMs = 9_999;

    assert.equal(first[0].elapsedMs, 10);
    assert.equal(second[0].elapsedMs, 25.5);
    assert.ok(second[0].elapsedMs > first[0].elapsedMs);
    const saved = formatCapture([...first, ...second]).trimEnd().split('\n').map((row) => JSON.parse(row));
    assert.deepEqual(saved.map((row) => row.elapsedMs), [10, 25.5]);
    assert.deepEqual(saved.map((row) => row.receivedAtMs), [1_736_000_000_000, 1_736_000_000_040]);
  });

  it('assigns one timestamp pair to every line completed by a single notification', () => {
    let receivedReads = 0;
    let elapsedReads = 0;
    const stream = new RelayStream({
      receivedAtMs: () => {
        receivedReads += 1;
        return 2_000;
      },
      elapsedMs: () => {
        elapsedReads += 1;
        return 80;
      },
    });
    const drive = 'drive,' + 'ab'.repeat(32);
    const rows = stream.push(encode([STATS, drive, 'not telemetry', PEAK].join('\n') + '\n'));
    assert.equal(receivedReads, 1);
    assert.equal(elapsedReads, 1);
    assert.deepEqual(rows.map((row) => row.line), [STATS, drive, PEAK]);
    assert.deepEqual(rows.map((row) => row.receivedAtMs), [2_000, 2_000, 2_000]);
    assert.deepEqual(rows.map((row) => row.elapsedMs), [80, 80, 80]);
    for (const row of rows) {
      const parsed = parseTelemetry(row.line);
      assert.equal(parsed.ok, true);
      if (parsed.ok) assert.deepEqual(row.message, parsed.message);
    }
  });
});
