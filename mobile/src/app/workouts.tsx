import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Action, Feedback, Panel, Reading, TrainingScreen } from '@/components/training-ui';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage, localId } from '@/sessions/localFiles';
import { canUseBluetooth, usePergConnection } from '@/telemetry/pergConnection';
import { formatDuration, MAX_PIECES, newPiece, type Piece, type Plan, validatePlan } from '@/workouts/plan';
import { readPlans, savePlan } from '@/workouts/storage';

const TIME_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default';

type Draft = Omit<Plan, 'pieces'> & { pieces: (Piece & { key: string })[] };

export default function WorkoutsScreen() {
  const theme = useTheme();
  const perg = usePergConnection();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [feedback, setFeedback] = useState({ text: '', error: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    void readPlans().then((saved) => {
      if (active) setPlans(saved);
    }).catch((error: unknown) => {
      if (active) setFeedback({ error: true, text: errorMessage(error, 'Could not open saved workouts.') });
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  function editPlan(plan?: Plan) {
    setFeedback({ text: '', error: false });
    setDraft({
      id: plan?.id ?? localId(),
      name: plan?.name ?? '',
      pieces: (plan?.pieces ?? [newPiece()]).map((piece) => ({ ...piece, key: localId() })),
    });
  }

  if (!draft) {
    return (
      <TrainingScreen key="workouts" title="Workouts">
        <Action primary onPress={() => editPlan()} disabled={loading}>New workout</Action>
        <ThemedText accessibilityRole="header" type="smallBold">Saved plans</ThemedText>
        {plans.map((plan) => (
          <Panel key={plan.id}>
            <Action onPress={() => editPlan(plan)} label={`Open workout ${plan.name}`}>{plan.name}</Action>
            <ThemedText type="small" themeColor="textSecondary">
              {plan.pieces.length} {plan.pieces.length === 1 ? 'piece' : 'pieces'}
            </ThemedText>
          </Panel>
        ))}
        <Feedback error={feedback.error}>
          {feedback.text || (loading ? 'Loading workouts…' : plans.length === 0 ? 'Saved workouts will appear here.' : '')}
        </Feedback>
      </TrainingScreen>
    );
  }

  const { pieces } = draft;
  const { line, summary, errors } = validatePlan(pieces);
  const locked = saving || perg.transferring;

  function changePieces(next: Draft['pieces']) {
    setDraft((previous) => previous ? { ...previous, pieces: next } : previous);
    setFeedback({ text: '', error: false });
  }

  function changePiece(index: number, changes: Partial<Piece>) {
    changePieces(pieces.map((piece, position) => position === index ? { ...piece, ...changes } : piece));
  }

  async function save() {
    if (!line || !draft?.name.trim() || busy.current) return;
    busy.current = true;
    setSaving(true);
    const saved = {
      id: draft.id,
      name: draft.name.trim(),
      pieces: draft.pieces.map(({ kind, target, rest }) => ({ kind, target: target.trim(), rest: rest.trim() })),
    };
    setFeedback({ text: 'Saving workout…', error: false });
    try {
      setPlans(await savePlan(saved));
      setFeedback({ text: `Saved “${saved.name}”.`, error: false });
    } catch (error) {
      setFeedback({ text: errorMessage(error, 'Could not save the workout. Try again.'), error: true });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function transfer(payload: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      const armed = await perg.transfer(payload, (text) => setFeedback({ text, error: false }),
        payload === 'W1' ? undefined : draft?.name.trim() || 'PERG workout');
      setFeedback({
        text: payload === 'W1' ? 'The monitor cleared its workout.' :
          armed ? 'Ready. Tap START on the monitor and keep DragonSense open to save the workout automatically.' :
          'Sent. Tap WORKOUT OFF, then START on this monitor. Keep DragonSense open to save the workout automatically.',
        error: false,
      });
    } catch (error) {
      setFeedback({ text: errorMessage(error, 'Could not contact the monitor. Try again.'), error: true });
    } finally {
      busy.current = false;
    }
  }

  const inputStyle = [styles.input, { color: theme.text, backgroundColor: theme.background,
    borderColor: theme.backgroundSelected }];

  return (
    <TrainingScreen key="builder" title="Workout Builder">
      <Action disabled={locked} onPress={() => { setDraft(null); setFeedback({ text: '', error: false }); }}>Back to Workouts</Action>
      <ThemedText type="smallBold">Workout name</ThemedText>
      <TextInput accessibilityLabel="Workout name" editable={!locked} maxLength={80} style={inputStyle}
        placeholder="e.g. Mixed intervals" placeholderTextColor={theme.textSecondary}
        value={draft.name} onChangeText={(name) => { setDraft({ ...draft, name }); setFeedback({ text: '', error: false }); }} />
      {pieces.map((piece, index) => {
        const number = index + 1;
        return (
          <Panel key={piece.key}>
            <View style={styles.header}>
              <ThemedText accessibilityRole="header" type="smallBold" style={styles.heading}>Piece {number}</ThemedText>
              <Action label={`Duplicate piece ${number}`} disabled={locked || pieces.length >= MAX_PIECES}
                onPress={() => changePieces([...pieces.slice(0, number), { ...piece, key: localId() }, ...pieces.slice(number)])}>
                Duplicate
              </Action>
              <Action label={`Remove piece ${number}`} disabled={locked || pieces.length === 1}
                onPress={() => changePieces(pieces.filter(({ key }) => key !== piece.key))}>
                Remove
              </Action>
            </View>
            <View style={styles.row}>
              <View style={styles.segment}>
                <Action label={`Piece ${number} time`} selected={piece.kind === 'T'} disabled={locked}
                  onPress={() => { if (piece.kind !== 'T') changePiece(index, { kind: 'T', target: '4:00' }); }}>Time</Action>
              </View>
              <View style={styles.segment}>
                <Action label={`Piece ${number} distance`} selected={piece.kind === 'D'} disabled={locked}
                  onPress={() => { if (piece.kind !== 'D') changePiece(index, { kind: 'D', target: '500' }); }}>Distance</Action>
              </View>
            </View>
            <View style={styles.fields}>
              <View style={styles.field}>
                <ThemedText type="smallBold">{piece.kind === 'T' ? 'Target time (m:ss or s)' : 'Target distance (m)'}</ThemedText>
                <TextInput accessibilityLabel={`Piece ${number} target ${piece.kind === 'T' ? 'time' : 'distance'}`}
                  keyboardType={piece.kind === 'D' ? 'number-pad' : TIME_KEYBOARD}
                  autoCorrect={false} editable={!locked} style={inputStyle}
                  value={piece.target} onChangeText={(target) => changePiece(index, { target })} />
                <Feedback error>{errors[index].target}</Feedback>
              </View>
              <View style={styles.field}>
                <ThemedText type="smallBold">Rest after (m:ss or s)</ThemedText>
                <TextInput accessibilityLabel={`Piece ${number} rest after`} keyboardType={TIME_KEYBOARD}
                  autoCorrect={false} editable={!locked} style={inputStyle}
                  placeholder="0:00" placeholderTextColor={theme.textSecondary}
                  value={piece.rest} onChangeText={(rest) => changePiece(index, { rest })} />
                <Feedback error>{errors[index].rest}</Feedback>
              </View>
            </View>
            {number === pieces.length && <Feedback>The monitor skips rest after the final piece.</Feedback>}
          </Panel>
        );
      })}
      <Action disabled={locked || pieces.length >= MAX_PIECES}
        onPress={() => changePieces([...pieces, { ...newPiece(), key: localId() }])}>Add piece</Action>
      <Panel>
        <ThemedText accessibilityRole="header" type="smallBold">Plan summary</ThemedText>
        <Reading label="Pieces" value={`${pieces.length} / ${MAX_PIECES}`} />
        <Reading label="Time-based work" value={summary ? formatDuration(summary.time) : '—'} />
        <Reading label="Distance-based work" value={summary ? `${summary.distance} m` : '—'} />
        <Reading label="Rest between pieces" value={summary ? formatDuration(summary.rest) : '—'} />
      </Panel>
      {!draft.name.trim() && <Feedback>Enter a name to save this plan.</Feedback>}
      <Action primary disabled={locked || !line || !draft.name.trim()} onPress={() => void save()}>Save workout</Action>
      {canUseBluetooth ? (
        <>
          <Action primary disabled={locked || !line} onPress={() => { if (line) void transfer(line); }}>Send to Perg</Action>
          <Action disabled={locked} onPress={() => void transfer('W1')}>Clear Perg workout</Action>
        </>
      ) : <Feedback>Sending a workout to the Perg requires the native DragonSense development build.</Feedback>}
      <Feedback error={feedback.error}>{feedback.text}</Feedback>
    </TrainingScreen>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 48, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, fontSize: 16 },
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  heading: { flexGrow: 1 },
  row: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flex: 1, minWidth: 136, gap: 4 },
});
