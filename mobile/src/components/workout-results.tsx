import type { RelaySummary } from '@/sessions/relaySummary';
import type { SavedSession } from '@/sessions/storage';
import { formatDuration } from '@/workouts/plan';

import { PostWorkoutCard } from './post-workout-card';
import { ThemedText } from './themed-text';
import { Feedback, Panel, Reading } from './training-ui';

function measurement(value: number | undefined, unit: string, decimals = 0) {
  return value === undefined ? '—' : `${value.toFixed(decimals)} ${unit}`;
}

export function WorkoutResults({ summary, workout }: { summary: RelaySummary; workout?: SavedSession['workout'] }) {
  const { peak, targetCount, targetsReached } = summary;
  return (
    <>
      <PostWorkoutCard subtitle={workout?.name ?? 'Monitor recording'}
        highlight={{
          label: 'Highest reported stroke peak',
          value: measurement(peak && peak.left + peak.right, 'lbf', 1),
          detail: peak ? `Left ${peak.left.toFixed(1)} lbf · Right ${peak.right.toFixed(1)} lbf at that stroke peak` :
            'No complete stroke peak was reported.',
        }}
        metrics={[
          { label: 'Avg. left foot load', value: measurement(summary.left, 'lbf', 1) },
          { label: 'Avg. right foot load', value: measurement(summary.right, 'lbf', 1) },
          { label: 'Stroke peaks recorded', value: String(summary.peakCount) },
          { label: 'Paired force coverage', value: measurement(summary.forceTime, 's', 1) },
        ]}
        caption={summary.forceSamples ? `${summary.forceSamples} foot force samples` : undefined}
        footer="Catch timing and reference scores require synchronized Hall and foot-force data."
      />
      <Panel>
        <ThemedText accessibilityRole="header" type="smallBold">Paddling workout summary</ThemedText>
        {workout && <Feedback>{workout.end === 'interrupted' ? 'Partial recording. Telemetry stopped before the monitor confirmed the workout ended.' : 'Saved automatically when the monitor stopped.'}</Feedback>}
        {targetCount > 0 && <Reading label="Estimated targets reached" value={`${targetsReached} / ${targetCount}`} />}
        <Reading label="Elapsed" value={formatDuration(Math.round(summary.elapsed))} />
        <Reading label="Distance" value={measurement(summary.distance, 'm', 1)} />
        <Reading label="Overall split" value={summary.pace === undefined ? '—' : `${formatDuration(Math.round(summary.pace))} / 500 m`} />
        <Reading label="Average stroke rate" value={measurement(summary.spm, 'spm', 1)} />
        <Reading label="Average power" value={measurement(summary.watts, 'W')} />
        <Feedback>{targetCount ? 'Stroke rate and power use recorded samples during estimated work intervals.' :
          'Stroke rate and power use samples recorded while the monitor was running.'}</Feedback>
      </Panel>
    </>
  );
}
