import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checksum, sendWorkout, validatePlan } from './plan.ts';

describe('Freenove workout plans', () => {
  it('encodes mixed targets and excludes only the final rest from the summary', () => {
    const plan = validatePlan([
      { kind: 'T', target: '4:00', rest: '60' },
      { kind: 'D', target: '500', rest: '0:15' },
    ]);
    assert.equal(plan.line, 'W1;T240,60;D500,15');
    assert.deepEqual(plan.summary, { time: 240, distance: 500, rest: 60 });
    assert.equal(validatePlan([{ kind: 'T', target: '3600', rest: '1800' }]).line, 'W1;T3600,1800');
    assert.equal(validatePlan([{ kind: 'T', target: '1:60', rest: '0' }]).line, null);
    assert.equal(validatePlan([{ kind: 'D', target: '49', rest: '0' }]).line, null);
  });

  it('writes ordered 20-byte chunks and validates the final read', async () => {
    const line = 'W1;T240,60;D10000,1800;T60,0';
    const writes: string[] = [];
    await sendWorkout(line, async (chunk) => {
      writes.push(chunk);
    }, async () => {
      assert.deepEqual(writes, ['W1;T240,60;D10000,18', '00;T60,0\n']);
      return `OK,3,${checksum(line)}`;
    });
    assert.equal(checksum('W1;T240,60;D500,0'), '4c754ac8');
    await sendWorkout('W1', async (chunk) => { assert.equal(chunk, 'W1\n'); }, async () => `OK,0,${checksum('W1')}`);
  });

  it('rejects busy and stale or mismatched confirmations', async () => {
    const line = 'W1;D500,0';
    for (const [status, message] of [
      ['ERR,busy', /Tap STOP/],
      ['ERR,range', /range/],
      ['RECV', /did not confirm/],
      [`OK,2,${checksum(line)}`, /did not confirm/],
      [`OK,1,${checksum('W1;D600,0')}`, /did not confirm/],
    ] as const) {
      let error: unknown;
      try {
        await sendWorkout(line, async () => undefined, async () => status);
      } catch (failure) {
        error = failure;
      }
      assert.ok(error instanceof Error && message.test(error.message), status);
    }
  });
});
