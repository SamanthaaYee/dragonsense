import { File, Paths } from 'expo-file-system';

import type { WorkoutMetadata } from './workoutMetadata.ts';

export async function writeWorkoutMetadata(metadata: WorkoutMetadata): Promise<void> {
  const file = new File(Paths.document, 'workouts', metadata.workoutId, 'metadata.json');
  file.create({ overwrite: true, intermediates: true });
  await file.write(JSON.stringify(metadata, null, 2));
}
