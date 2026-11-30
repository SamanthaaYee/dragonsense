import { relaySummary, type RelaySummary } from '../sessions/relaySummary.ts';
import { parseTelemetryCsv } from './parseTelemetryCsv.ts';
import { parseTelemetry } from '../telemetry/parseTelemetry.ts';
import type { ReceivedTelemetry } from '../telemetry/relayStream.ts';
import type { FootLoads, FootPeakTelemetry, StatsTelemetry } from '../telemetry/types.ts';

const METRIC_COLUMNS = ['rpm', 'pace_s', 'distance_m', 'elapsed_s', 'watts', 'stroke_rate_spm'] as const;
const PAD_COLUMNS = ['L_bot_lb', 'L_top_lb', 'R_top_lb', 'R_bot_lb'] as const;
const SESSION_COLUMNS = [
  'time_us', 'record_type', 'running', ...METRIC_COLUMNS, 'balance_pct', ...PAD_COLUMNS,
  'peak_left_lb', 'peak_right_lb', 'drive_hex',
] as const;
export const SESSION_HEADER = SESSION_COLUMNS.join(',');

export type Metrics = Pick<StatsTelemetry, 'rpm' | 'pace' | 'distance' | 'elapsed' | 'watts' | 'spm'>;
export type ForceSample = { timeUs: number; loads: FootLoads };
export type Review = {
  format: 'perg' | 'dragonsense';
  timeUs?: number;
  metrics?: Metrics;
  loads?: FootLoads;
  peak?: FootPeakTelemetry['loads'];
  driveCount?: number;
  summary?: RelaySummary;
};

export function formatSessionCsv(records: ReceivedTelemetry[], startedAtMs: number) {
  const rows = records.map(({ message, receivedAtMs }) => {
    const fields = Array<string | number>(SESSION_COLUMNS.length).fill('');
    fields[0] = Math.max(0, Math.round((receivedAtMs - startedAtMs) * 1000));
    fields[1] = message.type;
    if (message.type === 'stats') {
      fields.splice(2, 8, Number(message.running), message.rpm, message.pace, message.distance,
        message.elapsed, message.watts, message.spm, message.balance);
      if (message.footLoads) {
        const { leftBottom, leftTop, rightTop, rightBottom } = message.footLoads;
        fields.splice(10, 4, leftBottom, leftTop, rightTop, rightBottom);
      }
    } else if (message.type === 'foot_peak' && message.loads) {
      fields.splice(14, 2, message.loads.left, message.loads.right);
    } else if (message.type === 'drive') {
      fields[16] = message.points.map((point) => point.toString(16).padStart(2, '0')).join('');
    }
    return fields.join(',');
  });
  return [SESSION_HEADER, ...rows, ''].join('\n');
}

function linesOf(csv: string) {
  return csv.trim().split(/\r\n|\r|\n/);
}

function table(lines: string[], columns: readonly string[], expected: string) {
  const header = lines[0].split(',').map((column) => column.trim());
  const missing = columns.filter((column) => !header.includes(column));
  if (missing.length) throw new Error(`Choose ${expected}. Missing columns: ${missing.join(', ')}.`);
  const indexes = new Map(header.map((column, index) => [column, index]));
  return (row: string[]) => (column: string) => row[indexes.get(column) ?? -1]?.trim() ?? '';
}

function natural(raw: string) {
  const value = Number(raw);
  return raw !== '' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function parseSessionCsv(csv: string, workout?: string): Review {
  const lines = linesOf(csv);
  if (!lines[0].split(',').some((column) => column.trim() === 'record_type')) {
    const parsed = parseTelemetryCsv(csv);
    if (!parsed.ok) throw new Error(`Choose a PERG telemetry or DragonSense session CSV. The file has ${parsed.error}.`);
    const { time_us, elapsed_s, distance_m, pace_s, stroke_rate_spm, rpm, watts } = parsed.row;
    return {
      format: 'perg', timeUs: time_us,
      metrics: { elapsed: elapsed_s, distance: distance_m, pace: pace_s, spm: stroke_rate_spm, rpm, watts },
    };
  }

  const read = table(lines, SESSION_COLUMNS, 'a DragonSense session CSV');
  const review: Review = { format: 'dragonsense', driveCount: 0 };
  const summary = relaySummary(workout);
  let validRows = 0;
  for (let index = 1; index < lines.length; index += 1) {
    const field = read(lines[index].split(','));
    const timeUs = natural(field('time_us'));
    if (timeUs === undefined) continue;
    const kind = field('record_type');
    let wire: string;
    if (kind === 'stats') {
      const pads = PAD_COLUMNS.map(field);
      const metrics = METRIC_COLUMNS.map(field);
      wire = ['stats', field('running'), ...metrics, field('balance_pct'),
        ...(pads.some(Boolean) ? pads : [])].join(',');
    } else if (kind === 'drive') {
      wire = 'drive,' + field('drive_hex');
    } else if (kind === 'foot_peak') {
      const left = field('peak_left_lb');
      const right = field('peak_right_lb');
      wire = left || right ? `foot_peak,${left},${right}` : 'foot_peak';
    } else continue;
    const parsed = parseTelemetry(wire);
    if (!parsed.ok) continue;
    validRows += 1;
    const message = parsed.message;
    if (message.type === 'stats') {
      summary.addStats(message);
      review.metrics = message;
      review.timeUs = timeUs;
      review.loads = message.footLoads;
    } else if (message.type === 'foot_peak') {
      summary.addPeak(message.loads);
      review.peak = message.loads;
    } else if (message.points.length) {
      review.driveCount = (review.driveCount ?? 0) + 1;
    }
  }
  review.summary = summary.finish();
  if (!validRows) throw new Error('This DragonSense CSV has no valid data rows. Choose a different recording.');
  return review;
}

export function parseFootForceCsv(csv: string): ForceSample[] {
  const lines = linesOf(csv);
  const read = table(lines, ['time_us', ...PAD_COLUMNS], 'the matching foot_force.csv');
  const samples: ForceSample[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const field = read(lines[index].split(','));
    const timeUs = natural(field('time_us'));
    const [leftBottom, leftTop, rightTop, rightBottom] = PAD_COLUMNS.map((column) => natural(field(column)));
    if (timeUs !== undefined && leftBottom !== undefined && leftTop !== undefined &&
        rightTop !== undefined && rightBottom !== undefined) {
      samples.push({ timeUs, loads: { leftBottom, leftTop, rightTop, rightBottom } });
    }
  }
  if (!samples.length) throw new Error('This foot force CSV has no valid readings. Check the file and try again.');
  return samples.sort((a, b) => a.timeUs - b.timeUs);
}

export function forceAt(samples: ForceSample[], timeUs: number) {
  let start = 0;
  let end = samples.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (samples[middle].timeUs <= timeUs) start = middle + 1;
    else end = middle;
  }
  return start > 0 ? samples[start - 1] : undefined;
}
