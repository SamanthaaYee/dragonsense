import { at, edges, filterSeries, forceN, paired, pulseRpm, rightIndex, splitSeries, valueAt } from './signals.ts';
import { defaults, type Context, type Feature, type Range, type Recording, type Reference, type Series, type Settings, type Side } from './types.ts';

export type Stroke = Range & {
  number: number;
  catchEndUs: number;
  hallValid: boolean;
  forceValid: boolean;
  completeForce?: boolean;
  timing?: 'detected' | 'absent' | 'unavailable';
  peakN?: number;
  features: Partial<Record<Feature, number>>;
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => values.length ? sum(values) / values.length : undefined;
const duration = (range: Range) => range.endUs - range.startUs;
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? (sorted[sorted.length >> 1] + sorted[(sorted.length - 1) >> 1]) / 2 : undefined;
};
const signed = (value: number, decimals = 0) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(decimals)}`;

export function distribution(leftN: number, rightN: number, leftNoiseN: number, rightNoiseN: number, s: Settings = defaults) {
  if (!Number.isFinite(leftN + rightN) || leftN + rightN <= 0 || (leftN <= leftNoiseN && rightN <= rightNoiseN)) return;
  const left = 100 * leftN / (leftN + rightN);
  const leftPct = Math.round(left);
  let description: string;
  if (leftN <= leftNoiseN || rightN <= rightNoiseN) {
    description = `Little or no force was detected on your ${leftN <= leftNoiseN ? 'left' : 'right'} foot.`;
  } else if (Math.abs(left - 50) <= s.balanceTolerancePct) {
    description = 'Your measured foot loading was approximately even.';
  } else {
    const heavy = leftN > rightN ? 'left' : 'right';
    const ratio = Math.max(leftN, rightN) / Math.min(leftN, rightN);
    description = `Your ${heavy} foot applied ${ratio.toFixed(1)}× as much measured force as your ${heavy === 'left' ? 'right' : 'left'} foot during the workout.`;
  }
  return { leftPct, rightPct: 100 - leftPct, leftN, rightN, description };
}

function hallStrokes(rpm: Series, active: Range[], s: Settings) {
  const transition = Math.max(1, Math.ceil(s.transitionUs / s.gridUs));
  const lookAhead = Math.max(transition, Math.ceil(s.riseWindowUs / s.gridUs));
  const catches: { t: number; run: number; interval: Range; strength: number }[] = [];
  for (const [run, points] of rpm.entries()) {
    let activeIndex = 0;
    for (let i = transition; i + transition < points.length; i++) {
      const p = points[i];
      while (active[activeIndex] && p.t >= active[activeIndex].endUs) activeIndex++;
      const interval = active[activeIndex];
      if (!interval) break;
      if (points[i - transition].t < interval.startUs || points[i + transition].t >= interval.endUs ||
          points[i - 1].value <= p.value || points[i + 1].value < p.value) continue;
      let plateauEnd = i;
      while (points[plateauEnd + 1]?.value === p.value) plateauEnd++;
      if (plateauEnd + transition >= points.length || points[plateauEnd + transition].t >= interval.endUs) continue;
      const slope = (a: number, b: number) => (points[b].value - points[a].value) * 1e6 / s.gridUs;
      let before = 0;
      let after = 0;
      for (let step = 0; step < transition; step++) {
        if (slope(i - step - 1, i - step) <= -s.rpmSlope) before++;
        if (slope(plateauEnd + step, plateauEnd + step + 1) >= s.rpmSlope) after++;
      }
      if (before < transition * 0.8 || after < transition * 0.8 || plateauEnd - i >= transition) continue;
      let rise = 0;
      for (let j = plateauEnd + 1; j < points.length && j <= i + lookAhead && points[j].t < interval.endUs; j++) {
        rise = Math.max(rise, points[j].value - p.value);
      }
      if (rise < s.riseNadirRpm) continue;
      const candidate = { t: (p.t + points[plateauEnd].t) / 2, run, interval,
        strength: rise + points[i - transition].value - p.value + points[plateauEnd + transition].value - p.value };
      const previous = catches.at(-1);
      if (previous?.run === run && previous.interval === interval && candidate.t - previous.t < s.minStrokeUs) {
        if (candidate.strength > previous.strength) catches[catches.length - 1] = candidate;
      } else catches.push(candidate);
    }
  }
  const strokes: Stroke[] = [];
  for (let i = 0; i + 1 < catches.length; i++) {
    const start = catches[i];
    const end = catches[i + 1];
    if (start.interval !== end.interval) continue;
    const length = end.t - start.t;
    strokes.push({
      number: strokes.length + 1, startUs: start.t, endUs: end.t,
      catchEndUs: start.t + s.catchFraction * length,
      hallValid: start.run === end.run && length >= s.minStrokeUs && length <= s.maxStrokeUs,
      forceValid: false, features: {},
    });
  }
  return { catches: catches.map(({ t }) => t), strokes };
}

function engagement(series: Series, stroke: Stroke, activeStartUs: number, direction: 'increase' | 'decrease', s: Settings) {
  const start = stroke.startUs - s.preCatchUs;
  // An uninterrupted baseline and search window are needed to confirm absence.
  const baselineStart = start - s.transitionUs;
  if (baselineStart < activeStartUs) return { status: 'unavailable' as const };
  const run = series.find((points) => points[0].t <= baselineStart && points.at(-1)!.t >= stroke.catchEndUs);
  if (!run) return { status: 'unavailable' as const };
  const sign = direction === 'increase' ? 1 : -1;
  const baseline = (at(run, baselineStart)! + at(run, start)!) / 2;
  let onset: number | undefined;
  for (let i = rightIndex(run, start); i + 1 < run.length && run[i + 1].t <= stroke.catchEndUs; i++) {
    const a = run[i];
    const b = run[i + 1];
    if (sign * (b.value - a.value) * 1e6 / (b.t - a.t) < s.engageSlopeNPerS) {
      onset = undefined;
      continue;
    }
    onset ??= a.t;
    if (b.t - onset >= s.engagePersistenceUs && sign * (b.value - baseline) >= s.engageChangeN &&
        sign * (b.value - at(run, onset)!) >= s.engageChangeN) {
      return { status: 'detected' as const, offset: (onset - stroke.startUs) / 1000 };
    }
  }
  return { status: 'absent' as const };
}

function comparable(a: Context, b: Context, tolerance: number) {
  return !!a.paddlingSide && a.paddlingSide === b.paddlingSide &&
    !!a.equipmentId && a.equipmentId === b.equipmentId &&
    !!a.footPlacementId && a.footPlacementId === b.footPlacementId &&
    a.drag !== undefined && a.drag === b.drag &&
    (!a.athleteId || !b.athleteId || a.athleteId === b.athleteId) &&
    a.effortId === b.effortId &&
    a.strokeRateSpm !== undefined && b.strokeRateSpm !== undefined &&
    Math.abs(a.strokeRateSpm - b.strokeRateSpm) <= tolerance;
}

function versionsMatch(recording: Recording, versions: Record<Side, string>) {
  return recording.feet?.left.calibration.version === versions.left &&
    recording.feet.right.calibration.version === versions.right;
}

function eligibleReference(recording: Recording, s: Settings) {
  const r = recording.reference;
  if (r?.coachApproved && r.strokeCount >= s.minReferenceStrokes &&
      comparable(recording.context, r.context, r.rateToleranceSpm) && versionsMatch(recording, r.calibrationVersions) &&
      Object.keys(r.required).length > 0 && (!r.required.timingMs || r.engagement?.required)) return r;
}

export function matchSummary(matching: number, evaluable: number, total: number, s: Settings = defaults) {
  if (matching < 0 || matching > evaluable || evaluable > total || evaluable < s.minEvaluableStrokes ||
      evaluable / total < s.minCoverage) return;
  return 100 * matching / evaluable;
}

function compareReference(recording: Recording, strokes: Stroke[], ref: Reference | undefined, s: Settings) {
  if (!ref) return { matching: 0, evaluable: 0 };
  const required = Object.entries(ref.required) as [Feature, [number, number]][];
  const comparableStrokes = strokes.filter((stroke) => stroke.forceValid && stroke.completeForce &&
    (!ref.engagement?.required || stroke.timing === 'detected' || stroke.timing === 'absent') &&
    required.every(([feature]) => stroke.features[feature] !== undefined ||
      (feature === 'timingMs' && ref.engagement?.required && stroke.timing === 'absent')));
  const matching = comparableStrokes.filter((stroke) =>
    !(ref.engagement?.required && stroke.timing === 'absent') && required.every(([feature, [lo, hi]]) => {
      const value = stroke.features[feature];
      return value !== undefined && value >= lo && value <= hi;
    })).length;
  const evaluable = comparableStrokes.length;
  const pct = matchSummary(matching, evaluable, strokes.length, s);
  const prior = recording.prior;
  const previous = prior && prior.sessionId !== recording.sessionId && prior.referenceId === ref.id &&
    prior.referenceVersion === ref.version && versionsMatch(recording, prior.calibrationVersions) &&
    comparable(recording.context, prior.context, ref.rateToleranceSpm) ?
    matchSummary(prior.matching, prior.evaluable, prior.total, s) : undefined;
  return { matching, evaluable, pct, change: pct !== undefined && previous !== undefined ? pct - previous : undefined };
}

export function previousWorkout(current: Recording, candidate: Recording): Recording['prior'] {
  const s = { ...defaults, ...current.settings };
  const reference = eligibleReference(current, s);
  const previousReference = eligibleReference(candidate, s);
  if (!reference || !previousReference || current.sessionId === candidate.sessionId ||
      reference.id !== previousReference.id || reference.version !== previousReference.version ||
      !versionsMatch(candidate, reference.calibrationVersions) ||
      !comparable(current.context, candidate.context, reference.rateToleranceSpm)) return;
  const result = analyze({ ...candidate, prior: undefined }, s);
  if (result.score.pct === undefined) return;
  return { sessionId: candidate.sessionId, context: candidate.context, referenceId: reference.id,
    referenceVersion: reference.version, calibrationVersions: reference.calibrationVersions,
    matching: result.score.matching, evaluable: result.score.evaluable, total: result.strokes.length };
}

function trend(strokes: Stroke[], active: Range[], noiseFloor: number, s: Settings) {
  const first = active[0];
  const last = active.at(-1);
  if (!first || !last) return;
  const span = first === last ? duration(first) * s.endFraction : Math.min(duration(first), duration(last));
  const firstEnd = first.startUs + span;
  const lastStart = last.endUs - span;
  if (firstEnd > lastStart) return;
  const early = strokes.filter(({ startUs, endUs }) => startUs >= first.startUs && endUs <= firstEnd);
  const late = strokes.filter(({ startUs, endUs }) => startUs >= lastStart && endUs <= last.endUs);
  const baseline = early.flatMap(({ features: { catchN } }) => catchN === undefined ? [] : [catchN]);
  const ending = late.flatMap(({ features: { catchN } }) => catchN === undefined ? [] : [catchN]);
  const start = mean(baseline);
  const end = mean(ending);
  const available = baseline.length >= s.minTrendStrokes && ending.length >= s.minTrendStrokes &&
    baseline.length / early.length >= s.minCoverage && ending.length / late.length >= s.minCoverage;
  return { earlyCount: baseline.length, lateCount: ending.length,
    pct: available && start !== undefined && start > noiseFloor && end !== undefined ? 100 * (end - start) / start : undefined };
}

export function analyze(recording: Recording, settings: Partial<Settings> = {}, legacy?: { left: Series; right: Series }) {
  const s = { ...defaults, ...recording.settings, ...settings };
  const { hallPulsesUs, active, feet } = recording;
  const hall = recording.hallAdc && recording.hallThreshold ? edges(recording.hallAdc, recording.hallThreshold, s) :
    { pulses: hallPulsesUs, breaks: recording.hallBreaksUs ?? [] };
  const rpm = filterSeries(pulseRpm(hall.pulses, hall.breaks, s), s.maxPulseUs, s.rpmSmoothUs, s);
  const quality = { left: { count: 0, clipped: 0, missing: 0, invalid: 0 }, right: { count: 0, clipped: 0, missing: 0, invalid: 0 } };
  const points = (side: Side) => feet?.[side].samples.map((sample) => {
    const value = forceN(sample, feet[side].calibration);
    quality[side].count++;
    if (!Number.isFinite(value)) {
      const reason = sample.status === 'valid' ? 'invalid' : sample.status;
      quality[side][reason]++;
    }
    return { t: sample.timestamp_us, value };
  }) ?? [];
  const leftPoints = points('left');
  const rightPoints = points('right');
  const left = legacy?.left ?? filterSeries(leftPoints, s.footGapUs, s.footSmoothUs, s);
  const right = legacy?.right ?? filterSeries(rightPoints, s.footGapUs, s.footSmoothUs, s);
  const { catches, strokes } = hallStrokes(rpm, active, s);
  const total = paired(splitSeries(leftPoints, s.footGapUs), splitSeries(rightPoints, s.footGapUs), active);
  const activeUs = sum(active.map(duration));
  const forceCoverage = activeUs ? total.coveredUs / activeUs : 0;
  const noiseLeft = feet?.left.calibration.noiseN ?? 0;
  const noiseRight = feet?.right.calibration.noiseN ?? 0;
  const noise = noiseLeft + noiseRight;
  const balance = forceCoverage >= s.minCoverage ? distribution(total.leftN, total.rightN, noiseLeft, noiseRight, s) : undefined;
  const reference = eligibleReference(recording, s);
  const profile: { leftN: number; rightN: number }[] = Array.from({ length: 51 }, () => ({ leftN: 0, rightN: 0 }));
  let profileCount = 0;

  for (const stroke of strokes) {
    if (reference?.engagement) stroke.timing = 'unavailable';
    if (!stroke.hallValid || !feet) continue;
    const full = paired(left, right, [stroke]);
    const early = paired(left, right, [{ startUs: stroke.startUs, endUs: stroke.catchEndUs }]);
    if (full.coveredUs < s.minCoverage * duration(stroke) ||
        early.coveredUs < s.minCoverage * (stroke.catchEndUs - stroke.startUs)) continue;
    stroke.forceValid = true;
    stroke.completeForce = full.coveredUs >= duration(stroke) - 1;
    stroke.peakN = full.peakN;
    stroke.features = { leftCatchN: early.leftN, rightCatchN: early.rightN, catchN: early.leftN + early.rightN };
    if (full.leftN + full.rightN > noise) stroke.features.leftPct = 100 * full.leftN / (full.leftN + full.rightN);
    if (reference?.engagement) {
      const { direction, side } = reference.engagement;
      const activeStart = active.find(({ startUs, endUs }) => startUs <= stroke.startUs && endUs > stroke.startUs)!.startUs;
      const timing = engagement(side === 'left' ? left : right, stroke, activeStart, direction, s);
      stroke.timing = timing.status;
      if (timing.offset !== undefined) stroke.features.timingMs = timing.offset;
    }
    if (!stroke.completeForce) continue;
    profileCount++;
    for (const [i, sample] of profile.entries()) {
      const t = stroke.startUs + duration(stroke) * i / (profile.length - 1);
      sample.leftN += valueAt(left, t)!;
      sample.rightN += valueAt(right, t)!;
    }
  }
  const valid = strokes.filter(({ forceValid }) => forceValid);
  const peaks = valid.map(({ peakN }) => peakN!);
  const avgPeak = mean(peaks);
  const catchN = mean(valid.map(({ features }) => features.catchN!));
  const offsets = valid.flatMap(({ features }) => features.timingMs === undefined ? [] : [features.timingMs]);
  const offset = median(offsets);
  const timingDifference = reference?.engagement && offset !== undefined && offsets.length >= s.minEvaluableStrokes &&
    offsets.length / valid.length >= s.minCoverage ? offset - reference.engagement.medianOffsetMs : undefined;
  const cv = peaks.length > 1 && avgPeak !== undefined && avgPeak > noise ?
    100 * Math.sqrt(mean(peaks.map((peak) => (peak - avgPeak) ** 2))!) / avgPeak : undefined;
  const end = trend(strokes, active, noise, s);
  const score = compareReference(recording, strokes, reference, s);
  const evidence: { cue: string; detail: string; icon?: 'repeat' }[] = [];
  const rules = reference?.validatedRules;
  if (reference && rules && score.pct !== undefined) {
    const transfer = rules.insufficientTransfer;
    const range = transfer && reference.required[transfer.feature];
    const featureValues = transfer ? valid.flatMap(({ features }) =>
      features[transfer.feature] === undefined ? [] : [features[transfer.feature]!]) : [];
    const loading = mean(featureValues);
    if (transfer && range && loading !== undefined && featureValues.length / strokes.length >= s.minCoverage &&
        (transfer.direction === 'below' ? loading < range[0] : loading > range[1])) {
      evidence.push({ cue: 'Focus on transferring body weight onto the paddle at the catch.',
        detail: `Mean ${featureLabel(transfer.feature)} was ${loading.toFixed(1)}, ${transfer.direction} the approved range of ${range.join('–')}.` });
    }
    if (rules.laterByMs !== undefined && timingDifference !== undefined && timingDifference > rules.laterByMs) {
      evidence.push({ cue: 'Focus on establishing your connection with the paddle earlier.',
        detail: `Median foot engagement occurred ${timingDifference.toFixed(0)} ms later than your reference.` });
    }
    if (rules.variabilityCv !== undefined && cv !== undefined && cv > rules.variabilityCv) {
      evidence.push({ icon: 'repeat', cue: 'Focus on repeating a consistent catch movement.',
        detail: `Peak force varied by ${cv.toFixed(0)}% CV across ${valid.length} strokes.` });
    }
    if (rules.endDropPct !== undefined && end?.pct !== undefined && end.pct < -rules.endDropPct) {
      evidence.push({ icon: 'repeat', cue: 'Try to maintain consistent engagement throughout each interval.',
        detail: `Mean catch force changed by ${signed(end.pct)}% between comparable early and late segments.` });
    }
    const leftRange = reference.required.leftPct;
    const leftPct = mean(valid.flatMap(({ features }) => features.leftPct === undefined ? [] : [features.leftPct]));
    if (rules.footPosition && leftRange && leftPct !== undefined &&
        (leftPct < leftRange[0] || leftPct > leftRange[1])) {
      evidence.push({ cue: 'Review your foot positioning and weight transfer with your coach.',
        detail: `Mean per-stroke left loading was ${leftPct.toFixed(0)}%; the reference range is ${leftRange.join('–')}%.` });
    }
    if (!evidence.length && rules.withinReferencePct !== undefined && score.pct >= rules.withinReferencePct) {
      evidence.push({ cue: 'Your measured loading pattern was consistent with your reference.',
        detail: `${score.matching} of ${score.evaluable} evaluable strokes matched the approved ranges.` });
    }
  }
  const endUs = Math.max(rpm.at(-1)?.at(-1)?.t ?? 0, left.at(-1)?.at(-1)?.t ?? 0,
    right.at(-1)?.at(-1)?.t ?? 0, active.at(-1)?.endUs ?? 0);
  const representativeUs = catches[0] === undefined ? 0 : Math.max(0, catches[0] - s.preCatchUs);
  return { rpm, left, right, catches, strokes, endUs, representativeUs, balance, forceCoverage,
    active, quality, hallPulseCount: hall.pulses.length, hallValidCount: strokes.filter(({ hallValid }) => hallValid).length,
    forceCount: valid.length, catchN, leftCatchN: mean(valid.map(({ features }) => features.leftCatchN!)),
    rightCatchN: mean(valid.map(({ features }) => features.rightCatchN!)), cv, end, reference, score, timingDifference,
    timingCount: offsets.length, absentCount: valid.filter(({ timing }) => timing === 'absent').length,
    evidence: evidence.slice(0, 2), profileCount,
    profile: profileCount ? profile.map(({ leftN, rightN }) => ({ leftN: leftN / profileCount, rightN: rightN / profileCount })) : [],
  };
}

function featureLabel(feature: Feature) {
  return { catchN: 'combined catch force (N)', leftCatchN: 'left catch force (N)',
    rightCatchN: 'right catch force (N)', timingMs: 'timing (ms)', leftPct: 'left loading (%)' }[feature];
}

export type Analysis = ReturnType<typeof analyze>;
