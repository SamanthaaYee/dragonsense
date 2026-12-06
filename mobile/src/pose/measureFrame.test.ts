import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { measureFrame } from './measureFrame.ts';
import type { PoseLandmark } from './workoutMetadata.ts';

const WIDTH = 100;
const HEIGHT = 100;

function landmarks(points: Record<number, { x: number; y: number; visibility?: number }>): PoseLandmark[] {
  return Array.from({ length: 33 }, (_, index) => {
    const point = points[index];
    return {
      x: point?.x ?? 0,
      y: point?.y ?? 0,
      z: 0,
      visibility: point?.visibility ?? (point ? 1 : 0),
      presence: 1,
    };
  });
}

describe('measureFrame', () => {
  it('returns a blank row when the frame has no pose', () => {
    const measurements = measureFrame(null, WIDTH, HEIGHT);
    assert.equal(measurements.left_elbow_degrees, null);
    assert.equal(measurements.torso_lean_degrees_forward_positive, null);
  });

  it('measures a right angle at the elbow and a straight arm as 180 degrees', () => {
    const bent = measureFrame(landmarks({
      11: { x: 0, y: 0 },
      13: { x: 0, y: 0.1 },
      15: { x: 0.1, y: 0.1 },
    }), WIDTH, HEIGHT);
    assert.ok(Math.abs((bent.left_elbow_degrees ?? 0) - 90) < 0.001);

    const straight = measureFrame(landmarks({
      11: { x: 0, y: 0 },
      13: { x: 0.05, y: 0 },
      15: { x: 0.1, y: 0 },
    }), WIDTH, HEIGHT);
    assert.ok(Math.abs((straight.left_elbow_degrees ?? 0) - 180) < 0.001);
  });

  it('drops a joint below the visibility cutoff', () => {
    const hidden = measureFrame(landmarks({
      11: { x: 0, y: 0 },
      13: { x: 0, y: 0.1, visibility: 0.49 },
      15: { x: 0.1, y: 0.1 },
    }), WIDTH, HEIGHT);
    assert.equal(hidden.left_elbow_degrees, null);
  });

  it('reads upright as zero torso lean and image-right lean as forward', () => {
    const upright = measureFrame(landmarks({
      12: { x: 0.5, y: 0.4 },
      24: { x: 0.5, y: 0.8 },
    }), WIDTH, HEIGHT);
    assert.ok(Math.abs(upright.torso_lean_degrees_forward_positive ?? 1) < 0.001);

    const forward = measureFrame(landmarks({
      12: { x: 0.6, y: 0.4 },
      24: { x: 0.5, y: 0.8 },
    }), WIDTH, HEIGHT);
    assert.ok((forward.torso_lean_degrees_forward_positive ?? 0) > 0);
  });

  it('measures head pitch only when the nose is in front of the right ear', () => {
    const down = measureFrame(landmarks({
      0: { x: 0.5, y: 0.5 },
      8: { x: 0.4, y: 0.4 },
    }), WIDTH, HEIGHT);
    assert.ok(Math.abs((down.head_down_angle_degrees ?? 0) - 45) < 0.001);

    const behind = measureFrame(landmarks({
      0: { x: 0.3, y: 0.5 },
      8: { x: 0.4, y: 0.4 },
    }), WIDTH, HEIGHT);
    assert.equal(behind.head_down_angle_degrees, null);
  });

  it('scales hand distance by the torso length', () => {
    const measurements = measureFrame(landmarks({
      12: { x: 0.5, y: 0.2 },
      15: { x: 0.5, y: 0.2 },
      16: { x: 0.5, y: 0.2 },
      23: { x: 0.4, y: 0.6 },
      24: { x: 0.6, y: 0.6 },
    }), WIDTH, HEIGHT);
    assert.ok(Math.abs((measurements.hands_to_hip_distance_torso_ratio ?? 0) - 1) < 0.02);
  });
});
