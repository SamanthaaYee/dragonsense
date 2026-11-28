import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseTelemetry } from './parseTelemetry.ts';
import type { ReceivedTelemetry } from './relayStream.ts';
import {
  applyTelemetryBatch,
  captureFileName,
  completeSaveAttempt,
  createCaptureId,
  enqueueCaptures,
  releaseActiveCapture,
  type OpenCapture,
} from './workoutCapture.ts';

const DRIVE = 'drive,' + 'ab'.repeat(32);
const PEAK = 'foot_peak,10.0,12.5';

function record(line: string, receivedAtMs: number, elapsedMs: number): ReceivedTelemetry {
  const parsed = parseTelemetry(line);
  if (!parsed.ok) throw new Error(parsed.error);
  return { receivedAtMs, elapsedMs, line, message: parsed.message };
}

function running(on: boolean, receivedAtMs: number, elapsedMs: number): ReceivedTelemetry {
  return record(`stats,${on ? 1 : 0},0,0,0,0,0,0,0`, receivedAtMs, elapsedMs);
}

function ids() {
  let n = 0;
  return () => {
    n += 1;
    return `cap-${n}`;
  };
}

function apply(active: OpenCapture | null, records: ReceivedTelemetry[], allocateId = ids()) {
  return applyTelemetryBatch(active, records, allocateId);
}

