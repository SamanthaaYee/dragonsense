import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectCatches, roundHalfToEven, smoothSignal } from './detectCatches.ts';

function plateau(length: number, spans: { start: number; end: number; value: number }[]): (number | null)[] {
  const values = Array.from({ length }, () => 0);
  for (const span of spans) {
    for (let index = span.start; index <= span.end; index += 1) values[index] = span.value;
  }
  return values;
}

describe('detectCatches', () => {
  it('rounds halves to even, matching Python', () => {
    assert.equal(roundHalfToEven(10.5), 10);
    assert.equal(roundHalfToEven(11.5), 12);
    assert.equal(roundHalfToEven(2.4), 2);
  });

  it('keeps a sustained lean peak and drops a spike that the median removes', () => {
    const values = plateau(40, [{ start: 15, end: 20, value: 20 }]);
    values[8] = 30;
    const catches = detectCatches(values, 30);
    assert.deepEqual(catches, [15]);
    const smoothed = smoothSignal(values, 2);
    assert.equal(smoothed[8], 0);
  });

  it('keeps the stronger peak when two catches are closer than 0.6 seconds', () => {
    const values = plateau(80, [
      { start: 20, end: 25, value: 12 },
      { start: 30, end: 35, value: 20 },
    ]);
    assert.deepEqual(detectCatches(values, 30), [30]);
  });

  it('ignores a lean that rises less than 6 degrees', () => {
    const values = plateau(40, [{ start: 15, end: 20, value: 4 }]);
    assert.deepEqual(detectCatches(values, 30), []);
  });

  it('finds two catches when the peaks are far enough apart', () => {
    const values = plateau(90, [
      { start: 20, end: 24, value: 20 },
      { start: 55, end: 59, value: 30 },
    ]);
    assert.deepEqual(detectCatches(values, 30), [20, 55]);
  });
});
