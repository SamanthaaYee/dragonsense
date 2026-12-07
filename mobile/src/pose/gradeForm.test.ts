import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { emptyMeasurements, FORM_FEATURES, type FrameMeasurements } from './measureFrame.ts';
import { analyzeForm, gradeMeasurements, parseReferenceRanges, type ReferenceRange } from './gradeForm.ts';
import type { PoseFrame } from './workoutMetadata.ts';

function measured(frameIndex: number, elbow: number | null) {
  const measurements: FrameMeasurements = { ...emptyMeasurements(), left_elbow_degrees: elbow };
  return { frameIndex, measurements };
}

const reference: ReferenceRange[] = [
  {
    measurement: 'left_elbow_degrees',
    progressPercent: 0,
    percentile10: 140,
    percentile90: 180,
    mean: 150,
  },
  {
    measurement: 'left_elbow_degrees',
    progressPercent: 100,
    percentile10: 90,
    percentile90: 120,
    mean: 100,
  },
];

describe('gradeMeasurements', () => {
  it('grades a measurement against the nearest point in the stroke', () => {
    const grades = gradeMeasurements(
      [measured(0, 160), measured(1, 80), measured(2, 190)],
      [0, 2],
      reference,
    );
    assert.equal(grades.length, FORM_FEATURES.length * 2);
    const elbows = grades.filter((grade) => grade.measurement === 'left_elbow_degrees');
    assert.equal(elbows[0]?.status, 'WITHIN_RANGE');
    assert.equal(elbows[0]?.deviationFromReferenceMean, 10);
    assert.equal(elbows[0]?.strokeProgressPercent, 0);
    assert.equal(elbows[1]?.status, 'OUTSIDE_LOW');
    assert.equal(elbows[1]?.strokeProgressPercent, 50);
    assert.equal(elbows[1]?.deviationFromReferenceMean, 80 - 150);
  });

  it('marks a missing measurement for review and skips a video with one catch', () => {
    const reviewed = gradeMeasurements([measured(0, null)], [0, 1], reference);
    const elbow = reviewed.find((grade) => grade.measurement === 'left_elbow_degrees');
    assert.equal(elbow?.status, 'REVIEW');
    assert.equal(elbow?.deviationFromReferenceMean, null);
    assert.deepEqual(gradeMeasurements([measured(0, 160)], [0], reference), []);
  });

  it('marks a value above the 90th percentile as high', () => {
    const grades = gradeMeasurements([measured(4, 190)], [0, 1], reference);
    const elbow = grades.find((grade) => grade.measurement === 'left_elbow_degrees');
    assert.equal(elbow?.status, 'OUTSIDE_HIGH');
    assert.equal(elbow?.frameIndex, 4);
  });

  it('reads the shipped reference table', () => {
    const csv = readFileSync(new URL('./referenceRanges.csv', import.meta.url), 'utf8');
    const ranges = parseReferenceRanges(csv);
    assert.equal(ranges.length, FORM_FEATURES.length * 20);
    for (const feature of FORM_FEATURES) {
      assert.ok(ranges.some((range) => range.measurement === feature));
    }
    const first = ranges[0];
    assert.equal(first?.measurement, 'hand_line_angle_degrees_down_to_image_right');
    assert.equal(first?.progressPercent, 2.5);
  });

  it('returns no grades when no pose was detected', () => {
    const frames: PoseFrame[] = [
      { frameIndex: 0, timestampMs: 0, landmarks: null },
      { frameIndex: 1, timestampMs: 33, landmarks: null },
    ];
    assert.deepEqual(analyzeForm(frames, { width: 100, height: 100 }, 30, reference), []);
  });
});
