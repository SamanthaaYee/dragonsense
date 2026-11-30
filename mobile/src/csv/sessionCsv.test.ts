import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatSessionCsv, forceAt, parseFootForceCsv, parseSessionCsv, SESSION_HEADER } from './sessionCsv.ts';
import { parseTelemetry } from '../telemetry/parseTelemetry.ts';

describe('DragonSense session CSV', () => {
  it('round trips telemetry, changing pad loads, a drive and simultaneous peak readings', () => {
    const drive = '08'.repeat(32);
    const wire = ['stats,0,0,0,0,0,0,0,0', 'stats,1,530,200,500,30,55,40,0,0,2,3,4',
      'stats,1,560,195,520,31,57,41,2,0,4,6,8', 'drive,' + drive, 'foot_peak,12,0'];
    const startedAt = 10_000;
    const records = wire.map((line, index) => {
      const parsed = parseTelemetry(line);
      if (!parsed.ok) throw new Error(parsed.error);
      return { message: parsed.message, line, receivedAtMs: startedAt + index * 5 };
    });
    const csv = formatSessionCsv(records, startedAt);
    const rows = csv.trimEnd().split('\n').map((row) => row.split(','));
    assert.equal(rows[0].join(','), SESSION_HEADER);
    assert.deepEqual(rows.map((row) => row.length), Array(6).fill(17));
    assert.deepEqual(rows[1].slice(0, 3), ['0', 'stats', '0']);
    assert.deepEqual(rows[1].slice(10, 14), ['', '', '', '']);
    assert.deepEqual(rows[2].slice(10, 14), ['0', '2', '3', '4']);
    assert.equal(rows[3][0], '10000');
    assert.equal(rows[4][16], drive);
    const review = parseSessionCsv(csv);
    assert.equal(review.metrics?.distance, 520);
    assert.deepEqual(review.loads, { leftBottom: 0, leftTop: 4, rightTop: 6, rightBottom: 8 });
    assert.deepEqual(review.peak, { left: 12, right: 0 });
    assert.equal(review.driveCount, 1);
    const reset = parseTelemetry('foot_peak');
    if (!reset.ok) throw new Error(reset.error);
    const withReset = formatSessionCsv([...records, { receivedAtMs: 10_050, line: 'foot_peak', message: reset.message }], startedAt);
    assert.deepEqual(withReset.trimEnd().split('\n').at(-1)?.split(',').slice(14), ['', '', '']);
    assert.equal(parseSessionCsv(withReset).peak, null);
  });

  it('selects one simultaneous four-pad observation on the PERG clock', () => {
    const csv = 'time_us,L_bot_lb,L_top_lb,R_top_lb,R_bot_lb,balance_lb\n' +
      '4000,4,3,2,1,0\n1000,1,2,3,4,0\n3000,1,,3,1,0\n';
    const samples = parseFootForceCsv(csv);
    assert.equal(forceAt(samples, 500), undefined);
    assert.deepEqual(forceAt(samples, 3000)?.loads, { leftBottom: 1, leftTop: 2, rightTop: 3, rightBottom: 4 });
    assert.equal(forceAt(samples, 4000)?.timeUs, 4000);
  });
});
