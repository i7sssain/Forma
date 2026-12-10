import { useState } from 'react';
import { Pressable, TextInput, View, type TextInputProps, type StyleProp, type ViewStyle } from 'react-native';
import { parseNumber } from '@/lib/units';
import { haptics } from '@/lib/haptics';
import { isRTL } from '@/i18n';
import { radius, spacing, type as typeScale, useTheme } from '@/theme';
import { Txt } from './Txt';

export function TextField({ label, error, style, containerStyle, ...rest }: TextInputProps & { label?: string; error?: string | null; containerStyle?: StyleProp<ViewStyle> }) {
  {
    const theme = useTheme();
    return (
      <View style={[{ gap: spacing.xs }, containerStyle]}>
        {label ? <Txt variant="footnote" color="textSecondary" weight="600">{label}</Txt> : null}
        <TextInput
          placeholderTextColor={theme.textTertiary}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          {...rest}
          style={[
            typeScale.body,
            {
              minWidth: 0,
              color: theme.text,
              backgroundColor: theme.surfaceMuted,
              borderRadius: radius.md,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.md,
              borderWidth: error ? 1 : 0,
              borderColor: theme.danger,
              textAlign: isRTL() ? 'right' : 'left',
            },
            style,
          ]}
        />
        {error ? <Txt variant="footnote" color="danger">{error}</Txt> : null}
      </View>
    );
  }
}

/**
 * Numeric input that keeps the raw text while typing (so "82." is allowed) and reports
 * parsed values. Accepts Arabic-Indic digits and comma decimals.
 */
export function NumberField({
  label, value, onChange, unit, placeholder, min, max, decimals = 1, error, testID, compact, autoFocus, onSubmitEditing, selectTextOnFocus = true,
}: {
  label?: string;
  value: number | null;
  onChange: (v: number | null) => void;
  unit?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  decimals?: number;
  error?: string | null;
  testID?: string;
  compact?: boolean;
  autoFocus?: boolean;
  onSubmitEditing?: () => void;
  selectTextOnFocus?: boolean;
}) {
  const theme = useTheme();
  const [text, setText] = useState(value == null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  // Sync with outside changes without clobbering what is being typed ("82." stays "82.").
  if (value !== seen) {
    setSeen(value);
    if (parseNumber(text) !== value) setText(value == null ? '' : String(value));
  }
  const parsed = parseNumber(text);
  const outOfRange = parsed != null && ((min != null && parsed < min) || (max != null && parsed > max));
  return (
    <View style={{ gap: spacing.xs, flex: compact ? 1 : undefined, minWidth: 0 }}>
      {label ? <Txt variant="footnote" color="textSecondary" weight="600">{label}</Txt> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: theme.surfaceMuted,
          borderRadius: radius.md,
          paddingHorizontal: spacing.md,
          borderWidth: error || outOfRange ? 1 : 0,
          borderColor: theme.danger,
        }}>
        <TextInput
          testID={testID}
          accessibilityLabel={label ?? placeholder}
          value={text}
          autoFocus={autoFocus}
          selectTextOnFocus={selectTextOnFocus}
          onSubmitEditing={onSubmitEditing}
          onChangeText={(t) => {
            setText(t);
            const n = parseNumber(t);
            if (t.trim() === '') onChange(null);
            else if (n != null) onChange(decimals === 0 ? Math.round(n) : Number(n.toFixed(decimals)));
          }}
          keyboardType={decimals === 0 ? 'number-pad' : 'decimal-pad'}
          placeholder={placeholder}
          placeholderTextColor={theme.textTertiary}
          style={[typeScale.body, { flex: 1, minWidth: 0, color: theme.text, paddingVertical: compact ? spacing.sm : spacing.md, fontVariant: ['tabular-nums'], textAlign: isRTL() ? 'right' : 'left' }]}
        />
        {unit ? <Txt variant="callout" color="textSecondary">{unit}</Txt> : null}
      </View>
      {error ? <Txt variant="footnote" color="danger">{error}</Txt> : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options, value, onChange, testID,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <View testID={testID} accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: theme.surfaceMuted, borderRadius: radius.md, padding: 3 }}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              haptics.tap();
              onChange(o.value);
            }}
            style={{
              flex: 1,
              paddingVertical: 7,
              borderRadius: radius.sm + 1,
              alignItems: 'center',
              backgroundColor: active ? theme.surfaceElevated : 'transparent',
              ...(active && theme.scheme === 'light' ? { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } } : null),
            }}>
            <Txt variant="footnote" weight={active ? '600' : '500'} numberOfLines={1}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, selected, onPress, testID, color }: { label: string; selected?: boolean; onPress: () => void; testID?: string; color?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      aria-selected={!!selected}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => ({
        paddingHorizontal: spacing.md,
        paddingVertical: 7,
        borderRadius: radius.pill,
        backgroundColor: selected ? color ?? theme.primary : theme.surfaceMuted,
        opacity: pressed ? 0.75 : 1,
      })}>
      <Txt variant="footnote" weight="600" style={{ color: selected ? '#fff' : theme.text }}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function Toggle({ value, onChange, testID, accessibilityLabel }: { value: boolean; onChange: (v: boolean) => void; testID?: string; accessibilityLabel?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      onPress={() => {
        haptics.tap();
        onChange(!value);
      }}
      style={{ width: 51, height: 31, borderRadius: 16, padding: 2, backgroundColor: value ? theme.activity : theme.track, alignItems: value ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
      <View style={{ width: 27, height: 27, borderRadius: 14, backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } }} />
    </Pressable>
  );
}

/** − value + control for quick numeric adjustment. */
export function Stepper({ value, onChange, step = 1, min = 0, max = 9999, format, testID }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; format?: (v: number) => string; testID?: string }) {
  const theme = useTheme();
  const btn = (delta: number, label: string) => (
    <Pressable
      testID={testID ? `${testID}-${delta > 0 ? 'inc' : 'dec'}` : undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptics.tap();
        onChange(Math.min(max, Math.max(min, Math.round((value + delta) * 100) / 100)));
      }}
      style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.surfaceMuted, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Txt variant="title3" color="primary">{delta > 0 ? '+' : '−'}</Txt>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      {btn(-step, 'decrease')}
      <Txt variant="headline" tabular style={{ minWidth: 56, textAlign: 'center' }}>{format ? format(value) : value}</Txt>
      {btn(step, 'increase')}
    </View>
  );
}
