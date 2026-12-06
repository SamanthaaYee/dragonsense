export type Side = 'left' | 'right';
export type Range = { startUs: number; endUs: number };
export type Point = { t: number; value: number };
export type Series = Point[][];

export type Calibration = {
  version: string;
  noiseN: number;
  adcRange: [number, number];
  // Voltage knots measured using the board's ADC calibration, in increasing ADC order.
  voltageTable?: [number, number][];
  zeroMv?: number;
  supplyMv?: number;
  resistanceOhms?: number;
  minConductanceUs?: number;
  slopeLbfPerUs?: number;
  interceptLbf?: number;
};

export type FootSample = {
  timestamp_us: number;
  adc_raw: number;
  force_N?: number;
  voltage_mv?: number;
  status: 'valid' | 'clipped' | 'missing' | 'invalid';
};

export type Context = {
  paddlingSide?: Side;
  athleteId?: string;
  equipmentId?: string;
  footPlacementId?: string;
  drag?: number;
  strokeRateSpm?: number;
  effortId?: string;
};

export type Feature = 'catchN' | 'leftCatchN' | 'rightCatchN' | 'timingMs' | 'leftPct';
export type Reference = {
  id: string;
  version: string;
  coachApproved: boolean;
  strokeCount: number;
  context: Context;
  calibrationVersions: Record<Side, string>;
  rateToleranceSpm: number;
  required: Partial<Record<Feature, [number, number]>>;
  averageCatchN?: number;
  engagement?: { side: Side; direction: 'increase' | 'decrease'; medianOffsetMs: number; required: boolean };
  validatedRules?: {
    insufficientTransfer?: { feature: Exclude<Feature, 'timingMs'>; direction: 'below' | 'above' };
    laterByMs?: number;
    variabilityCv?: number;
    endDropPct?: number;
    footPosition?: boolean;
    withinReferencePct?: number;
  };
  profile?: { leftN: number; rightN: number }[];
};

export type Prior = {
  context: Context;
  referenceId: string;
  referenceVersion: string;
  calibrationVersions: Record<Side, string>;
  matching: number;
  evaluable: number;
  total: number;
  sessionId: string;
};

export type Recording = {
  sessionId: string;
  recordedAt?: string;
  active: Range[];
  context: Context;
  hallPulsesUs: number[];
  /** Breaks prevent analysis from joining pulse intervals across missing ADC data. */
  hallBreaksUs?: number[];
  hallAdc?: { timestamp_us: number; adc_raw: number }[];
  hallThreshold?: { rise: number; rearm: number };
  feet?: Record<Side, { calibration: Calibration; samples: FootSample[] }>;
  reference?: Reference;
  prior?: Prior;
  settings?: Partial<Settings>;
};

export type Settings = typeof defaults;
export const defaults = {
  gridUs: 10_000,
  footSmoothUs: 50_000,
  rpmSmoothUs: 80_000,
  adcGapUs: 5_000,
  footGapUs: 40_000,
  minPulseUs: 4_000,
  maxPulseUs: 150_000,
  missingPulseRatio: 1.75,
  transitionUs: 50_000,
  rpmSlope: 5,
  riseNadirRpm: 15,
  riseWindowUs: 450_000,
  minStrokeUs: 750_000,
  maxStrokeUs: 4_000_000,
  catchFraction: 0.2,
  preCatchUs: 200_000,
  balanceTolerancePct: 5,
  minCoverage: 0.8,
  endFraction: 0.2,
  minTrendStrokes: 2,
  minReferenceStrokes: 20,
  minEvaluableStrokes: 5,
  engageSlopeNPerS: 40,
  engagePersistenceUs: 40_000,
  engageChangeN: 5,
};