describe('automatic workout capture', () => {
  it('does nothing when the first stats message is running false', () => {
    const allocateId = ids();
    const result = apply(null, [running(false, 1_000, 10), record(DRIVE, 1_050, 11)], allocateId);
    assert.equal(result.active, null);
    assert.deepEqual(result.finished, []);
  });

  it('starts a capture on the first running true and keeps that record', () => {
    const start = running(true, 5_000, 40);
    const result = apply(null, [start]);
    assert.ok(result.active);
    assert.equal(result.finished.length, 0);
    assert.equal(result.active.startedAt, 5_000);
    assert.equal(result.active.originElapsedMs, 40);
    assert.deepEqual(result.active.rows, [start]);
    assert.equal(result.active.rows[0].receivedAtMs, start.receivedAtMs);
    assert.equal(result.active.rows[0].elapsedMs, start.elapsedMs);
  });

  it('starts a capture when the first message after connecting is already running', () => {
    const start = running(true, 8_000, 15);
    const result = apply(null, [start]);
    assert.ok(result.active);
    assert.equal(result.active.startedAt, start.receivedAtMs);
    assert.equal(result.active.originElapsedMs, start.elapsedMs);
    assert.equal(result.active.rows.length, 1);
  });

  it('does not open another capture on repeated running true', () => {
    let allocations = 0;
    const allocateId = () => {
      allocations += 1;
      return `only-${allocations}`;
    };
    const started = apply(null, [running(true, 1_000, 10)], allocateId);
    const again = apply(
      started.active,
      [running(true, 1_200, 12), record(DRIVE, 1_200, 12)],
      allocateId,
    );
    assert.ok(again.active);
    assert.equal(again.active.id, started.active?.id);
    assert.equal(again.finished.length, 0);
    assert.equal(allocations, 1);
    assert.equal(again.active.rows.length, 3);
  });

  it('appends stats, drive, and foot_peak while the capture is active', () => {
    const started = apply(null, [running(true, 1_000, 10)]);
    const stats = running(true, 1_100, 11);
    const drive = record(DRIVE, 1_100, 11);
    const peak = record(PEAK, 1_200, 12);
    const result = apply(started.active, [stats, drive, peak]);
    assert.ok(result.active);
    assert.deepEqual(
      result.active.rows.slice(1).map((row) => row.message.type),
      ['stats', 'drive', 'foot_peak'],
    );
    assert.equal(result.active.rows[2].line, DRIVE);
    assert.equal(result.active.rows[3].line, PEAK);
    assert.equal(result.active.rows[3].elapsedMs, 12);
  });

  it('includes the final running false record in the capture that is ready to save', () => {
    const started = apply(null, [running(true, 1_000, 10)]);
    const stop = running(false, 2_000, 50);
    const result = apply(started.active, [record(DRIVE, 1_900, 49), stop]);
    assert.equal(result.active, null);
    assert.equal(result.finished.length, 1);
    const saved = result.finished[0];
    assert.equal(saved.rows[saved.rows.length - 1], stop);
    assert.equal(saved.rows.map((row) => row.message.type).join(','), 'stats,drive,stats');
    assert.equal(saved.originElapsedMs, 10);
  });

  it('keeps every record in a batch in order, including the stats record that opens it', () => {
    const batch = [
      running(true, 1_000, 10),
      record(DRIVE, 1_000, 10),
      record(PEAK, 1_000, 10),
    ];
    const result = apply(null, batch);
    assert.ok(result.active);
    assert.deepEqual(result.active.rows, batch);
  });

  it('ignores records after a stop in the same batch', () => {
    const started = apply(null, [running(true, 1_000, 10)]);
    const stop = running(false, 2_000, 20);
    const late = running(true, 2_000, 20);
    const result = apply(started.active, [
      record(DRIVE, 1_900, 19),
      record(PEAK, 1_950, 19.5),
      stop,
      late,
      record(DRIVE, 2_100, 21),
    ]);
    assert.equal(result.active, null);
    assert.equal(result.finished.length, 1);
    assert.equal(result.finished[0].rows[result.finished[0].rows.length - 1], stop);
    assert.equal(result.finished[0].rows.includes(late), false);
  });

  it('starts a fresh capture from a later running true', () => {
    const allocateId = ids();
    const first = apply(null, [running(true, 1_000, 10)], allocateId);
    const stopped = apply(first.active, [running(false, 2_000, 20)], allocateId);
    const second = apply(stopped.active, [running(true, 3_000, 30)], allocateId);
    assert.equal(stopped.active, null);
    assert.ok(second.active);
    assert.equal(second.active.id === first.active?.id, false);
    assert.equal(second.active.rows.length, 1);
    assert.equal(second.active.startedAt, 3_000);
    assert.equal(second.active.originElapsedMs, 30);
  });

  it('releases the open capture on disconnect without requiring running false', () => {
    const started = apply(null, [running(true, 1_000, 10), record(DRIVE, 1_100, 11)]);
    const released = releaseActiveCapture(started.active);
    assert.equal(released.active, null);
    assert.equal(released.finished.length, 1);
    assert.equal(released.finished[0].rows.length, 2);
    assert.equal(released.finished[0].rows[1].message.type, 'drive');
    assert.deepEqual(releaseActiveCapture(null).finished, []);
  });

  it('keeps a failed save at the head of the queue', () => {
    const started = apply(null, [running(true, 1_000, 10)]);
    const stopped = apply(started.active, [running(false, 2_000, 20)]);
    const pending = enqueueCaptures([], stopped.finished);
    const failed = completeSaveAttempt(pending, false);
    assert.equal(failed.saved, null);
    assert.equal(failed.pending.length, 1);
    assert.equal(failed.pending[0], stopped.finished[0]);
  });

  it('can open a new capture while an earlier one is still waiting to save', () => {
    const allocateId = ids();
    const first = apply(null, [running(true, 1_000, 10)], allocateId);
    const stopped = apply(first.active, [running(false, 2_000, 20)], allocateId);
    const failed = completeSaveAttempt(enqueueCaptures([], stopped.finished), false);
    const second = apply(null, [running(true, 3_000, 30), record(PEAK, 3_100, 31)], allocateId);
    assert.equal(failed.pending.length, 1);
    assert.ok(second.active);
    assert.equal(second.active.id === failed.pending[0].id, false);
    assert.equal(second.active.rows.length, 2);
    const queued = enqueueCaptures(failed.pending, []);
    assert.equal(queued[0].id, failed.pending[0].id);
    assert.equal(queued.length, 1);
  });

  it('gives two captures distinct filenames even when they start in the same millisecond', () => {
    const allocateId = ids();
    const first = apply(null, [running(true, 1_736_000_000_000, 10)], allocateId);
    const second = apply(null, [running(true, 1_736_000_000_000, 11)], allocateId);
    assert.ok(first.active);
    assert.ok(second.active);
    const firstName = captureFileName(first.active);
    const secondName = captureFileName(second.active);
    assert.equal(firstName === secondName, false);
    assert.ok(firstName.includes(first.active.id));
    assert.ok(secondName.includes(second.active.id));
    assert.equal(captureFileName(first.active), captureFileName({ ...first.active }));
  });

  it('gives separate capture sessions distinct filenames and keeps a retry on the original file', () => {
    const startedAt = 1_736_000_000_000;
    const first = apply(null, [running(true, startedAt, 10)], createCaptureId);
    const second = apply(null, [running(true, startedAt, 11)], createCaptureId);
    assert.ok(first.active);
    assert.ok(second.active);
    const firstName = captureFileName(first.active);
    const secondName = captureFileName(second.active);
    assert.equal(first.active.id === second.active.id, false);
    assert.equal(firstName === secondName, false);
    assert.ok(firstName.startsWith('dragonsense-live-'));
    assert.ok(firstName.endsWith(`-${first.active.id}.ndjson`));
    assert.equal(firstName, captureFileName(first.active));
    const failed = completeSaveAttempt(enqueueCaptures([], [first.active]), false);
    assert.equal(captureFileName(failed.pending[0]), firstName);
  });
});
