import { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { analyze } from '@/analysis/analyze';
import { legacyRecording } from '@/analysis/recording';
import type { Recording } from '@/analysis/types';
import type { ForceSample } from '@/csv/sessionCsv';
import { useTheme } from '@/hooks/use-theme';

import { PostWorkoutCard } from './post-workout-card';
import { SensorChart } from './sensor-chart';
import { ThemedText } from './themed-text';
import { Feedback, Panel } from './training-ui';

const DASH = '—';
const newtons = (n?: number) => n === undefined ? DASH : `${n.toFixed(0)} N`;
const signed = (n: number) => {
  const rounded = Number(n.toFixed(0));
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}`;
};

type Legacy = { id: string; endUs: number; hallAdc?: Recording['hallAdc']; samples: ForceSample[] };

export function FootAnalysis({ recording, demo = false, legacy, onOpenChart }: {
  recording?: Recording; demo?: boolean; legacy?: Legacy; onOpenChart?: (y: number) => void;
}) {
  const theme = useTheme();
  const chartTop = useRef(0);
  const id = legacy?.id;
  const endUs = legacy?.endUs;
  const hallAdc = legacy?.hallAdc;
  const samples = legacy?.samples;
  const result = useMemo(() => {
    if (recording) return analyze(recording);
    if (!id || endUs === undefined || !samples) return;
    const { recording: source, traces } = legacyRecording(id, endUs, hallAdc ?? [], samples);
    return analyze(source, {}, traces);
  }, [recording, id, endUs, hallAdc, samples]);

  const balance = result?.balance;
  const score = result?.score;
  const reference = result?.reference;
  const referenceShown = score?.pct !== undefined;
  const timing = referenceShown ? result?.timingDifference : undefined;
  const endPct = result?.end?.pct;
  const quality = result?.quality;
  const rejected = quality ? [quality.left, quality.right].map(({ clipped, missing, invalid }, i) =>
    clipped + missing + invalid ? `${i === 0 ? 'Left' : 'Right'}: ${clipped} clipped, ${missing} missing, ${invalid} invalid` : '').filter(Boolean) : [];
  const subtitle = [recording?.context.paddlingSide &&
    `${recording.context.paddlingSide === 'left' ? 'Left' : 'Right'}-side paddler`, demo ? 'Sample workout' : undefined].filter(Boolean).join(' · ');
  const stats = result ? [
    `${result.catches.length} estimated ${result.catches.length === 1 ? 'catch' : 'catches'}`,
    `${result.hallValidCount} complete Hall strokes`,
    `${result.forceCount} with valid force`,
  ].join(' · ') : undefined;
  const footDetail = result?.catchN === undefined ? undefined : `Left ${newtons(result.leftCatchN)} · Right ${newtons(result.rightCatchN)}`;
  const timingDetail = timing === undefined ? 'Comparable timing unavailable' :
    Math.abs(timing) < 0.5 ? 'At reference timing' : timing < 0 ? 'Earlier than reference' : 'Later than reference';
  const metrics = [
    { label: 'Avg. catch foot force', value: newtons(result?.catchN),
      detail: referenceShown && reference?.averageCatchN !== undefined ? `Reference ${newtons(reference.averageCatchN)}` : footDetail },
    { label: 'Loading timing', value: timing === undefined ? DASH : `${signed(timing)} ms`, detail: timingDetail },
    { label: 'Stroke consistency', value: result?.cv === undefined ? DASH : `${result.cv.toFixed(0)}% CV`, detail: 'Peak force variability' },
    { label: 'End-of-workout force', value: endPct === undefined ? DASH : `${signed(endPct)}%`, detail: 'Compared with early workout' },
  ];
  const hasTraces = !!(result?.rpm.length || result?.left.length || result?.right.length);

  return (
    <>
      <PostWorkoutCard subtitle={subtitle} metrics={metrics} notes={result?.evidence}
        highlight={score?.pct !== undefined && reference ? {
          label: 'Strokes matching reference catch pattern',
          value: `${score.pct.toFixed(0)}%`, progress: score.pct, change: score.change,
          comparison: score.change === undefined ? undefined : 'Compared with previous workout',
          detail: `${score.matching} of ${score.evaluable} evaluable strokes matched · Reference ${reference.id}, v${reference.version}`,
        } : undefined}
        caption={stats}
        footer={demo ? 'All values and feedback thresholds are illustrative.' :
          !referenceShown ? 'Not enough data for reference-based technique assessment.' : undefined}
        onOpenChart={hasTraces && onOpenChart ? () => onOpenChart(chartTop.current) : undefined}
      />
      {legacy && <Feedback>Archived recording. Rest intervals and per-sample force quality were unrecorded. Force traces are available for inspection.</Feedback>}
      <Panel>
        <ThemedText accessibilityRole="header" type="smallBold">Foot Force Distribution</ThemedText>
        {balance ? (
          <>
            <View style={styles.balanceLabels}>
              <ThemedText type="smallBold" style={{ color: theme.forceLeft }}>{balance.leftPct}% Left foot</ThemedText>
              <ThemedText type="smallBold" style={{ color: theme.forceRight }}>{balance.rightPct}% Right foot</ThemedText>
            </View>
            <View style={styles.bar} accessible accessibilityLabel={`${balance.leftPct}% left, ${balance.rightPct}% right`}>
              <View style={{ width: `${balance.leftPct}%`, backgroundColor: theme.forceLeft }} />
              <View style={{ flex: 1, backgroundColor: theme.forceRight }} />
            </View>
            <Feedback>{balance.description}</Feedback>
          </>
        ) : <Feedback>Insufficient force data.</Feedback>}
        {recording && result && <Feedback>{`Paired force coverage across active time: ${(result.forceCoverage * 100).toFixed(0)}%.`}</Feedback>}
        {!!rejected.length && <Feedback>{`Flagged force samples · ${rejected.join(' · ')}`}</Feedback>}
      </Panel>
      <View onLayout={(event) => { chartTop.current = event.nativeEvent.layout.y; }}>
        <Panel>
          <ThemedText accessibilityRole="header" type="smallBold">Synchronized Sensor Analysis</ThemedText>
          {result ? <SensorChart key={recording?.sessionId ?? `${id}-${hallAdc?.length ?? 0}`} analysis={result} legacy={!!legacy} /> :
            <Feedback>Import a synchronized sensor session to view flywheel speed and foot force.</Feedback>}
          {footDetail && referenceShown && <Feedback>{footDetail}</Feedback>}
          {recording && result?.end && <Feedback>{`End comparison uses ${result.end.earlyCount} early and ${result.end.lateCount} late valid strokes.`}</Feedback>}
          {!!result && result.strokes.length > result.forceCount &&
            <Feedback>{`${result.strokes.length - result.forceCount} stroke candidates excluded from force metrics.`}</Feedback>}
          {reference && score && result && (
            <>
              {!referenceShown && <Feedback>{`${score.evaluable} of ${result.strokes.length} stroke candidates evaluable against the reference.`}</Feedback>}
              {reference.engagement && <Feedback>{`${result.timingCount} engagement events detected · ${result.absentCount} valid strokes without an event · ${result.forceCount - result.timingCount - result.absentCount} with timing unavailable.`}</Feedback>}
            </>
          )}
          {!result?.evidence.length && !!result?.forceCount &&
            <Feedback>General coaching suggestion. Review the loading traces with your coach alongside video of your catch.</Feedback>}
          {result && <Feedback>Foot sensors measure local contact force. The Hall signal estimates when the flywheel starts accelerating, which can lag paddle engagement.</Feedback>}
        </Panel>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  balanceLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  bar: { height: 12, borderRadius: 6, overflow: 'hidden', flexDirection: 'row' },
});
