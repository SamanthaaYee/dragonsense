import { detectCatches } from './detectCatches.ts';
import {
  FORM_FEATURES,
  measureFrame,
  type FormFeature,
  type FrameMeasurements,
} from './measureFrame.ts';
import type { PoseFrame } from './workoutMetadata.ts';

export type GradeStatus = 'WITHIN_RANGE' | 'OUTSIDE_LOW' | 'OUTSIDE_HIGH' | 'REVIEW';

export type ReferenceRange = {
  measurement: string;
  progressPercent: number;
  percentile10: number | null;
  percentile90: number | null;
  mean: number | null;
};

export type MeasuredFrame = {
  frameIndex: number;
  measurements: FrameMeasurements;
};

export type FormGrade = {
  frameIndex: number;
  strokeProgressPercent: number;
  measurement: FormFeature;
  observedValue: number | null;
  status: GradeStatus;
  deviationFromReferenceMean: number | null;
};

const RANGE_COLUMNS = ['measurement', 'mean', 'percentile_10', 'percentile_90', 'progress_percent'] as const;

/**
 * Grade every measurement between catches against the shipped reference table.
 * Progress is how far the frame sits between one catch and the next, from 0 to 100.
 */
export function gradeMeasurements(
  frames: readonly MeasuredFrame[],
  catches: readonly number[],
  reference: readonly ReferenceRange[],
): FormGrade[] {
  if (catches.length < 2) return [];
  const grades: FormGrade[] = [];
  for (let stroke = 0; stroke < catches.length - 1; stroke += 1) {
    const start = catches[stroke];
    const end = catches[stroke + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    for (let index = start; index < end; index += 1) {
      const frame = frames[index];
      if (!frame) continue;
      const progress = ((index - start) / (end - start)) * 100;
      for (const measurement of FORM_FEATURES) {
        grades.push(gradeOne(reference, measurement, progress, frame.measurements[measurement], frame.frameIndex));
      }
    }
  }
  return grades;
}

export function analyzeForm(
  frames: readonly PoseFrame[],
  size: { width: number; height: number },
  fps: number,
  reference: readonly ReferenceRange[],
): FormGrade[] {
  const measured = frames.map((frame) => ({
    frameIndex: frame.frameIndex,
    measurements: measureFrame(frame.landmarks, size.width, size.height),
  }));
  const catches = detectCatches(
    measured.map((frame) => frame.measurements.torso_lean_degrees_forward_positive),
    fps,
  );
  return gradeMeasurements(measured, catches, reference);
}

export function parseReferenceRanges(csv: string): ReferenceRange[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = splitCsv(lines[0] ?? '');
  const column = (name: (typeof RANGE_COLUMNS)[number]) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`Reference ranges are missing ${name}.`);
    return index;
  };
  const measurement = column('measurement');
  const mean = column('mean');
  const low = column('percentile_10');
  const high = column('percentile_90');
  const progress = column('progress_percent');
  return lines.slice(1).map((line, lineNumber) => {
    const cells = splitCsv(line);
    const progressPercent = Number(cells[progress]);
    if (!Number.isFinite(progressPercent)) {
      throw new Error(`Reference ranges line ${lineNumber + 2} has no progress percent.`);
    }
    return {
      measurement: cells[measurement] ?? '',
      mean: optionalNumber(cells[mean]),
      percentile10: optionalNumber(cells[low]),
      percentile90: optionalNumber(cells[high]),
      progressPercent,
    };
  });
}

function gradeOne(
  reference: readonly ReferenceRange[],
  measurement: FormFeature,
  progress: number,
  observed: number | null,
  frameIndex: number,
): FormGrade {
  const blank = {
    frameIndex,
    strokeProgressPercent: progress,
    measurement,
    observedValue: observed,
    status: 'REVIEW' as const,
    deviationFromReferenceMean: null,
  };
  if (observed === null || !Number.isFinite(observed)) return blank;
  const nearest = nearestRange(reference, measurement, progress);
  if (
    !nearest ||
    nearest.percentile10 === null ||
    nearest.percentile90 === null ||
    nearest.mean === null
  ) {
    return blank;
  }
  const status: GradeStatus =
    observed < nearest.percentile10
      ? 'OUTSIDE_LOW'
      : observed > nearest.percentile90
        ? 'OUTSIDE_HIGH'
        : 'WITHIN_RANGE';
  return {
    ...blank,
    status,
    deviationFromReferenceMean: observed - nearest.mean,
  };
}

function nearestRange(
  reference: readonly ReferenceRange[],
  measurement: string,
  progress: number,
): ReferenceRange | undefined {
  let nearest: ReferenceRange | undefined;
  for (const row of reference) {
    if (row.measurement !== measurement) continue;
    if (!nearest || Math.abs(row.progressPercent - progress) < Math.abs(nearest.progressPercent - progress)) {
      nearest = row;
    }
  }
  return nearest;
}

function optionalNumber(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function splitCsv(line: string): string[] {
  return line.split(',');
}
