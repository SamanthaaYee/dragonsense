import type { Calibration, FootSample, Point, Range, Series, Settings } from './types.ts';

export function rightIndex(points: Point[], t: number) {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function at(points: Point[], t: number) {
  const i = rightIndex(points, t);
  const after = points[i];
  if (after?.t === t) return after.value;
  const before = points[i - 1];
  if (before && after) return before.value + (after.value - before.value) * (t - before.t) / (after.t - before.t);
}

export function valueAt(series: Series, t: number) {
  let lo = 0;
  let hi = series.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (series[mid].at(-1)!.t < t) lo = mid + 1;
    else hi = mid;
  }
  return series[lo] ? at(series[lo], t) : undefined;
}

function regularize(points: Point[], settings: Settings, windowUs: number) {
  const step = settings.gridUs;
  const grid: Point[] = [];
  for (let t = Math.ceil(points[0].t / step) * step, i = 1; t <= points.at(-1)!.t; t += step) {
    while (points[i].t < t) i++;
    const a = points[i - 1];
    const b = points[i];
    grid.push({ t, value: a.value + (b.value - a.value) * (t - a.t) / (b.t - a.t) });
  }
  const half = Math.floor(windowUs / (2 * step));
  const sums = [0];
  for (const point of grid) sums.push(sums.at(-1)! + point.value);
  return grid.map(({ t }, i) => {
    const start = Math.max(0, i - half);
    const end = Math.min(grid.length, i + half + 1);
    return { t, value: (sums[end] - sums[start]) / (end - start) };
  });
}

export function splitSeries(points: Point[], gapUs: number): Series {
  const result: Series = [];
  let run: Point[] = [];
  function finish() {
    if (run.length > 1) result.push(run);
    run = [];
  }
  for (const point of points) {
    if (!Number.isFinite(point.t) || !Number.isFinite(point.value) || (run.length && point.t - run.at(-1)!.t > gapUs)) {
      finish();
    }
    if (Number.isFinite(point.t) && Number.isFinite(point.value) && (!run.length || point.t > run.at(-1)!.t)) run.push(point);
  }
  finish();
  return result;
}

export function filterSeries(points: Point[], gapUs: number, windowUs: number, settings: Settings): Series {
  return splitSeries(points, gapUs).map((run) => regularize(run, settings, windowUs)).filter((run) => run.length > 1);
}

export function edges(samples: NonNullable<import('./types.ts').Recording['hallAdc']>,
  threshold: { rise: number; rearm: number }, settings: Settings) {
  const pulses: number[] = [];
  const breaks: number[] = [];
  let previous: typeof samples[number] | undefined;
  let armed = false;
  for (const sample of samples) {
    if (!Number.isFinite(sample.timestamp_us) || !Number.isFinite(sample.adc_raw) ||
        (previous && (sample.timestamp_us <= previous.timestamp_us || sample.timestamp_us - previous.timestamp_us > settings.adcGapUs))) {
      armed = false;
      previous = undefined;
      // A non-finite row still breaks the next pulse pair.
      breaks.push(pulses.at(-1) ?? 0);
    }
    if (!Number.isFinite(sample.timestamp_us) || !Number.isFinite(sample.adc_raw)) continue;
    if (sample.adc_raw <= threshold.rearm) armed = true;
    if (armed && previous && previous.adc_raw < threshold.rise && sample.adc_raw >= threshold.rise) {
      const fraction = (threshold.rise - previous.adc_raw) / (sample.adc_raw - previous.adc_raw);
      pulses.push(previous.timestamp_us + fraction * (sample.timestamp_us - previous.timestamp_us));
      armed = false;
    }
    previous = sample;
  }
  return { pulses, breaks };
}

