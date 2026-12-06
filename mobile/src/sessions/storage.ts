import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';

import { previousWorkout } from '../analysis/analyze';
import { parseLegacyHall, parseRecording } from '../analysis/recording';
import type { Recording } from '../analysis/types';
import { parseFootForceCsv, parseSessionCsv, type ForceSample, type Review } from '../csv/sessionCsv';
import { documentsFolder, readWeb, shareRecordingFile, writeFile, writeWeb } from './localFiles';
import type { CaptureEnd } from './workoutCapture';
import { readWebRecording, writeWebRecording } from './webRecordings';

export type SavedSession = {
  id: string;
  name: string;
  savedAt: string;
  source: 'import' | 'live';
  format?: 'sensor';
  recordedAt?: string;
  workout?: { name: string; line: string; end: CaptureEnd };
};

const LIST_KEY = 'sessions';
const FORCE_FILE = 'attached-force.csv';
const HALL_FILE = 'attached-hall.csv';

export type SessionDetail = {
  review?: Review;
  recording?: Recording;
  hallAdc?: ReturnType<typeof parseLegacyHall>;
  samples: ForceSample[];
};

function folder(session: SavedSession) {
  return new Directory(documentsFolder('Sessions'), session.id);
}

function safeName(name: string, sensor: boolean) {
  const clean = name.replace(/[^\p{L}\p{N}. _-]/gu, '_').replace(/^\.+/, '').slice(0, 120);
  const reserved = [FORCE_FILE, HALL_FILE, 'session.json'];
  const ext = sensor ? 'json' : 'csv';
  if (!clean || reserved.includes(clean.toLowerCase())) return sensor ? 'sensor-recording.json' : 'perg-recording.csv';
  const filename = clean.toLowerCase().endsWith(`.${ext}`) ? clean : `${clean}.${ext}`;
  return reserved.includes(filename.toLowerCase()) ? `perg-recording.${ext}` : filename;
}

export async function readSessions(): Promise<SavedSession[]> {
  if (Platform.OS === 'web') return readWeb<SavedSession[]>(LIST_KEY, []);
  const directory = documentsFolder('Sessions');
  if (!directory.exists) return [];
  const entries = directory.list().filter((entry): entry is Directory =>
    entry instanceof Directory && !entry.name.startsWith('.'));
  const saved = await Promise.all(entries.map(async (entry) => {
    const metadata = new File(entry, 'session.json');
    if (!metadata.exists) return null;
    const session = JSON.parse(await metadata.text()) as SavedSession;
    return new File(entry, session.name).exists ? session : null;
  }));
  return saved.filter((session): session is SavedSession => session !== null)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function saveSession(info: SavedSession, content: string) {
  const session = { ...info, name: safeName(info.name, info.format === 'sensor') };
  if (Platform.OS === 'web') {
    await writeWebRecording(`${session.id}:csv`, content);
    try {
      writeWeb(LIST_KEY, [session, ...readWeb<SavedSession[]>(LIST_KEY, []).filter(({ id }) => id !== session.id)]);
    } catch (error) {
      await writeWebRecording(`${session.id}:csv`, undefined);
      throw error;
    }
    return session;
  }

  const directory = folder(session);
  if (directory.exists) return session;
  const staging = new Directory(documentsFolder('Sessions'), `.pending-${session.id}`);
  try {
    await writeFile(staging, session.name, content);
    await writeFile(staging, 'session.json', JSON.stringify(session));
    await staging.move(directory);
  } catch (error) {
    if (staging.exists) staging.delete();
    throw error;
  }
  return session;
}

export async function attachForce(session: SavedSession, csv: string) {
  const samples = parseFootForceCsv(csv);
  if (Platform.OS === 'web') await writeWebRecording(`${session.id}:force`, csv);
  else await writeFile(folder(session), FORCE_FILE, csv);
  return samples;
}

export async function attachHall(session: SavedSession, csv: string) {
  const hallAdc = parseLegacyHall(csv);
  if (Platform.OS === 'web') await writeWebRecording(`${session.id}:hall`, csv);
  else await writeFile(folder(session), HALL_FILE, csv);
  return hallAdc;
}

async function readContent(session: SavedSession, kind: 'csv' | 'force' | 'hall') {
  if (Platform.OS === 'web') {
    const key = `${session.id}:${kind}`;
    return await readWebRecording(key) ?? readWeb(key, '');
  }
  const name = kind === 'force' ? FORCE_FILE : kind === 'hall' ? HALL_FILE : session.name;
  const file = new File(folder(session), name);
  return kind === 'csv' || file.exists ? file.text() : '';
}

export async function withPreviousWorkout(session: SavedSession, recording: Recording) {
  if (!recording.reference?.coachApproved || !recording.recordedAt) return recording;
  const workoutTime = Date.parse(recording.recordedAt);
  const previousSessions = (await readSessions())
    .filter((item) => item.id !== session.id && item.format === 'sensor' && item.recordedAt && Date.parse(item.recordedAt) < workoutTime)
    .sort((a, b) => Date.parse(b.recordedAt!) - Date.parse(a.recordedAt!));
  for (const previous of previousSessions) {
    try {
      const candidate = parseRecording(await readContent(previous, 'csv'));
      const prior = previousWorkout(recording, candidate);
      if (prior) return { ...recording, prior };
    } catch {
      // A missing or corrupt older recording cannot prevent review of this one.
    }
  }
  return recording;
}

export async function readSession(session: SavedSession): Promise<SessionDetail> {
  const content = await readContent(session, 'csv');
  if (session.format === 'sensor') return { recording: await withPreviousWorkout(session, parseRecording(content)), samples: [] };
  const [foot, hall] = await Promise.all([readContent(session, 'force'), readContent(session, 'hall')]);
  return {
    review: parseSessionCsv(content, session.workout?.line),
    samples: foot ? parseFootForceCsv(foot) : [],
    hallAdc: hall ? parseLegacyHall(hall) : undefined,
  };
}

export async function exportSession(session: SavedSession, kind: 'csv' | 'force' | 'hall' = 'csv') {
  const name = kind === 'force' ? FORCE_FILE : kind === 'hall' ? HALL_FILE : session.name;
  const webText = Platform.OS === 'web' ? await readContent(session, kind) : undefined;
  await shareRecordingFile(Platform.OS === 'web' ? null : new File(folder(session), name), name, webText);
}
