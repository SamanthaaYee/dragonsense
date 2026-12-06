import assert from 'node:assert/strict';
import { it } from 'node:test';

import { analyze, distribution, matchSummary, previousWorkout } from './analyze.ts';
import { demoRecording } from './demo.ts';
import { parseRecording } from './recording.ts';
import { edges, forceN, paired, pulseRpm, splitSeries, valueAt } from './signals.ts';
import { defaults, type Recording } from './types.ts';

it('reports 40% / 60% and a 1.5× ratio, with explicit noise and even cases', () => {
  const result = distribution(80, 120, 2, 2);
  assert.deepEqual([result?.leftPct, result?.rightPct], [40, 60]);
  assert.ok(result?.description.includes('right foot applied 1.5×'));
  assert.equal(distribution(1, 1, 2, 2), undefined);
  assert.ok(distribution(80, 0, 2, 2)?.description.includes('no force was detected on your right'));
  assert.ok(distribution(80, 81, 2, 2)?.description.includes('approximately even'));
});

it('integrates irregular force samples over shared valid active time', () => {
  const left = splitSeries([{ t: 0, value: 0 }, { t: 1, value: 24 }, { t: 9, value: 24 }, { t: 10, value: 0 }], 9);
  const right = [[{ t: 1, value: 12 }, { t: 9, value: 36 }]];
  const averages = paired(left, right, [{ startUs: 2, endUs: 4 }, { startUs: 6, endUs: 8 }]);
  assert.equal(averages.coveredUs, 4);
  assert.equal(averages.leftN, 24);
  assert.equal(averages.rightN, 24);
});

it('converts the divider circuit through calibrated voltage and rejects clipping', () => {
  const calibration = { version: 'fixture', noiseN: 1, adcRange: [1, 4094] as [number, number],
    voltageTable: [[0, 0], [200, 200]] as [number, number][], zeroMv: 30, supplyMv: 3300,
    resistanceOhms: 1000, minConductanceUs: 0.3, slopeLbfPerUs: 2, interceptLbf: 1 };
  const sample = { timestamp_us: 0, adc_raw: 100, status: 'valid' as const };
  const expectedN = (2 * 1e6 * 70 / (1000 * 3230) + 1) * 4.4482216153;
  assert.ok(Math.abs(forceN(sample, calibration) - expectedN) < 1e-8);
  assert.ok(Number.isNaN(forceN({ ...sample, status: 'clipped', force_N: 500 }, calibration)));
});

it('uses one hysteretic edge, 750 RPM at 10 ms spacing, and breaks at missing pulses', () => {
  const hall = edges([1500, 1800, 1840, 1810, 1860, 1650, 1850].map((adc_raw, index) =>
    ({ timestamp_us: index * 500, adc_raw })), { rise: 1820, rearm: 1670 }, defaults);
  assert.deepEqual(hall.pulses, [750, 2925]);
  assert.deepEqual(pulseRpm([0, 10_000], [], defaults), [{ t: 5000, value: 750 }]);
  const withDrop = pulseRpm([0, 10000, 20000, 30000, 40000, 60000, 70000], [], defaults);
  assert.ok(Number.isNaN(withDrop[4].value));
  assert.equal(withDrop[5].value, 750);
});

it('finds two independent Hall catches and one complete stroke on a weak-force recording', () => {
  const recording = demoRecording(4);
  for (const foot of Object.values(recording.feet!)) {
    for (const sample of foot.samples) sample.force_N = 0;
  }
  const result = analyze(recording);
  assert.equal(result.catches.length, 2);
  assert.equal(result.hallValidCount, 1);
  assert.ok(Math.abs(result.catches[0] - 1e6) < 30_000);
  assert.equal(result.balance, undefined);
  assert.equal(result.catchN, 0);
  assert.equal(result.strokes[0].timing, 'absent');
});

it('suppresses balance and combined metrics when either sensor is consistently clipped', () => {
  const recording = demoRecording(4);
  for (const sample of recording.feet!.right.samples) sample.status = 'clipped';
  const result = analyze(recording);
  assert.equal(result.hallValidCount, 1);
  assert.equal(result.forceCount, 0);
  assert.equal(result.forceCoverage, 0);
  assert.equal(result.balance, undefined);
  assert.equal(result.catchN, undefined);
});

