import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing, useTheme } from '@/theme';

/**
 * Scrollable screen body. Works with native large-title headers via
 * contentInsetAdjustmentBehavior="automatic".
 */
export function Screen({ children, refreshing, onRefresh, padded = true, keyboard, contentContainerStyle, bottomInset = 0, ...rest }: ScrollViewProps & { children: React.ReactNode; refreshing?: boolean; onRefresh?: () => void; padded?: boolean; keyboard?: boolean; bottomInset?: number }) {
  {
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const body = (
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.textSecondary} /> : undefined}
        contentContainerStyle={[
          { padding: padded ? spacing.lg : 0, gap: spacing.lg, paddingBottom: insets.bottom + spacing.xxxl + bottomInset },
          contentContainerStyle,
        ]}
        {...rest}>
        {children}
      </ScrollView>
    );
    if (!keyboard) return body;
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
      </KeyboardAvoidingView>
    );
  }
}

export function Footer({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.lg), backgroundColor: theme.background, gap: spacing.sm }}>
      {children}
    </View>
  );
}
