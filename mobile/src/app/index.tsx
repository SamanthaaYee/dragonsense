import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { demoRecording } from '@/analysis/demo';
import { parseRecording } from '@/analysis/recording';
import { FootAnalysis } from '@/components/foot-analysis';
import { ForceReadings, SessionMetrics } from '@/components/session-readings';
import { ThemedText } from '@/components/themed-text';
import { WorkoutResults } from '@/components/workout-results';
import { Action, Feedback, Panel, TrainingScreen } from '@/components/training-ui';
import { forceAt, parseSessionCsv, type ForceSample } from '@/csv/sessionCsv';
import { errorMessage, localId, pickRecordingFile } from '@/sessions/localFiles';
import { attachForce, attachHall, exportSession, readSession, readSessions, saveSession, withPreviousWorkout, type SavedSession, type SessionDetail } from '@/sessions/storage';

type Detail = SessionDetail & { session?: SavedSession; demo?: boolean };

export default function SessionsScreen() {
  const [sessions, setSessions] = useState<SavedSession[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [time, setTime] = useState<number>();
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { captureId } = useLocalSearchParams<{ captureId?: string }>();
  const router = useRouter();
  const shownCapture = useRef<string | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    void readSessions().then(async (saved) => {
      if (!active) return;
      setSessions(saved);
      if (!captureId || shownCapture.current === captureId) return;
      const capture = saved.find(({ id }) => id === captureId);
      if (!capture) return;
      const result = await readSession(capture);
      if (!active) return;
      shownCapture.current = captureId;
      setTime(undefined);
      setError('');
      setDetail({ session: capture, ...result });
    }).catch((failure: unknown) => {
      if (active) setError(errorMessage(failure, 'Could not load saved sessions.'));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [captureId]));

  async function run(message: string, operation: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setStatus(message);
    setError('');
    try {
      await operation();
    } catch (failure) {
      setError(errorMessage(failure, 'The recording could not be opened. Check the file and try again.'));
    } finally {
      busy.current = false;
      setStatus('');
    }
  }

  function show(next: Detail) {
    setTime(undefined);
    setDetail(next);
  }

  function importFile(format: 'csv' | 'sensor') {
    void run('Importing recording…', async () => {
      const asset = await pickRecordingFile();
      if (!asset) return;
      const recording = format === 'sensor' ? parseRecording(asset.text) : undefined;
      const review = recording ? undefined : parseSessionCsv(asset.text);
      const now = new Date();
      const session = await saveSession({ id: localId(now), name: asset.name, savedAt: now.toISOString(),
        source: 'import', format: format === 'sensor' ? 'sensor' : undefined, recordedAt: recording?.recordedAt }, asset.text);
      setSessions((current) => [session, ...current.filter(({ id }) => id !== session.id)]);
      show({ session, recording: recording ? await withPreviousWorkout(session, recording) : undefined, review, samples: [] });
    });
  }

  function open(session: SavedSession) {
    void run('Opening recording…', async () => show({ session, ...await readSession(session) }));
  }

  if (!detail) {
    return (
      <TrainingScreen key="sessions" title="Sessions">
        <Action primary disabled={!!status} onPress={() => importFile('sensor')}>Import sensor session</Action>
        <Action disabled={!!status} onPress={() => importFile('csv')}>Import CSV</Action>
        <ThemedText type="small" themeColor="textSecondary">
          Import a synchronized sensor JSON for full analysis, or open a PERG telemetry or DragonSense capture CSV.
        </ThemedText>
        <ThemedText accessibilityRole="header" type="smallBold">Saved recordings</ThemedText>
        {sessions.map((session) => (
          <Panel key={session.id}>
            <Action disabled={!!status} label={`Open recording ${session.workout?.name ?? session.name}`} onPress={() => open(session)}>
              {session.workout?.name ?? session.name}
            </Action>
            <ThemedText type="small" themeColor="textSecondary">
              {session.format === 'sensor' ? 'Sensor session' : session.source === 'live' ? 'Live capture' : 'Imported'} · {new Date(session.savedAt).toLocaleString()}
            </ThemedText>
          </Panel>
        ))}
        {sessions.length === 0 && !error && <Feedback>{loading ? 'Loading recordings…' : 'Saved recordings will appear here.'}</Feedback>}
        <Action disabled={!!status} onPress={() => show({ recording: demoRecording(), demo: true, samples: [] })}>View analysis demo</Action>
        <Feedback>{status}</Feedback>
        <Feedback error>{error}</Feedback>
      </TrainingScreen>
    );
  }

  const current = detail;
  const { session, review, samples, recording, hallAdc, demo } = current;
  const alignedEnd = review?.timeUs ?? 0;
  const last = forceAt(samples, alignedEnd);
  const first = samples[0];
  const selectedTime = time ?? alignedEnd;
  const visible = forceAt(samples, selectedTime);
  const loads = review?.format === 'perg' ? visible?.loads : review?.loads;
  const locked = !!status;
  const postWorkout = !!(demo || recording || review?.summary);

  function changeForce() {
    if (!session) return;
    void run('Attaching foot force…', async () => {
      const asset = await pickRecordingFile();
      if (!asset) return;
      const attached = await attachForce(session, asset.text);
      show({ ...current, samples: attached });
    });
  }

  function changeHall() {
    if (!session) return;
    void run('Attaching Hall data…', async () => {
      const asset = await pickRecordingFile();
      if (!asset) return;
      const attached = await attachHall(session, asset.text);
      show({ ...current, hallAdc: attached });
    });
  }

  function jumpToStrongestSample() {
    let highest: ForceSample | undefined;
    let highestLoad = -1;
    for (const sample of samples) {
      if (sample.timeUs > alignedEnd) break;
      const { leftTop, leftBottom, rightTop, rightBottom } = sample.loads;
      const total = leftTop + leftBottom + rightTop + rightBottom;
      if (total > highestLoad) {
        highestLoad = total;
        highest = sample;
      }
    }
    if (highest) setTime(highest.timeUs);
  }

  function backToSessions() {
    setDetail(null);
    setError('');
    if (captureId) router.setParams({ captureId: undefined });
  }

  return (
    <TrainingScreen key="recording" title={postWorkout ? undefined : 'Session details'}
      scrollRef={scrollRef} contentStyle={postWorkout && styles.resultsContent}>
      {postWorkout ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Back to Sessions" disabled={locked}
          onPress={backToSessions} style={({ pressed }) => [styles.resultsBack, { opacity: pressed ? 0.65 : 1 }]}>
          <ThemedText type="smallBold" themeColor="accent">‹ Sessions</ThemedText>
        </Pressable>
      ) : <Action disabled={locked} onPress={backToSessions}>Back to Sessions</Action>}
      {session && !session.workout && <ThemedText type="smallBold">{session.name}</ThemedText>}
      {review?.format === 'perg' && session && (
        <>
          <Feedback>For an archived workout, attach the matching files from the same logger recording.</Feedback>
          <Action disabled={locked} onPress={changeHall}>
            {hallAdc ? 'Replace Hall CSV' : 'Attach perg_data.csv'}
          </Action>
          <Action disabled={locked} onPress={changeForce}>
            {samples.length ? 'Replace foot-force CSV' : 'Attach foot_force.csv'}
          </Action>
        </>
      )}
      {review?.summary && <WorkoutResults summary={review.summary} workout={session?.workout} />}
      {!review?.summary && (
        <FootAnalysis recording={recording} demo={demo} onOpenChart={(y) => scrollRef.current?.scrollTo({ y, animated: true })}
          legacy={session && review?.format === 'perg' && (hallAdc || samples.length) ?
            { id: session.id, endUs: alignedEnd, hallAdc, samples } : undefined}
        />
      )}
      {review && (!session?.workout || !review.summary) && (
        <>
          <SessionMetrics metrics={review.metrics} />
          <ForceReadings loads={loads} peak={review.peak} caption={visible ?
            `Sample at ${(visible.timeUs / 1_000_000).toFixed(3)} s on the recording clock · lbf` : undefined} />
        </>
      )}
      {review?.format === 'perg' && session && (
        <>
          {last && (
            <Panel>
              <ThemedText type="smallBold">Review recorded foot force</ThemedText>
              <View style={styles.controls}>
                <View style={styles.control}>
                  <Action disabled={locked || selectedTime <= first.timeUs}
                    onPress={() => setTime(Math.max(first.timeUs, selectedTime - 1_000_000))}>Previous second</Action>
                </View>
                <View style={styles.control}>
                  <Action disabled={locked || selectedTime >= alignedEnd}
                    onPress={() => setTime(Math.min(alignedEnd, selectedTime + 1_000_000))}>Next second</Action>
                </View>
              </View>
              <Action disabled={locked} onPress={jumpToStrongestSample}>Highest combined sample</Action>
              <Action disabled={locked || time === undefined} onPress={() => setTime(undefined)}>Return to latest</Action>
            </Panel>
          )}
          {!!samples.length && !last && <Feedback>These force samples start after the telemetry ends. Attach the matching foot_force.csv.</Feedback>}
        </>
      )}
      {!!review?.driveCount && <Feedback>{`${review.driveCount} drive curve ${review.driveCount === 1 ? 'message' : 'messages'} in the CSV`}</Feedback>}
      {session && (
        <>
          <Action primary disabled={locked}
            onPress={() => void run('Opening export…', () => exportSession(session))}>{recording ? 'Export sensor session' : 'Export CSV'}</Action>
          {!!samples.length && <Action disabled={locked}
            onPress={() => void run('Opening foot-force export…', () => exportSession(session, 'force'))}>Export foot-force CSV</Action>}
          {hallAdc && <Action disabled={locked}
            onPress={() => void run('Opening Hall export…', () => exportSession(session, 'hall'))}>Export Hall CSV</Action>}
        </>
      )}
      <Feedback>{status}</Feedback>
      <Feedback error>{error}</Feedback>
    </TrainingScreen>
  );
}

const styles = StyleSheet.create({
  resultsContent: { paddingHorizontal: 14, paddingTop: 12, gap: 12 },
  resultsBack: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 8 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  control: { flex: 1, minWidth: 100 },
});