it('excludes force gaps from coverage and reference evaluation, without bridging either trace', () => {
  const recording = demoRecording();
  const right = recording.feet!.right;
  right.samples = right.samples.filter(({ timestamp_us }) => timestamp_us < 1_070_000 || timestamp_us > 1_190_000);
  const result = analyze(recording);
  assert.ok(result.forceCoverage < 1);
  assert.equal(valueAt(result.right, 1_120_000), undefined);
  assert.equal(result.strokes[0].timing, 'unavailable');
  assert.equal(result.score.evaluable, result.strokes.length - 1);
});

it('does not infer a complete stroke across two workout intervals or a Hall outage', () => {
  const recording = demoRecording(4);
  recording.active = [{ startUs: 0, endUs: 2e6 }, { startUs: 2.1e6, endUs: 4e6 }];
  assert.equal(analyze(recording).hallValidCount, 0);
  recording.active = [{ startUs: 0, endUs: 4e6 }];
  recording.hallPulsesUs = recording.hallPulsesUs.filter((t) => t < 1.8e6 || t > 2.2e6);
  const gap = analyze(recording);
  assert.equal(gap.hallValidCount, 0);
  assert.equal(valueAt(gap.rpm, 2e6), undefined);
});

it('suppresses reference output without a comparable approved reference', () => {
  const recording = demoRecording();
  const approval = analyze(recording);
  assert.ok(approval.score.pct !== undefined && approval.timingDifference !== undefined);
  const { reference, ...descriptive }: Recording = recording;
  const output = analyze(descriptive);
  assert.ok(output.catchN && output.cv && output.profileCount && output.end?.pct);
  assert.equal(output.score.pct, undefined);
  assert.deepEqual(output.evidence, []);
  const changed = analyze({ ...recording, context: { ...recording.context, paddlingSide: 'left' } });
  assert.equal(changed.reference, undefined);
  assert.equal(matchSummary(72, 100, 100)! - matchSummary(64, 100, 100)!, 8);
  assert.equal(matchSummary(72, 100, 200), undefined);
});

it('reads a synchronized recording with calibration metadata, missing pulse markers and thresholds', () => {
  const original = demoRecording(4);
  const decoded = parseRecording(JSON.stringify({
    schema: 'dragonsense-sensors-v1', clock: 'session-us', ...original, settings: { rpmSmoothUs: 90 },
    hallPulsesUs: [...original.hallPulsesUs, null],
  }));
  assert.equal(decoded.feet?.left.calibration.version, 'demo-1');
  assert.equal(decoded.settings?.rpmSmoothUs, 90);
  assert.ok(Number.isNaN(decoded.hallPulsesUs.at(-1)));
  assert.equal(analyze(decoded).hallValidCount, 1);
});


it('derives prior workout counts only for comparable saved recordings with sufficient coverage', () => {
  const current = demoRecording();
  const earlier = { ...demoRecording(), sessionId: 'actual-prior', prior: undefined };
  const prior = previousWorkout(current, earlier);
  assert.equal(prior?.sessionId, earlier.sessionId);
  assert.equal(analyze({ ...current, prior }).score.change, 0);
  assert.equal(previousWorkout(current, { ...earlier, context: { ...earlier.context, drag: 50 } }), undefined);
});


it('treats a missing foot timestamp as a trace break and retains the rest of the file', () => {
  const original = demoRecording(4);
  original.feet!.right.samples[115].timestamp_us = NaN;
  const decoded = parseRecording(JSON.stringify({ schema: 'dragonsense-sensors-v1', clock: 'session-us', ...original }));
  const output = analyze(decoded);
  assert.equal(output.quality.right.missing, 1);
  assert.ok(output.forceCoverage < 1);
  assert.equal(output.hallValidCount, 1);
  assert.equal(valueAt(output.right, 1_150_000), undefined);
});
