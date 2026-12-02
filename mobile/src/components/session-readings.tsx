import { StyleSheet, View } from 'react-native';

import type { Metrics } from '@/csv/sessionCsv';
import { useTheme } from '@/hooks/use-theme';
import type { FootLoads, FootPeakTelemetry } from '@/telemetry/types';

import { ThemedText } from './themed-text';
import { Panel, Reading } from './training-ui';

const DASH = '—';

function force(value?: number) {
  return value === undefined ? DASH : `${value.toFixed(1)} lbf`;
}

export function SessionMetrics({ metrics, live = false }: { metrics?: Metrics; live?: boolean }) {
  return (
    <Panel>
      <ThemedText accessibilityRole="header" type="smallBold">Workout metrics</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {live ? 'Latest live telemetry' : 'Last valid telemetry row'}
      </ThemedText>
      <Reading label="Elapsed" value={metrics ? `${metrics.elapsed} s` : DASH} />
      <Reading label="Distance" value={metrics ? `${metrics.distance} m` : DASH} />
      <Reading label="Split" value={metrics ? `${metrics.pace} s / 500 m` : DASH} />
      <Reading label="Stroke rate" value={metrics ? `${metrics.spm} spm` : DASH} />
      <Reading label="Flywheel speed" value={metrics ? `${metrics.rpm} rpm` : DASH} />
      <Reading label="Power" value={metrics ? `${metrics.watts} W` : DASH} />
    </Panel>
  );
}

export function ForceReadings({ loads, peak, caption }: {
  loads?: FootLoads;
  peak?: FootPeakTelemetry['loads'];
  caption?: string;
}) {
  const theme = useTheme();
  const left = loads ? loads.leftTop + loads.leftBottom : undefined;
  const right = loads ? loads.rightTop + loads.rightBottom : undefined;
  const scale = Math.max(1, left ?? 0, right ?? 0);

  return (
    <>
      <Panel>
        <ThemedText accessibilityRole="header" type="smallBold">Foot force</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">{caption ?? 'Pounds-force (lbf)'}</ThemedText>
        <View style={styles.pads}>
          <View style={styles.foot}>
            <Reading label="Left top" value={force(loads?.leftTop)} />
            <Reading label="Left bottom" value={force(loads?.leftBottom)} />
          </View>
          <View style={styles.foot}>
            <Reading label="Right top" value={force(loads?.rightTop)} />
            <Reading label="Right bottom" value={force(loads?.rightBottom)} />
          </View>
        </View>
        {([{ label: 'Left total', load: left, color: theme.forceLeft },
          { label: 'Right total', load: right, color: theme.forceRight }]).map(({ label, load, color }) => (
          <View key={label} style={styles.barGroup}>
            <Reading label={label} value={force(load)} />
            <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]} accessible={false}>
              <View style={[styles.track, { width: `${100 * (load ?? 0) / scale}%`, backgroundColor: color }]} />
            </View>
          </View>
        ))}
        <Reading label="Combined load" value={force(left === undefined || right === undefined ? undefined : left + right)} />
      </Panel>
      <Panel>
        <ThemedText accessibilityRole="header" type="smallBold">Last-stroke peak</ThemedText>
        <Reading label="Combined at peak" value={force(peak ? peak.left + peak.right : undefined)} />
        <Reading label="Left at peak" value={force(peak?.left)} />
        <Reading label="Right at peak" value={force(peak?.right)} />
      </Panel>
    </>
  );
}

const styles = StyleSheet.create({
  pads: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginVertical: 4 },
  foot: { flex: 1, minWidth: 138, gap: 4 },
  barGroup: { gap: 4 },
  track: { height: 7, borderRadius: 4 },
});
