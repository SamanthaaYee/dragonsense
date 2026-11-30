import type { ForceSample } from '../csv/sessionCsv.ts';
import { filterSeries } from './signals.ts';
import { defaults, type Calibration, type Context, type Feature, type FootSample, type Range, type Recording, type Reference, type Settings } from './types.ts';

type Row = Record<string, unknown>;
const LBF_TO_N = 4.4482216153;
const features: Feature[] = ['catchN', 'leftCatchN', 'rightCatchN', 'timingMs', 'leftPct'];

function need(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`Check the sensor recording field "${field}".`);
}
function row(value: unknown, field: string): Row {
  need(typeof value === 'object' && value !== null && !Array.isArray(value), field);
  return value as Row;
}
function list(value: unknown, field: string): unknown[] {
  need(Array.isArray(value), field);
  return value;
}
function number(value: unknown, field: string, min = -Infinity): number {
  need(typeof value === 'number' && Number.isFinite(value) && value >= min, field);
  return value;
}
function integer(value: unknown, field: string): number {
  const n = number(value, field, 0);
  need(Number.isSafeInteger(n), field);
  return n;
}
function label(value: unknown, field: string): string {
  need(typeof value === 'string' && value.trim(), field);
  return value;
}
function choice<T extends string>(value: unknown, options: readonly T[], field: string): T {
  need(options.some((option) => option === value), field);
  return value as T;
}
function flag(value: unknown, field: string) {
  need(typeof value === 'boolean', field);
  return value;
}
function optionalNumber(value: unknown, field: string, min = -Infinity) {
  return value === undefined ? undefined : number(value, field, min);
}
function context(value: unknown): Context {
  const c = row(value, 'context');
  return {
    paddlingSide: c.paddlingSide === undefined ? undefined : choice(c.paddlingSide, ['left', 'right'] as const, 'paddlingSide'),
    athleteId: c.athleteId === undefined ? undefined : label(c.athleteId, 'athleteId'),
    equipmentId: c.equipmentId === undefined ? undefined : label(c.equipmentId, 'equipmentId'),
    footPlacementId: c.footPlacementId === undefined ? undefined : label(c.footPlacementId, 'footPlacementId'),
    effortId: c.effortId === undefined ? undefined : label(c.effortId, 'effortId'),
    drag: optionalNumber(c.drag, 'drag', 0), strokeRateSpm: optionalNumber(c.strokeRateSpm, 'strokeRateSpm', 0),
  };
}
function pair(value: unknown, field: string, min = -Infinity): [number, number] {
  const values = list(value, field);
  need(values.length === 2, field);
  return [number(values[0], field, min), number(values[1], field, min)];
}
function timestamp(value: unknown, field: string) {
  return value == null ? NaN : integer(value, field);
}
function ordered<T>(values: T[], time: (item: T) => number, field: string, allowRepeats = false) {
  let previous = -Infinity;
  for (const item of values) {
    const next = time(item);
    if (!Number.isFinite(next)) continue;
    need(allowRepeats ? next >= previous : next > previous, field);
    previous = next;
  }
  return values;
}
function foot(value: unknown, side: string) {
  const f = row(value, side);
  const c = row(f.calibration, `${side}.calibration`);
  const adcRange = pair(c.adcRange, 'adcRange', 0);
  need(adcRange[0] < adcRange[1], 'adcRange');
  const calibration: Calibration = {
    version: label(c.version, 'calibration.version'), adcRange, noiseN: number(c.noiseN, 'noiseN', 0),
    voltageTable: c.voltageTable === undefined ? undefined : ordered(list(c.voltageTable, 'voltageTable')
      .map((knot) => pair(knot, 'voltageTable knot', 0)), ([adc]) => adc, 'voltageTable ADC order'),
    zeroMv: optionalNumber(c.zeroMv, 'zeroMv', 0), supplyMv: optionalNumber(c.supplyMv, 'supplyMv', 0),
    resistanceOhms: optionalNumber(c.resistanceOhms, 'resistanceOhms', 0),
    minConductanceUs: optionalNumber(c.minConductanceUs, 'minConductanceUs', 0),
    slopeLbfPerUs: optionalNumber(c.slopeLbfPerUs, 'slopeLbfPerUs', 0),
    interceptLbf: optionalNumber(c.interceptLbf, 'interceptLbf'),
  };
  const samples = list(f.samples, `${side}.samples`).map((value): FootSample => {
    const s = row(value, 'foot sample');
    const rawStatus = choice(s.status, ['valid', 'clipped', 'missing', 'invalid'], 'sample.status');
    const timestamp_us = timestamp(s.timestamp_us, 'sample.timestamp_us');
    const adc_raw = timestamp(s.adc_raw, 'sample.adc_raw');
    const status = !Number.isFinite(timestamp_us) || (!Number.isFinite(adc_raw) && rawStatus === 'valid') ? 'missing' : rawStatus;
    return {
      timestamp_us, adc_raw, status, force_N: optionalNumber(s.force_N ?? undefined, 'force_N', 0),
      voltage_mv: optionalNumber(s.voltage_mv ?? undefined, 'voltage_mv', 0),
    };
  });
  return { calibration, samples: ordered(samples, (s) => s.timestamp_us, `${side} sample order`) };
}

