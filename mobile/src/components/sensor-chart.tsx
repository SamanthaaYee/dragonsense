import { memo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import type { Analysis } from '@/analysis/analyze';
import { rightIndex, valueAt } from '@/analysis/signals';
import type { Point, Range, Series } from '@/analysis/types';
import { useTheme } from '@/hooks/use-theme';

import { ThemedText } from './themed-text';
import { Action, Feedback } from './training-ui';

const HEIGHT = 120;
type Trace = { series: Series; color: string; faded?: boolean };

function visiblePoints(points: Point[], startUs: number, endUs: number) {
  const start = Math.max(0, rightIndex(points, startUs) - 1);
  const end = Math.min(points.length, rightIndex(points, endUs) + 1);
  const step = Math.max(1, Math.ceil((end - start) / 170));
  const visible = [];
  for (let i = start; i < end; i += step) visible.push(points[i]);
  if (visible.length && visible.at(-1) !== points[end - 1]) visible.push(points[end - 1]);
  return visible;
}

const Plot = memo(function Plot({ name, units, range, traces, markers = [], windows = [], rest = [], selected, onSelect }: {
  name: string;
  units: string;
  range: Range;
  traces: Trace[];
  markers?: number[];
  windows?: Range[];
  rest?: Range[];
  selected?: number;
  onSelect?: (t: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const theme = useTheme();
  const { startUs, endUs } = range;
  const span = Math.max(1, endUs - startUs);
  const x = (t: number) => (t - startUs) / span * width;
  const clippedBands = (bands: Range[]) => bands.flatMap((band) => {
    const from = Math.max(startUs, band.startUs);
    const to = Math.min(endUs, band.endUs);
    return to > from ? [{ from, to }] : [];
  });
  const visible = traces.map(({ series, ...trace }) => ({ ...trace,
    runs: series.filter((points) => points[0].t <= endUs && points.at(-1)!.t >= startUs)
      .map((points) => visiblePoints(points, startUs, endUs)) }));
  const hasData = visible.some(({ runs }) => runs.some((points) => points.length > 0));
  let max = 0;
  for (const { runs } of visible) {
    for (const points of runs) {
      for (const point of points) max = Math.max(max, point.value);
    }
  }
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, max / 3)));
  const maximum = Math.max(1, Math.ceil(max / magnitude) * magnitude);
  const y = (value: number) => 1 + (HEIGHT - 2) * (1 - value / maximum);
  const selectAt = (event: GestureResponderEvent) => {
    if (width <= 0) return;
    const webClick = Platform.OS === 'web' ? event.nativeEvent as unknown as MouseEvent : undefined;
    const location = webClick ? (webClick.detail ? webClick.offsetX : width / 2) : event.nativeEvent.locationX;
    const fraction = Number.isFinite(location) ? Math.max(0, Math.min(1, location / width)) : 0.5;
    onSelect?.(startUs + span * fraction);
  };

  return (
    <View style={styles.plotGroup}>
      <ThemedText type="smallBold">{name} ({units})</ThemedText>
      <View style={styles.plotRow}>
        <View style={styles.scale}>
          {[maximum, maximum / 2, 0].map((value, i) =>
            <ThemedText key={value} type="small" themeColor="textSecondary"
              style={{ position: 'absolute', top: i * (HEIGHT - 20) / 2 }}>{Number(value.toFixed(1))}</ThemedText>)}
        </View>
        <Pressable onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          accessibilityRole={onSelect ? 'button' : 'image'} accessibilityLabel={`${name} chart`}
          accessibilityHint={onSelect ? 'Use the timeline controls to inspect a reading.' : undefined}
          disabled={!onSelect} onPress={selectAt}
          style={[styles.plot, { backgroundColor: theme.background }]}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {[0, HEIGHT / 2, HEIGHT - 1].map((top) =>
              <View key={top} style={[styles.gridLine, { top, backgroundColor: theme.backgroundSelected }]} />)}
            {!!width && clippedBands(rest).map(({ from, to }) =>
              <View key={from} style={[styles.band, { left: x(from), width: x(to) - x(from), backgroundColor: theme.backgroundSelected }]} />)}
            {!!width && clippedBands(windows).map(({ from, to }) =>
              <View key={from} style={[styles.band, { left: x(from), width: x(to) - x(from), backgroundColor: theme.catchShade }]} />)}
            {!!width && markers.filter((t) => t >= startUs && t <= endUs).map((t) =>
              <View key={t} style={[styles.catchLine, { left: x(t), borderColor: theme.catchMarker }]} />)}
            {!!width && visible.map(({ runs, color, faded }, traceIndex) => runs.map((points, runIndex) =>
              points.slice(1).map((b, i) => {
                const a = points[i];
                const x1 = x(a.t), x2 = x(b.t), y1 = y(a.value), y2 = y(b.value);
                const length = Math.hypot(x2 - x1, y2 - y1);
                const angle = Math.atan2(y2 - y1, x2 - x1);
                return <View key={`${traceIndex}-${runIndex}-${i}`} style={[styles.trace, {
                  left: (x1 + x2 - length) / 2, top: (y1 + y2) / 2 - 1, width: length + 0.5,
                  opacity: faded ? 0.4 : 1, backgroundColor: color, transform: [{ rotate: `${angle}rad` }],
                }]} />;
              })))}
            {!hasData && <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>No samples in this view</ThemedText>}
            {width > 0 && selected !== undefined && selected >= startUs && selected <= endUs &&
              <View style={[styles.cursor, { left: x(selected), backgroundColor: theme.textSecondary }]} />}
          </View>
        </Pressable>
      </View>
    </View>
  );
});

