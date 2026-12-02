import assert from 'node:assert/strict';
import { it } from 'node:test';

import { formatSessionCsv, parseSessionCsv } from '../csv/sessionCsv.ts';
import { parseTelemetry } from '../telemetry/parseTelemetry.ts';
import type { ReceivedTelemetry } from '../telemetry/relayStream.ts';
import { collectWorkout, type WorkoutCapture } from './workoutCapture.ts';

function message(line: string, receivedAtMs: number): ReceivedTelemetry {
  const parsed = parseTelemetry(line);
  if (!parsed.ok) throw new Error('Invalid test telemetry');
  return { line, receivedAtMs, message: parsed.message };
}

function stats(elapsed: number, running = true, left = 10, right = 20, watts = 120) {
  return message(`stats,${+running},400,200,${elapsed * 2.5},${elapsed},${watts},40,0,${left},0,${right},0`, 10_000 + elapsed * 1000);
}

it('starts on the first running stats, includes STOP, and ignores later sessions', () => {
  const capture: WorkoutCapture = { phase: 'waiting', rows: [] };
  const on = stats(0);
  const off = stats(0.2, false);
  const peak = message('foot_peak,13,27', 10100);
  assert.equal(collectWorkout(capture, [stats(50, false), peak]), 'waiting');
  assert.equal(collectWorkout(capture, [on]), 'recording');
  assert.equal(capture.startedAt, on.receivedAtMs);
  assert.equal(collectWorkout(capture, [peak, off, stats(0)]), 'finished');
  assert.deepEqual(capture.rows, [on, peak, off]);
  assert.equal(collectWorkout(capture, [stats(1)]), 'finished');
  assert.deepEqual(capture.rows, [on, peak, off]);
});

it('uses final monitor totals and omits prescribed rests, long gaps and stopped readings from force and power averages', () => {
  const rows = [
    stats(0), stats(0.2), stats(8), stats(8.2),
    stats(10, true, 100, 100, 500), stats(10.2, true, 100, 100, 500),
    message('foot_peak,100,100', 20_200),
    stats(12), stats(12.2), message('foot_peak,15,24', 22_220),
    stats(22, false, 200, 200, 500), stats(100, false),
  ];
  const recorded = parseSessionCsv(formatSessionCsv(rows, 10_000), 'W1;T10,2;T10,0').summary!;
  assert.equal(recorded.elapsed, 22);
  assert.equal(recorded.distance, 55);
  assert.equal(recorded.pace, 200);
  assert.equal(recorded.targetsReached, 2);
  assert.equal(recorded.forceSamples, 6);
  assert.ok(Math.abs(recorded.forceTime - 0.6) < 1e-9);
  assert.equal(recorded.peakCount, 1);
  assert.deepEqual(recorded.peak, { left: 15, right: 24 });
  assert.ok(Math.abs(recorded.watts! - 120) < 1e-9);
  assert.ok(Math.abs(recorded.left! - 10) < 1e-9);
  assert.ok(Math.abs(recorded.right! - 20) < 1e-9);
});

it('counts completed distance pieces and leaves unreported foot loads unavailable after an early stop', () => {
  const rows = [
    message('stats,1,400,200,0,0,120,40,0', 10000),
    message('stats,1,400,200,51,20.4,120,40,0', 30400),
    message('stats,0,200,300,57,22.8,50,20,0', 32800),
  ];
  const summary = parseSessionCsv(formatSessionCsv(rows, 10000), 'W1;D50,0;D50,0').summary!;
  assert.equal(summary.targetsReached, 1);
  assert.equal(summary.left, undefined);
  assert.equal(summary.peak, undefined);
});
