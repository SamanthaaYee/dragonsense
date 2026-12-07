import { roundHalfToEven, smoothSignal } from './detectCatches.ts';
import type { FormGrade } from './gradeForm.ts';
import { handMidpoint, type ImagePoint } from './measureFrame.ts';
import type { PoseFrame } from './workoutMetadata.ts';

export const STROKE_PHASES = ['Setup', 'Catch', 'Pull', 'Exit', 'Recovery'] as const;

export type StrokePhase = (typeof STROKE_PHASES)[number];

export type StrokeInterval = {
  catch: number;
  exit: number;
  setup: number;
  nextCatch: number;
};

export type PhaseScore = {
  phase: StrokePhase;
  /** Share of graded measurements inside the reference band, from 0 to 100. */
  score: number | null;
  gradedCount: number;
  withinCount: number;
  strokeCount: number;
};

/**
 * Exit and setup between each pair of catches, from the smoothed hand path.
 * Pull, recovery, and setup are the stretches between those moments.
 * Catch and exit stay the single frames where the moments happen.
 */
export function strokeIntervals(
  catches: readonly number[],
  handX: readonly (number | null)[],
  handY: readonly (number | null)[],
  fps: number,
): StrokeInterval[] {
  if (fps <= 0) throw new Error('Stroke phases need a positive frame rate.');
  const intervals: StrokeInterval[] = [];
  for (let index = 0; index < catches.length - 1; index += 1) {
    const catchIndex = catches[index];
    const nextCatch = catches[index + 1];
    if (catchIndex === undefined || nextCatch === undefined || nextCatch <= catchIndex) continue;
    const exit = detectExit(handX, handY, catchIndex, nextCatch, fps);
    if (exit === null) continue;
    const setup = detectSetup(handX, exit, nextCatch, fps);
    if (setup === null) continue;
    if (catchIndex < exit && exit < setup && setup < nextCatch) {
      intervals.push({ catch: catchIndex, exit, setup, nextCatch });
    }
  }
  return intervals;
}

export function handTrajectory(
  frames: readonly PoseFrame[],
  size: { width: number; height: number },
  fps: number,
): { x: (number | null)[]; y: (number | null)[] } {
  const radius = Math.max(1, roundHalfToEven(fps * 0.08));
  const points = frames.map((frame) => handMidpoint(frame.landmarks, size.width, size.height));
  return {
    x: smoothSignal(points.map((point) => point?.x ?? null), radius),
    y: smoothSignal(points.map((point) => point?.y ?? null), radius),
  };
}

export function phaseScores(grades: readonly FormGrade[], intervals: readonly StrokeInterval[]): PhaseScore[] {
  return STROKE_PHASES.map((phase) => scorePhase(phase, grades, intervals));
}

export function detectExit(
  handX: readonly (number | null)[],
  handY: readonly (number | null)[],
  catchIndex: number,
  nextCatch: number,
  fps: number,
): number | null {
  const window = Math.max(2, roundHalfToEven(fps * 0.1));
  const backwardEnd = indexOfExtreme(handX, catchIndex, nextCatch, 'min');
  if (backwardEnd === null) return null;
  const searchStart = Math.max(catchIndex, backwardEnd - window);
  const searchEnd = Math.min(nextCatch - window, backwardEnd + window);
  for (let index = searchStart; index <= searchEnd; index += 1) {
    if (index + window >= nextCatch) break;
    const forward = sustainedDirection(handX, index, 1, window, 3);
    const upward = sustainedDirection(handY, index, -1, window, 3);
    if (forward === index && upward === index) return index;
  }
  return backwardEnd;
}

export function detectSetup(
  handX: readonly (number | null)[],
  exitIndex: number,
  nextCatch: number,
  fps: number,
): number | null {
  const start = exitIndex + Math.max(2, roundHalfToEven(fps * 0.08));
  const end = nextCatch - Math.max(1, roundHalfToEven(fps * 0.2));
  if (start >= end) return null;
  return indexOfExtreme(handX, start, end, 'max');
}

function scorePhase(
  phase: StrokePhase,
  grades: readonly FormGrade[],
  intervals: readonly StrokeInterval[],
): PhaseScore {
  const frames = new Set<number>();
  let strokeCount = 0;
  for (const interval of intervals) {
    const indexes = phaseFrames(interval, phase);
    if (indexes.length === 0) continue;
    strokeCount += 1;
    for (const index of indexes) frames.add(index);
  }
  let gradedCount = 0;
  let withinCount = 0;
  for (const grade of grades) {
    if (!frames.has(grade.frameIndex) || grade.status === 'REVIEW') continue;
    gradedCount += 1;
    if (grade.status === 'WITHIN_RANGE') withinCount += 1;
  }
  return {
    phase,
    score: gradedCount === 0 ? null : Math.round((withinCount / gradedCount) * 100),
    gradedCount,
    withinCount,
    strokeCount,
  };
}

function phaseFrames(interval: StrokeInterval, phase: StrokePhase): number[] {
  switch (phase) {
    case 'Catch':
      return [interval.catch];
    case 'Pull':
      return indexesBetween(interval.catch + 1, interval.exit);
    case 'Exit':
      return [interval.exit];
    case 'Recovery':
      return indexesBetween(interval.exit + 1, interval.setup);
    case 'Setup':
      return indexesBetween(interval.setup, interval.nextCatch);
  }
}

function indexesBetween(start: number, end: number): number[] {
  const indexes: number[] = [];
  for (let index = start; index < end; index += 1) indexes.push(index);
  return indexes;
}

function sustainedDirection(
  values: readonly (number | null)[],
  start: number,
  direction: 1 | -1,
  window: number,
  minChange: number,
): number | null {
  for (let index = start; index < values.length - window; index += 1) {
    const first = values[index];
    const last = values[index + window];
    if (first === null || last === null) continue;
    if (direction * (last - first) < minChange) continue;
    const segment = values.slice(index, index + window + 1);
    if (segment.some((value) => value === null)) continue;
    const steps = segment.slice(1).map((value, step) => (value ?? 0) - (segment[step] ?? 0));
    const consistent = steps.filter((step) => direction * step >= -0.5).length / steps.length;
    if (consistent >= 0.65) return index;
  }
  return null;
}

function indexOfExtreme(
  values: readonly (number | null)[],
  start: number,
  end: number,
  extreme: 'min' | 'max',
): number | null {
  let bestIndex: number | null = null;
  let bestValue = extreme === 'min' ? Infinity : -Infinity;
  for (let index = start; index < end; index += 1) {
    const value = values[index];
    if (value === null) continue;
    const better = extreme === 'min' ? value < bestValue : value > bestValue;
    if (better) {
      bestIndex = index;
      bestValue = value;
    }
  }
  return bestIndex;
}
