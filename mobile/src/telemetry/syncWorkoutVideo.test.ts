import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { WorkoutVideoSync, videoSyncAction } from './syncWorkoutVideo.ts';
import type { OpenCapture, TelemetryBatchResult } from './workoutCapture.ts';

function capture(id: string): OpenCapture {
  return { id, startedAt: 1_000, originElapsedMs: 10, rows: [] };
}

function batch(active: OpenCapture | null, finished: OpenCapture[] = []): TelemetryBatchResult {
  return { active, finished };
}

function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type Calls = { starts: string[]; stops: number; stopError: boolean };

function ports(ready: { value: boolean }, failStart = false, failStop = false): { calls: Calls; sync: WorkoutVideoSync } {
  const calls: Calls = { starts: [], stops: 0, stopError: false };
  const sync = new WorkoutVideoSync({
    isReady: () => ready.value,
    start: async (workoutId) => {
      calls.starts.push(workoutId);
      if (failStart) throw new Error('recorder failed');
    },
    stop: async () => {
      calls.stops += 1;
      if (failStop) {
        calls.stopError = true;
        throw new Error('video finalize failed');
      }
    },
  });
  return { calls, sync };
}

describe('videoSyncAction', () => {
  it('starts when a workout opens and stops when that workout finishes', () => {
    const workout = capture('workout-1');
    assert.deepEqual(videoSyncAction(null, batch(workout)), { type: 'start', workoutId: 'workout-1' });
    assert.deepEqual(videoSyncAction(workout, batch(null, [workout])), { type: 'stop' });
  });

  it('ignores repeated running records and records appended during rest', () => {
    const workout = capture('workout-1');
    const continued = { ...workout, rows: [...workout.rows, workout.rows[0]].filter(Boolean) };
    assert.deepEqual(videoSyncAction(workout, batch(continued)), { type: 'none' });
    assert.deepEqual(videoSyncAction(workout, batch(workout)), { type: 'none' });
  });

  it('starts then stops when the finished capture was opened in this batch', () => {
    const workout = capture('workout-1');
    assert.deepEqual(videoSyncAction(null, batch(null, [workout])), {
      type: 'start-then-stop',
      workoutId: 'workout-1',
    });
  });
});

describe('WorkoutVideoSync', () => {
  it('starts and stops video with the telemetry workout id', async () => {
    const ready = { value: true };
    const { calls, sync } = ports(ready);
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    sync.onTelemetry(workout, batch(null, [workout]));
    await settled();
    assert.deepEqual(calls.starts, ['workout-1']);
    assert.equal(calls.stops, 1);
  });

  it('does not start again while the same workout keeps running', async () => {
    const { calls, sync } = ports({ value: true });
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    sync.onTelemetry(workout, batch(workout));
    sync.onTelemetry(workout, batch(workout));
    await settled();
    assert.deepEqual(calls.starts, ['workout-1']);
    assert.equal(calls.stops, 0);
  });

  it('does not stop video when a running workout only appends rest records', async () => {
    const { calls, sync } = ports({ value: true });
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    sync.onTelemetry(workout, batch(workout));
    await settled();
    assert.equal(calls.stops, 0);
  });

  it('starts and then stops a workout that opens and closes in one batch', async () => {
    const sequence: string[] = [];
    const sync = new WorkoutVideoSync({
      isReady: () => true,
      start: async (workoutId) => {
        sequence.push(`start:${workoutId}`);
      },
      stop: async () => {
        sequence.push('stop');
      },
    });
    sync.onTelemetry(null, batch(null, [capture('workout-1')]));
    await settled();
    assert.deepEqual(sequence, ['start:workout-1', 'stop']);
  });

  it('starts once the recorder registers if that workout is still active', async () => {
    const ready = { value: false };
    const { calls, sync } = ports(ready);
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    assert.deepEqual(calls.starts, []);
    ready.value = true;
    sync.onRecorderReady();
    await settled();
    assert.deepEqual(calls.starts, ['workout-1']);
  });

  it('does not defer a workout that already finished in the start batch', async () => {
    const ready = { value: false };
    const { calls, sync } = ports(ready);
    sync.onTelemetry(null, batch(null, [capture('workout-1')]));
    ready.value = true;
    sync.onRecorderReady();
    await settled();
    assert.deepEqual(calls.starts, []);
  });

  it('does not start video after the workout stops before the recorder is ready', async () => {
    const ready = { value: false };
    const { calls, sync } = ports(ready);
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    sync.onTelemetry(workout, batch(null, [workout]));
    ready.value = true;
    sync.onRecorderReady();
    await settled();
    assert.deepEqual(calls.starts, []);
  });

  it('does not retry after the recorder rejects the start', async () => {
    const ready = { value: true };
    const { calls, sync } = ports(ready, true);
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    await settled();
    sync.onRecorderReady();
    sync.onTelemetry(workout, batch(workout));
    await settled();
    assert.deepEqual(calls.starts, ['workout-1']);
  });

  it('still lets the caller save telemetry when video stop fails', async () => {
    const { calls, sync } = ports({ value: true }, false, true);
    const workout = capture('workout-1');
    sync.onTelemetry(null, batch(workout));
    const stopped = batch(null, [workout]);
    let saved: OpenCapture | null = null;
    sync.onTelemetry(workout, stopped);
    saved = stopped.finished[0] ?? null;
    await settled();
    assert.equal(calls.stopError, true);
    assert.equal(saved?.id, 'workout-1');
  });
});
