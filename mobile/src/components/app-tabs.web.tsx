import { Tabs, TabList, TabTrigger, TabSlot } from 'expo-router/ui';
import { StyleSheet } from 'react-native';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

export default function AppTabs() {
  return (
    <ThemedView style={styles.layout}>
      <Tabs style={styles.layout}>
        <TabList style={styles.nav}>
          <TabTrigger name="sessions" href="/"><ThemedText type="smallBold">Sessions</ThemedText></TabTrigger>
          <TabTrigger name="workouts" href="/workouts"><ThemedText type="smallBold">Workouts</ThemedText></TabTrigger>
          <TabTrigger name="live" href="/live"><ThemedText type="smallBold">Live</ThemedText></TabTrigger>
        </TabList>
        <TabSlot style={styles.layout} />
      </Tabs>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  layout: { flex: 1 },
  nav: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: Spacing.three,
    flexDirection: 'row', gap: Spacing.four },
});
