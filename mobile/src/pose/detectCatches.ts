/**
 * Catch frames are prominent local peaks in torso lean.
 * Windows match detect_stroke.py, including Python's round-half-to-even.
 */
export function detectCatches(torsoLean: readonly (number | null)[], fps: number): number[] {
  if (fps <= 0) throw new Error('Catch detection needs a positive frame rate.');
  const smoothed = smoothSignal(torsoLean, Math.max(1, roundHalfToEven(fps * 0.08)));
  const prominenceWindow = Math.max(2, roundHalfToEven(fps * 0.35));
  const minimumSpacing = Math.max(1, roundHalfToEven(fps * 0.6));
  const candidates: { index: number; angle: number }[] = [];

  for (let index = 1; index < smoothed.length - 1; index += 1) {
    const angle = smoothed[index];
    const previous = smoothed[index - 1];
    const following = smoothed[index + 1];
    if (
      angle === null ||
      previous === null ||
      following === null ||
      angle < previous ||
      angle < following
    ) {
      continue;
    }
    const left = finiteValues(smoothed.slice(Math.max(0, index - prominenceWindow), index));
    const right = finiteValues(smoothed.slice(index + 1, index + prominenceWindow + 1));
    if (left.length === 0 || right.length === 0) continue;
    const prominence = angle - Math.max(Math.min(...left), Math.min(...right));
    if (prominence >= 6) candidates.push({ index, angle });
  }

  const selected: number[] = [];
  const strongestFirst = [...candidates].sort((left, right) => right.angle - left.angle);
  for (const candidate of strongestFirst) {
    if (selected.every((kept) => Math.abs(candidate.index - kept) >= minimumSpacing)) {
      selected.push(candidate.index);
    }
  }
  return selected.sort((left, right) => left - right);
}

export function smoothSignal(values: readonly (number | null)[], radius: number): (number | null)[] {
  return values.map((value, index) => {
    if (value === null || !Number.isFinite(value)) return null;
    const start = Math.max(0, index - radius);
    const end = Math.min(values.length, index + radius + 1);
    const neighbors = finiteValues(values.slice(start, end));
    return neighbors.length === 0 ? null : median(neighbors);
  });
}

/** Python 3 round: halves go to the nearest even integer. */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

function finiteValues(values: readonly (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null && Number.isFinite(value));
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