function calibrationVersions(value: unknown) {
  const versions = row(value, 'calibrationVersions');
  return { left: label(versions.left, 'left calibration version'), right: label(versions.right, 'right calibration version') };
}

function reference(value: unknown): Reference {
  const r = row(value, 'reference');
  const bands = row(r.required, 'reference.required');
  const required: Reference['required'] = {};
  for (const [key, entry] of Object.entries(bands)) {
    const feature = choice(key, features, 'reference feature');
    const range = pair(entry, key);
    need(range[0] <= range[1], key);
    required[feature] = range;
  }
  const e = r.engagement === undefined ? undefined : row(r.engagement, 'engagement');
  const rules = r.validatedRules === undefined ? undefined : row(r.validatedRules, 'validatedRules');
  const transfer = rules?.insufficientTransfer === undefined ? undefined : row(rules.insufficientTransfer, 'insufficientTransfer');
  return {
    id: label(r.id, 'reference.id'), version: label(r.version, 'reference.version'),
    coachApproved: flag(r.coachApproved, 'coachApproved'), strokeCount: integer(r.strokeCount, 'strokeCount'),
    context: context(r.context), calibrationVersions: calibrationVersions(r.calibrationVersions),
    rateToleranceSpm: number(r.rateToleranceSpm, 'rateToleranceSpm', 0), required,
    averageCatchN: optionalNumber(r.averageCatchN, 'averageCatchN', 0),
    engagement: e && {
      side: choice(e.side, ['left', 'right'], 'engagement.side'),
      direction: choice(e.direction, ['increase', 'decrease'], 'engagement.direction'),
      medianOffsetMs: number(e.medianOffsetMs, 'medianOffsetMs'), required: flag(e.required, 'engagement.required'),
    },
    validatedRules: rules && {
      insufficientTransfer: transfer && {
        feature: choice(transfer.feature, features.filter((key) => key !== 'timingMs'), 'transfer feature'),
        direction: choice(transfer.direction, ['below', 'above'], 'transfer direction'),
      },
      laterByMs: optionalNumber(rules.laterByMs, 'laterByMs', 0),
      variabilityCv: optionalNumber(rules.variabilityCv, 'variabilityCv', 0),
      endDropPct: optionalNumber(rules.endDropPct, 'endDropPct', 0),
      footPosition: rules.footPosition === undefined ? undefined : flag(rules.footPosition, 'footPosition'),
      withinReferencePct: optionalNumber(rules.withinReferencePct, 'withinReferencePct', 0),
    },
    profile: r.profile === undefined ? undefined : list(r.profile, 'reference.profile').map((value) => {
      const p = row(value, 'reference.profile point');
      return { leftN: number(p.leftN, 'leftN', 0), rightN: number(p.rightN, 'rightN', 0) };
    }),
  };
}

function settings(value: unknown) {
  const result: Partial<Settings> = {};
  for (const [key, raw] of Object.entries(row(value, 'settings'))) {
    need(Object.hasOwn(defaults, key), `settings.${key}`);
    result[key as keyof Settings] = number(raw, `settings.${key}`, 0);
  }
  const s = { ...defaults, ...result };
  need(Number.isInteger(s.gridUs) && s.gridUs >= 1000 &&
    s.adcGapUs > 0 && s.footGapUs >= s.gridUs && s.maxPulseUs >= s.gridUs &&
    s.minPulseUs > 0 && s.maxPulseUs > s.minPulseUs && s.missingPulseRatio > 1 &&
    s.transitionUs >= s.gridUs && s.minStrokeUs > 0 && s.maxStrokeUs >= s.minStrokeUs &&
    s.catchFraction > 0 && s.catchFraction <= 1 && s.endFraction > 0 && s.endFraction <= 0.5 &&
    s.minCoverage > 0 && s.minCoverage <= 1 && s.balanceTolerancePct <= 50 &&
    s.minEvaluableStrokes >= 1 && s.minReferenceStrokes >= 1 && s.minTrendStrokes >= 1,
    'analysis settings bounds');
  return result;
}

