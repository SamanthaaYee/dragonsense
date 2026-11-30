import type { FootLoads, FootPeakTelemetry, StatsTelemetry } from '../telemetry/types.ts';

type Target = { kind: 'T' | 'D'; target: number; rest: number };

function targets(line?: string): Target[] {
  if (!line || !/^W1(?:;[TD]\d+,\d+)+$/.test(line)) return [];
  return line.split(';').slice(1).map((piece) => {
    const [target, rest] = piece.slice(1).split(',').map(Number);
    return { kind: piece[0] === 'T' ? 'T' : 'D', target, rest };
  });
}

const footTotals = (loads: FootLoads) => [loads.leftTop + loads.leftBottom, loads.rightTop + loads.rightBottom];

export function relaySummary(line?: string) {
  const plan = targets(line);
  let piece = 0;
  let resting = false;
  let startS = 0;
  let startM = 0;
  let started = false;
  let ended = false;
  let last: StatsTelemetry | undefined;
  let previous: StatsTelemetry | undefined;
  let previousWork = false;
  let workTime = 0;
  let wattsArea = 0;
  let spmArea = 0;
  let forceTime = 0;
  let leftArea = 0;
  let rightArea = 0;
  let forceSamples = 0;
  let peak: NonNullable<FootPeakTelemetry['loads']> | undefined;
  let peakCount = 0;

  function addStats(sample: StatsTelemetry) {
    if (ended || (!started && !sample.running)) return;
    if (!started) {
      started = true;
      startS = sample.elapsed;
      startM = sample.distance;
    }
    last = sample;
    const workBefore = piece;
    if (sample.running || (previous && !resting)) {
      while (piece < plan.length) {
        const target = plan[piece];
        if (resting) {
          if (sample.elapsed - startS < target.rest) break;
          startS += target.rest;
          startM = sample.distance;
          resting = false;
          piece++;
        } else {
          const progress = target.kind === 'T' ? sample.elapsed - startS : sample.distance - startM;
          if (progress < target.target) break;
          startS = target.kind === 'T' ? startS + target.target : sample.elapsed;
          startM = target.kind === 'D' ? startM + target.target : sample.distance;
          resting = piece + 1 < plan.length && target.rest > 0;
          if (!resting) piece++;
        }
      }
    }
    const work = sample.running && !resting && (!plan.length || piece < plan.length);
    if (work && sample.footLoads) forceSamples++;
    if (previous && previousWork && work && piece === workBefore) {
      const dt = sample.elapsed - previous.elapsed;
      if (dt > 0 && dt <= 0.5) {
        workTime += dt;
        wattsArea += dt * (sample.watts + previous.watts) / 2;
        spmArea += dt * (sample.spm + previous.spm) / 2;
        if (previous.footLoads && sample.footLoads) {
          const [aLeft, aRight] = footTotals(previous.footLoads);
          const [bLeft, bRight] = footTotals(sample.footLoads);
          forceTime += dt;
          leftArea += dt * (aLeft + bLeft) / 2;
          rightArea += dt * (aRight + bRight) / 2;
        }
      }
    }
    ended = !sample.running;
    previous = sample;
    previousWork = work;
  }

  function addPeak(loads: FootPeakTelemetry['loads']) {
    if (!previousWork || !loads) return;
    peakCount++;
    if (!peak || loads.left + loads.right > peak.left + peak.right) peak = loads;
  }

  function finish() {
    if (!last) return;
    const targetsReached = plan.length ? Math.min(plan.length, piece + Number(resting)) : undefined;
    return {
      elapsed: last.elapsed, distance: last.distance,
      pace: last.distance > 0 && last.elapsed > 0 ? 500 * last.elapsed / last.distance : undefined,
      watts: workTime ? wattsArea / workTime : undefined,
      spm: workTime ? spmArea / workTime : undefined,
      forceSamples, forceTime, left: forceTime ? leftArea / forceTime : undefined,
      right: forceTime ? rightArea / forceTime : undefined, peak, peakCount, targetsReached, targetCount: plan.length,
    };
  }

  return { addStats, addPeak, finish };
}

export type RelaySummary = NonNullable<ReturnType<ReturnType<typeof relaySummary>['finish']>>;
