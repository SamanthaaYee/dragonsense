import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';

type Metric = { label: string; value: string; detail?: string };
type Note = { cue: string; detail: string; icon?: 'target' | 'repeat' };
type Highlight = Metric & { progress?: number; change?: number; comparison?: string };

type Props = {
  subtitle?: string;
  highlight?: Highlight;
  metrics: Metric[];
  notes?: Note[];
  caption?: string;
  footer?: string;
  onOpenChart?: () => void;
};

export function PostWorkoutCard({ subtitle, highlight, metrics, notes, caption, footer, onOpenChart }: Props) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = width < 355 || fontScale >= 1.4 ? 1 : 2;
  const rows = Array.from({ length: Math.ceil(metrics.length / columns) }, (_, i) =>
    metrics.slice(i * columns, (i + 1) * columns));
  const delta = highlight?.change;
  const roundedDelta = delta === undefined ? undefined : Math.round(delta * 10) / 10;
  const border = { borderColor: theme.analysisBorder };

  return (
    <View style={[styles.frame, border, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <ThemedText style={styles.eyebrow} themeColor="textSecondary">POST-WORKOUT ANALYSIS</ThemedText>
          <ThemedText accessibilityRole="header" style={styles.title}>Catch &amp; Leg Engagement</ThemedText>
          {subtitle && <ThemedText style={styles.subtitle} themeColor="textSecondary">{subtitle}</ThemedText>}
        </View>
        {onOpenChart && (
          <Pressable onPress={onOpenChart} accessibilityRole="button" accessibilityLabel="View synchronized sensor chart"
            style={({ pressed }) => [styles.chartButton, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={[styles.chartGlyph, { borderColor: theme.text }]} accessible={false}>
              <SymbolView name={{ ios: 'waveform.path', android: 'show_chart', web: 'show_chart' }} size={17} tintColor={theme.text} />
            </View>
          </Pressable>
        )}
      </View>

      {highlight && (
        <View style={[styles.tile, styles.highlight, border]}>
          <ThemedText themeColor="textSecondary" style={styles.label}>{highlight.label}</ThemedText>
          <View style={styles.scoreRow}>
            <ThemedText style={styles.score}>{highlight.value}</ThemedText>
            {roundedDelta !== undefined && (
              <ThemedText style={[styles.delta, { color: roundedDelta > 0 ? theme.analysisPositive : roundedDelta < 0 ? theme.error : theme.textSecondary }]}>
                {roundedDelta > 0 ? '↑ ' : roundedDelta < 0 ? '↓ ' : ''}{Math.abs(roundedDelta)} percentage {Math.abs(roundedDelta) === 1 ? 'point' : 'points'}
              </ThemedText>
            )}
          </View>
          {highlight.progress !== undefined && (
            <View style={[styles.progress, { backgroundColor: theme.analysisTrack }]} accessible={false}>
              <View style={[styles.progress, { width: `${highlight.progress}%`, backgroundColor: theme.analysisProgress }]} />
            </View>
          )}
          {highlight.comparison && <ThemedText themeColor="textSecondary" style={styles.label}>{highlight.comparison}</ThemedText>}
          {highlight.detail && <ThemedText type="small" themeColor="textSecondary">{highlight.detail}</ThemedText>}
        </View>
      )}

      <View style={styles.grid}>
        {rows.map((row) => (
          <View style={styles.metricRow} key={row[0].label}>
            {row.map(({ label, value, detail }) => (
              <View key={label} style={[styles.tile, styles.metric, border]}>
                <ThemedText themeColor="textSecondary" style={styles.label}>{label}</ThemedText>
                <ThemedText style={styles.value}>{value}</ThemedText>
                {detail && <ThemedText themeColor="textSecondary" style={styles.detail}>{detail}</ThemedText>}
              </View>
            ))}
          </View>
        ))}
      </View>

      {!!notes?.length && (
        <View style={[styles.notes, border]}>
          <ThemedText accessibilityRole="header" style={styles.sectionTitle}>Technique improvement</ThemedText>
          {notes.map(({ cue, detail, icon = 'target' }, index) => (
            <View key={cue} style={[styles.note, index > 0 && styles.separated, border]}>
              <View style={styles.noteIcon} accessible={false}>
                <SymbolView name={icon === 'repeat'
                  ? { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' }
                  : { ios: 'target', android: 'track_changes', web: 'track_changes' }}
                  size={22} tintColor={icon === 'repeat' ? theme.text : theme.forceRight} />
              </View>
              <View style={styles.noteContent}>
                <ThemedText style={styles.noteTitle}>{cue}</ThemedText>
                <ThemedText style={styles.noteDetail}>{detail}</ThemedText>
              </View>
            </View>
          ))}
        </View>
      )}
      {caption && <ThemedText type="small" themeColor="textSecondary">{caption}</ThemedText>}
      {footer && <ThemedText themeColor="textSecondary" style={[styles.footer, { backgroundColor: theme.analysisTrack }]}>{footer}</ThemedText>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 13 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heading: { flex: 1, gap: 4 },
  eyebrow: { fontSize: 12, lineHeight: 18, fontWeight: '500', letterSpacing: 0.4 },
  title: { fontSize: 23, lineHeight: 29, fontWeight: '700', letterSpacing: -0.45 },
  subtitle: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  chartButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chartGlyph: { width: 24, height: 24, borderWidth: 2, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  tile: { minWidth: 0, borderRadius: 14, borderWidth: 1, padding: 12, gap: 5 },
  highlight: { gap: 6 },
  metric: { flex: 1 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '400' },
  scoreRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 5 },
  score: { fontSize: 32, lineHeight: 38, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.55 },
  delta: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  progress: { height: 9, borderRadius: 6, overflow: 'hidden' },
  grid: { gap: 8 },
  metricRow: { flexDirection: 'row', gap: 8 },
  value: { fontSize: 23, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.35 },
  detail: { fontSize: 13, lineHeight: 17, fontWeight: '400' },
  notes: { borderTopWidth: 1, paddingTop: 14, gap: 10 },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  note: { flexDirection: 'row', gap: 9, paddingVertical: 5 },
  separated: { borderTopWidth: 1, paddingTop: 12 },
  noteIcon: { paddingTop: 1 },
  noteContent: { flex: 1, gap: 4 },
  noteTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700' },
  noteDetail: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  footer: { overflow: 'hidden', borderRadius: 12, padding: 9, fontSize: 13, lineHeight: 19, fontWeight: '400' },
});