export function parseRecording(text: string): Recording {
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('Choose a DragonSense sensor session JSON file.'); }
  const r = row(value, 'session');
  need(r.schema === 'dragonsense-sensors-v1', 'schema (dragonsense-sensors-v1)');
  need(r.clock === 'session-us', 'clock (shared session-us)');
  const active = list(r.active, 'active intervals').map((value): Range => {
    const a = row(value, 'active interval');
    const startUs = integer(a.startUs, 'startUs');
    const endUs = integer(a.endUs, 'endUs');
    need(endUs > startUs, 'active interval duration');
    return { startUs, endUs };
  });
  need(active.length && active.every((a, i) => !i || a.startUs >= active[i - 1].endUs), 'ordered active intervals');
  const recordedAt = r.recordedAt === undefined ? undefined : label(r.recordedAt, 'recordedAt');
  if (recordedAt) need(/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(recordedAt) && Number.isFinite(Date.parse(recordedAt)), 'recordedAt ISO timestamp');
  const f = row(r.feet, 'feet');
  const p = r.prior === undefined ? undefined : row(r.prior, 'prior');
  const h = r.hallThreshold === undefined ? undefined : row(r.hallThreshold, 'hallThreshold');
  need((r.hallPulsesUs !== undefined) !== (r.hallAdc !== undefined), 'choose one Hall input');
  const hallAdc = r.hallAdc === undefined ? undefined : ordered(list(r.hallAdc, 'hallAdc').map((value) => {
    const a = row(value, 'hallAdc sample');
    return { timestamp_us: timestamp(a.timestamp_us, 'Hall timestamp'), adc_raw: timestamp(a.adc_raw, 'Hall ADC') };
  }), (a) => a.timestamp_us, 'Hall ADC order');
  const hallThreshold = h && { rise: number(h.rise, 'rise', 0), rearm: number(h.rearm, 'rearm', 0) };
  if (hallAdc) need(hallThreshold && hallThreshold.rise > hallThreshold.rearm, 'Hall threshold and hysteresis');
  return {
    sessionId: label(r.sessionId, 'sessionId'), recordedAt, active, context: context(r.context ?? {}),
    hallPulsesUs: r.hallPulsesUs === undefined ? [] : ordered(list(r.hallPulsesUs, 'hallPulsesUs')
      .map((t) => timestamp(t, 'pulse timestamp')), (t) => t, 'pulse timestamp order', true),
    hallBreaksUs: r.hallBreaksUs === undefined ? undefined : ordered(list(r.hallBreaksUs, 'hallBreaksUs')
      .map((t) => integer(t, 'Hall gap timestamp')), (t) => t, 'Hall gap order'),
    hallAdc, hallThreshold, feet: { left: foot(f.left, 'left'), right: foot(f.right, 'right') },
    settings: r.settings === undefined ? undefined : settings(r.settings),
    reference: r.reference === undefined ? undefined : reference(r.reference),
    prior: p && {
      sessionId: label(p.sessionId, 'prior.sessionId'), context: context(p.context),
      referenceId: label(p.referenceId, 'prior.referenceId'), referenceVersion: label(p.referenceVersion, 'prior.referenceVersion'),
      calibrationVersions: calibrationVersions(p.calibrationVersions), matching: integer(p.matching, 'prior.matching'),
      evaluable: integer(p.evaluable, 'prior.evaluable'), total: integer(p.total, 'prior.total'),
    },
  };
}

export function parseLegacyHall(text: string) {
  const [header, ...lines] = text.trim().split(/\r\n|\r|\n/);
  const columns = header.split(',').map((label) => label.trim());
  const timeIndex = columns.indexOf('time_us');
  const adcIndex = columns.indexOf('adc_value');
  if (timeIndex < 0 || adcIndex < 0) throw new Error('Choose the matching perg_data.csv with time_us and adc_value.');
  const points = lines.map((line) => {
    const row = line.split(',');
    const t = row[timeIndex]?.trim();
    const a = row[adcIndex]?.trim();
    const timestamp_us = t ? Number(t) : NaN;
    const adc_raw = a ? Number(a) : NaN;
    return { timestamp_us: Number.isSafeInteger(timestamp_us) && timestamp_us >= 0 ? timestamp_us : NaN,
      adc_raw: Number.isInteger(adc_raw) && adc_raw >= 0 && adc_raw <= 4095 ? adc_raw : NaN };
  });
  if (!points.some(({ timestamp_us, adc_raw }) => Number.isFinite(timestamp_us + adc_raw))) {
    throw new Error('This Hall CSV has no valid readings.');
  }
  return points;
}

export function legacyRecording(sessionId: string, endUs: number, hallAdc: ReturnType<typeof parseLegacyHall>, samples: ForceSample[]) {
  const series = (side: 'left' | 'right') => filterSeries(samples.filter(({ timeUs }) => timeUs <= endUs)
    .map(({ timeUs, loads }) => ({ t: timeUs, value: (loads[`${side}Top`] + loads[`${side}Bottom`]) * LBF_TO_N })),
  defaults.footGapUs, defaults.footSmoothUs, defaults);
  return {
    recording: { sessionId, active: endUs > 0 ? [{ startUs: 0, endUs }] : [], hallPulsesUs: [],
      hallAdc: hallAdc.filter(({ timestamp_us }) => !Number.isFinite(timestamp_us) || timestamp_us <= endUs),
      hallThreshold: { rise: 1820, rearm: 1670 }, context: {} } satisfies Recording,
    traces: { left: series('left'), right: series('right') },
  };
}
