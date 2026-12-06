import type { Context, FootSample, Recording, Side } from './types.ts';

export function demoRecording(seconds = 36): Recording {
  const endUs = seconds * 1e6;
  const context: Context = {
    paddlingSide: 'right', equipmentId: 'demo-perg', footPlacementId: 'demo-placement', drag: 60,
    strokeRateSpm: 30, effortId: 'demo-effort',
  };
  const hallPulsesUs: number[] = [];
  for (let t = 0; t <= endUs;) {
    hallPulsesUs.push(Math.round(t));
    const rpm = 550 - 95 * Math.cos(Math.PI * (t / 1e6 - 1));
    t += 7_500_000 / rpm;
  }
  function foot(side: Side) {
    const samples: FootSample[] = [];
    for (let t = 0; t <= endUs; t += 10_000) {
      const phase = ((t / 1e6 + 1.06) % 2 + 2) % 2;
      const lift = Math.max(0, 1 - Math.abs(phase - 0.25) / 0.23);
      const force_N = (side === 'left' ? 55 + 35 * lift : 70 + 65 * lift) * (1 - 0.12 * t / endUs);
      samples.push({ timestamp_us: t, adc_raw: 500 + Math.round(force_N), force_N, status: 'valid' });
    }
    return { samples, calibration: { version: 'demo-1', noiseN: 3, adcRange: [1, 4094] as [number, number] } };
  }
  return {
    sessionId: 'demo', active: [{ startUs: 0, endUs }], context, hallPulsesUs,
    feet: { left: foot('left'), right: foot('right') },
    reference: {
      id: 'demo-ref', version: '1', coachApproved: true, strokeCount: 30, context,
      calibrationVersions: { left: 'demo-1', right: 'demo-1' }, rateToleranceSpm: 4,
      required: { catchN: [166, 230], timingMs: [-220, -60] },
      averageCatchN: 181, engagement: { side: 'right', direction: 'increase', medianOffsetMs: -190, required: true },
      validatedRules: { laterByMs: 35, endDropPct: 8, withinReferencePct: 85 },
      profile: Array.from({ length: 51 }, (_, i) => {
        const lift = Math.max(0, 1 - Math.abs(i / 25 - 0.23) / 0.22);
        return { leftN: 56 + 36 * lift, rightN: 74 + 64 * lift };
      }),
    },
    prior: { sessionId: 'previous-demo', context, referenceId: 'demo-ref', referenceVersion: '1',
      calibrationVersions: { left: 'demo-1', right: 'demo-1' }, matching: 10, evaluable: 16, total: 16 },
  };
}
