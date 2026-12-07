import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { FormGrade } from './gradeForm.ts';
import { detectExit, detectSetup, phaseScores, strokeIntervals } from './strokePhases.ts';

function grade(frameIndex: number, status: FormGrade['status']): FormGrade {
  return {
    frameIndex,
    strokeProgressPercent: 0,
    measurement: 'left_elbow_degrees',
    observedValue: status === 'REVIEW' ? null : 1,
    status,
    deviationFromReferenceMean: null,
  };
}

describe('stroke phases', () => {
  const handX = Array.from({ length: 40 }, (_, index) => (index <= 20 ? 200 - index * 5 : 100 + (index - 20) * 5));
  const handY = Array.from({ length: 40 }, (_, index) => (index <= 20 ? 100 + index : 120 - (index - 20) * 5));

  it('finds the exit where the hands turn forward and up', () => {
    assert.equal(detectExit(handX, handY, 10, 40, 30), 19);
  });

  it('finds the setup at the farthest forward reach before the next catch', () => {
    assert.equal(detectSetup(handX, 20, 40, 30), 33);
    assert.deepEqual(strokeIntervals([10, 40], handX, handY, 30), [
      { catch: 10, exit: 19, setup: 33, nextCatch: 40 },
    ]);
  });

  it('scores each phase from the share of measurements inside the reference band', () => {
    const interval = { catch: 10, exit: 12, setup: 14, nextCatch: 16 };
    const scores = phaseScores(
      [
        grade(10, 'WITHIN_RANGE'),
        grade(10, 'REVIEW'),
        grade(11, 'WITHIN_RANGE'),
        grade(11, 'OUTSIDE_LOW'),
        grade(12, 'OUTSIDE_HIGH'),
        grade(13, 'WITHIN_RANGE'),
        grade(14, 'WITHIN_RANGE'),
        grade(15, 'WITHIN_RANGE'),
        grade(15, 'OUTSIDE_HIGH'),
      ],
      [interval],
    );
    const byPhase = Object.fromEntries(scores.map((score) => [score.phase, score]));
    assert.equal(byPhase.Catch?.score, 100);
    assert.equal(byPhase.Pull?.score, 50);
    assert.equal(byPhase.Exit?.score, 0);
    assert.equal(byPhase.Recovery?.score, 100);
    assert.equal(byPhase.Setup?.score, 67);
    assert.equal(byPhase.Setup?.gradedCount, 3);
    assert.equal(byPhase.Setup?.strokeCount, 1);
  });

  it('leaves a phase unscored when every measurement was hidden', () => {
    const scores = phaseScores(
      [grade(4, 'REVIEW')],
      [{ catch: 4, exit: 6, setup: 8, nextCatch: 10 }],
    );
    assert.equal(scores.find((score) => score.phase === 'Catch')?.score, null);
  });
});
