// Port of the workout validation and W1 encoding in perg_logger/web/workout.js.
export const MAX_PIECES = 20;

export type Piece = { kind: 'T' | 'D'; target: string; rest: string };
export type Plan = { id: string; name: string; pieces: Piece[] };

export function newPiece(): Piece {
  return { kind: 'T', target: '4:00', rest: '1:00' };
}

export function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function duration(text: string) {
  const trimmed = text.trim();
  if (/^\d{1,4}$/.test(trimmed)) return Number(trimmed);
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(trimmed);
  return clock ? Number(clock[1]) * 60 + Number(clock[2]) : NaN;
}

export function validatePlan(pieces: Piece[]) {
  const values = pieces.map(({ kind, target, rest }) => ({
    kind,
    target: kind === 'T' ? duration(target) : /^\d{1,5}$/.test(target.trim()) ? Number(target) : NaN,
    rest: rest.trim() ? duration(rest) : 0,
  }));
  const errors = values.map(({ kind, target, rest }) => ({
    target: kind === 'T'
      ? target >= 10 && target <= 3600 ? '' : 'Enter 0:10–60:00 (10–3600 seconds).'
      : target >= 50 && target <= 10000 ? '' : 'Enter a whole distance from 50 to 10,000 m.',
    rest: rest >= 0 && rest <= 1800 ? '' : 'Enter 0:00–30:00 (0–1800 seconds).',
  }));
  const valid = pieces.length > 0 && pieces.length <= MAX_PIECES &&
    errors.every(({ target, rest }) => !target && !rest);
  const summary = valid ? values.reduce((total, piece, index) => ({
    time: total.time + (piece.kind === 'T' ? piece.target : 0),
    distance: total.distance + (piece.kind === 'D' ? piece.target : 0),
    rest: total.rest + (index < values.length - 1 ? piece.rest : 0),
  }), { time: 0, distance: 0, rest: 0 }) : null;
  return {
    errors,
    summary,
    line: valid ? 'W1' + values.map(({ kind, target, rest }) => `;${kind}${target},${rest}`).join('') : null,
  };
}

export function checksum(line: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < line.length; index += 1) {
    hash = Math.imul(hash ^ line.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export async function sendWorkout(
  line: string,
  write: (ascii: string) => Promise<unknown>,
  read: () => Promise<string>,
) {
  const framed = line + '\n';
  for (let offset = 0; offset < framed.length; offset += 20) {
    await write(framed.slice(offset, offset + 20));
  }
  const status = await read();
  if (status === 'ERR,busy') {
    throw new Error('The Perg is in a session. Tap STOP on the monitor and try again.');
  }
  const rejection = /^ERR,([a-z]+)$/.exec(status);
  if (rejection) throw new Error(`The Perg rejected the workout (${rejection[1]}). Check the monitor firmware and try again.`);
  const accepted = /^OK,(\d{1,2}),([0-9a-f]{8})$/.exec(status);
  const count = line.split(';').length - 1;
  if (!accepted || Number(accepted[1]) !== count || accepted[2] !== checksum(line)) {
    throw new Error('The monitor did not confirm this workout. Check the connection and try again.');
  }
}
