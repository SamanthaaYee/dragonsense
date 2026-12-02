import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { documentsFolder, readWeb, writeFile, writeWeb } from '../sessions/localFiles';
import type { Plan } from './plan';

const NAME = 'workouts.json';

export async function readPlans(): Promise<Plan[]> {
  if (Platform.OS === 'web') return readWeb<Plan[]>(NAME, []);
  const file = new File(documentsFolder('Workouts'), NAME);
  return file.exists ? JSON.parse(await file.text()) as Plan[] : [];
}

export async function savePlan(plan: Plan): Promise<Plan[]> {
  const saved = await readPlans();
  const plans = [plan, ...saved.filter(({ id }) => id !== plan.id)];
  if (Platform.OS === 'web') writeWeb(NAME, plans);
  else await writeFile(documentsFolder('Workouts'), NAME, JSON.stringify(plans));
  return plans;
}
