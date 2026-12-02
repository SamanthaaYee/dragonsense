import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

export function TrainingScreen({ title, children, scrollRef, contentStyle }: {
  title?: string; children: ReactNode; scrollRef?: Ref<ComponentRef<typeof ScrollView>>; contentStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={[styles.content, contentStyle]}>
          {title && <ThemedText accessibilityRole="header" type="subtitle">{title}</ThemedText>}
          {children}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <ThemedView type="backgroundElement" style={styles.panel}>{children}</ThemedView>;
}

export function Action({ children, label, onPress, disabled = false, primary = false, selected }: {
  children: string;
  label?: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  selected?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? children}
      accessibilityState={{ disabled, selected }} onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.action, {
        backgroundColor: primary || selected ? theme.accent : theme.backgroundSelected,
        opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
      }]}>
      <ThemedText type="smallBold" themeColor={primary || selected ? 'onAccent' : 'text'} style={styles.actionText}>
        {children}
      </ThemedText>
    </Pressable>
  );
}

export function Feedback({ children, error = false }: { children: string; error?: boolean }) {
  if (!children) return null;
  return (
    <ThemedText accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
      type="small" themeColor={error ? 'error' : 'textSecondary'}>
      {children}
    </ThemedText>
  );
}

export function Reading({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.reading}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.readingLabel}>{label}</ThemedText>
      <ThemedText type="smallBold" style={styles.number}>{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  safeArea: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  content: { padding: Spacing.four, paddingBottom: BottomTabInset + Spacing.five, gap: Spacing.three },
  panel: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  action: { minHeight: 48, paddingHorizontal: Spacing.two, paddingVertical: Spacing.two,
    borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  actionText: { textAlign: 'center' },
  reading: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  readingLabel: { flexShrink: 1 },
  number: { flexShrink: 0, maxWidth: '52%', textAlign: 'right', fontVariant: ['tabular-nums'] },
});