function elapsed(t: number) { return (t / 1e6).toFixed(1); }

function Ticks({ first, middle, last }: { first: string; middle: string; last: string }) {
  return <View style={styles.ticks}>{[first, middle, last].map((value, index) => (
    <ThemedText key={index} type="small" themeColor="textSecondary">{value}</ThemedText>
  ))}</View>;
}

export function SensorChart({ analysis, legacy }: { analysis: Analysis; legacy: boolean }) {
  const theme = useTheme();
  const { endUs, representativeUs, rpm, left, right, catches, strokes, active } = analysis;
  const [zoom, setZoom] = useState(10_000_000);
  const [start, setStart] = useState(representativeUs);
  const [cursor, setCursor] = useState<number>();
  const [normalized, setNormalized] = useState(false);
  if (!rpm.length && !left.length && !right.length) return <Feedback>No synchronized sensor traces available.</Feedback>;
  const span = Math.min(endUs, zoom);
  const lastStart = Math.max(0, endUs - span);
  const startUs = Math.min(lastStart, start);
  const range = { startUs, endUs: startUs + span };
  const windows = strokes.filter(({ hallValid }) => hallValid).map((stroke) =>
    ({ startUs: stroke.startUs, endUs: stroke.catchEndUs }));
  const rest = legacy ? [] : [...active.map(({ startUs }, i) => ({ startUs: active[i - 1]?.endUs ?? 0, endUs: startUs })),
    { startUs: active.at(-1)?.endUs ?? 0, endUs }];
  const selected = cursor !== undefined && cursor >= startUs && cursor <= range.endUs ? cursor : undefined;
  const selectedStroke = selected === undefined ? undefined : strokes.find((stroke) =>
    stroke.hallValid && selected >= stroke.startUs && selected < stroke.endUs);
  function read(series: Series, unit: string) {
    const value = selected === undefined ? undefined : valueAt(series, selected);
    return value === undefined ? '—' : `${value.toFixed(0)} ${unit}`;
  }
  function move(delta: number) {
    setStart(Math.min(lastStart, Math.max(0, startUs + delta)));
    setCursor(undefined);
  }
  function resize(next: number) {
    const nextSpan = Math.min(endUs, next);
    const anchor = selected ?? (startUs + span / 2);
    setStart(Math.min(endUs - nextSpan, Math.max(0, anchor - nextSpan / 2)));
    setZoom(next);
  }
  function scrub(direction: number) {
    const step = Math.min(500_000, span / 10);
    setCursor(Math.min(range.endUs, Math.max(startUs, (selected ?? startUs) + direction * step)));
  }
  const forceTraces: Trace[] = [{ series: left, color: theme.forceLeft }, { series: right, color: theme.forceRight }];
  const referenceProfile = analysis.score.pct !== undefined ? analysis.reference?.profile : undefined;
  const profileTraces = (profile: typeof analysis.profile, faded = false): Trace[] => profile.length < 2 ? [] : [
    { series: [profile.map((sample, i) => ({ t: 100 * i / (profile.length - 1), value: sample.leftN }))], color: theme.forceLeft, faded },
    { series: [profile.map((sample, i) => ({ t: 100 * i / (profile.length - 1), value: sample.rightN }))], color: theme.forceRight, faded },
  ];
  return (
    <>
      {!!analysis.profileCount && <Action onPress={() => setNormalized(!normalized)}>
        {normalized ? 'Show session timeline' : 'Show average stroke'}
      </Action>}
      <View style={styles.legend}>
        <ThemedText type="small" style={{ color: theme.forceLeft }}>● Left foot</ThemedText>
        <ThemedText type="small" style={{ color: theme.forceRight }}>● Right foot</ThemedText>
        {!normalized && <ThemedText type="small" style={{ color: theme.catchMarker }}>┊ Estimated catch</ThemedText>}
        {!normalized && <ThemedText type="small" themeColor="textSecondary">Shaded bands show early drive{!legacy && rest.some((r) => r.endUs > r.startUs) ? ' and rest (gray)' : ''}.</ThemedText>}
      </View>
      {normalized ? (
        <>
          <Plot name="Average stroke force" units="N" range={{ startUs: 0, endUs: 100 }}
            traces={[...profileTraces(referenceProfile ?? [], true), ...profileTraces(analysis.profile)]} />
          <Ticks first="0% · Catch" middle="50%" last="100% · Next catch" />
          <Feedback>{`Average of ${analysis.profileCount} complete strokes.${referenceProfile?.length && referenceProfile.length > 1 ? ' Lighter lines show the approved reference.' : ''}`}</Feedback>
        </>
      ) : (
        <>
          <Plot name="Flywheel speed" units="rpm" range={range}
            traces={[{ series: rpm, color: theme.forceLeft }]} markers={catches}
            windows={windows} rest={rest} selected={selected} onSelect={setCursor} />
          <Plot name="Foot force" units="N" range={range} traces={forceTraces} markers={catches}
            windows={windows} rest={rest} selected={selected} onSelect={setCursor} />
          <Ticks first={`${elapsed(startUs)} s`} middle={`${elapsed((startUs + range.endUs) / 2)} s`}
            last={`${elapsed(range.endUs)} s`} />
          <View style={styles.controls}>
            <Action disabled={startUs <= 0} onPress={() => move(-span * 0.8)}>Earlier</Action>
            <Action disabled={startUs >= lastStart} onPress={() => move(span * 0.8)}>Later</Action>
            <Action disabled={span <= 2_500_000} onPress={() => resize(Math.max(2_500_000, span / 2))}>Zoom in</Action>
            <Action disabled={span >= endUs} onPress={() => resize(span * 2)}>Zoom out</Action>
            <Action disabled={span >= endUs} onPress={() => resize(endUs)}>Full session</Action>
          </View>
          <View style={styles.controls}>
            <Action disabled={selected === startUs} onPress={() => scrub(-1)}>Previous reading</Action>
            <Action disabled={selected === range.endUs} onPress={() => scrub(1)}>Next reading</Action>
          </View>
          <Feedback>{selected === undefined ? 'Tap either plot to inspect both signals at the same time.' :
            `${elapsed(selected)} s · Stroke ${selectedStroke?.number ?? '—'} · ${read(rpm, 'rpm')} · Left ${read(left, 'N')} · Right ${read(right, 'N')}`}</Feedback>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  plotGroup: { gap: 3 },
  plotRow: { flexDirection: 'row' },
  scale: { width: 48, height: HEIGHT },
  plot: { flex: 1, height: HEIGHT, overflow: 'hidden' },
  gridLine: { position: 'absolute', left: 0, right: 0, height: 1 },
  band: { position: 'absolute', top: 0, bottom: 0 },
  catchLine: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: 1, borderStyle: 'dashed' },
  empty: { position: 'absolute', alignSelf: 'center', top: HEIGHT / 2 + 4 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 1 },
  trace: { position: 'absolute', height: 2 },
  ticks: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 48 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