export function pulseRpm(pulses: number[], breaks: number[], s: Settings) {
  const points: Point[] = [];
  let previous: number | undefined;
  let breakIndex = 0;
  const recent: number[] = [];
  for (const t of pulses) {
    if (!Number.isFinite(t)) {
      previous = undefined;
      recent.length = 0;
      points.push({ t: NaN, value: NaN });
      continue;
    }
    if (previous === undefined) {
      previous = t;
      continue;
    }
    const interval = t - previous;
    if (interval <= s.minPulseUs && interval >= 0) continue;
    while (breakIndex < breaks.length && breaks[breakIndex] < previous) breakIndex++;
    const sorted = [...recent].sort((a, b) => a - b);
    const typical = sorted[sorted.length >>> 1];
    if (interval < 0 || interval >= s.maxPulseUs || (breaks[breakIndex] ?? Infinity) < t ||
        (recent.length >= 4 && interval > typical * s.missingPulseRatio)) {
      points.push({ t: NaN, value: NaN });
      recent.length = 0;
    } else {
      points.push({ t: (previous + t) / 2, value: 7_500_000 / interval });
      recent.push(interval);
      if (recent.length > 8) recent.shift();
    }
    previous = t;
  }
  return points;
}

export function forceN(sample: FootSample, cal: Calibration) {
  const raw = sample.adc_raw;
  if (sample.status !== 'valid' || !cal.version || !Number.isFinite(raw) ||
      raw < cal.adcRange[0] || raw > cal.adcRange[1]) return NaN;
  if (sample.force_N !== undefined) return sample.force_N >= 0 ? sample.force_N : NaN;
  const { voltageTable, zeroMv, supplyMv, resistanceOhms, minConductanceUs, slopeLbfPerUs, interceptLbf } = cal;
  let mv = sample.voltage_mv;
  if (mv === undefined && voltageTable) {
    const index = voltageTable.findIndex(([adc]) => adc >= raw);
    if (index >= 0) {
      const [adc, volts] = voltageTable[index];
      const before = voltageTable[index - 1];
      if (adc === raw) mv = volts;
      else if (before) mv = before[1] + (volts - before[1]) * (raw - before[0]) / (adc - before[0]);
    }
  }
  if (mv === undefined || zeroMv === undefined || supplyMv === undefined || resistanceOhms === undefined ||
      minConductanceUs === undefined || slopeLbfPerUs === undefined || interceptLbf === undefined ||
      resistanceOhms <= 0 || supplyMv <= 0) return NaN;
  mv -= zeroMv;
  if (mv <= 0) return 0;
  if (mv >= supplyMv) return NaN;
  const conductance = 1e6 * mv / (resistanceOhms * (supplyMv - mv));
  return conductance < minConductanceUs ? 0 : Math.max(0, slopeLbfPerUs * conductance + interceptLbf) * 4.4482216153;
}

export function paired(left: Series, right: Series, ranges: Range[]) {
  let leftArea = 0;
  let rightArea = 0;
  let coveredUs = 0;
  let peakN = 0;
  let i = 0;
  let j = 0;
  for (const { startUs, endUs } of ranges) {
    while (i < left.length && j < right.length) {
      const a = left[i];
      const b = right[j];
      const endA = a.at(-1)!.t;
      const endB = b.at(-1)!.t;
      const start = Math.max(startUs, a[0].t, b[0].t);
      const end = Math.min(endUs, endA, endB);
      if (end > start) {
        let t = start;
        let x = at(a, t)!;
        let y = at(b, t)!;
        let ai = rightIndex(a, t);
        let bi = rightIndex(b, t);
        peakN = Math.max(peakN, x + y);
        while (t < end) {
          if (a[ai]?.t === t) ai++;
          if (b[bi]?.t === t) bi++;
          const next = Math.min(end, a[ai]?.t ?? end, b[bi]?.t ?? end);
          const nextX = at(a, next)!;
          const nextY = at(b, next)!;
          leftArea += (x + nextX) * (next - t) / 2;
          rightArea += (y + nextY) * (next - t) / 2;
          peakN = Math.max(peakN, nextX + nextY);
          t = next;
          x = nextX;
          y = nextY;
        }
        coveredUs += end - start;
      }
      if (endUs <= Math.min(endA, endB)) break;
      if (endA <= endB) i++;
      if (endB <= endA) j++;
    }
  }
  return { coveredUs, leftN: leftArea / coveredUs, rightN: rightArea / coveredUs, peakN };
}
