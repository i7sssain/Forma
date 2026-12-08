import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { haptics } from '@/lib/haptics';
import { radius, spacing, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

type Variant = 'primary' | 'secondary' | 'plain' | 'destructive' | 'tinted';

export function Button({
  title, onPress, variant = 'primary', icon, loading, disabled, size = 'lg', style, testID, accessibilityLabel, full = true,
}: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  full?: boolean;
}) {
  const theme = useTheme();
  const bg: Record<Variant, string> = {
    primary: theme.primary,
    secondary: theme.surfaceMuted,
    plain: 'transparent',
    destructive: theme.dangerSoft,
    tinted: theme.primarySoft,
  };
  const fg: Record<Variant, string> = {
    primary: theme.primaryText,
    secondary: theme.text,
    plain: theme.primary,
    destructive: theme.danger,
    tinted: theme.primary,
  };
  const height = size === 'lg' ? 52 : size === 'md' ? 44 : 34;
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={() => {
        haptics.light();
        onPress();
      }}
      style={({ pressed }) => [
        {
          height,
          borderRadius: size === 'sm' ? radius.pill : radius.md,
          backgroundColor: bg[variant],
          paddingHorizontal: size === 'sm' ? spacing.md : spacing.lg,
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: full ? 'stretch' : 'flex-start',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg[variant]} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {icon ? <Icon name={icon} size={size === 'sm' ? 14 : 17} color={fg[variant]} weight="semibold" /> : null}
          <Txt variant={size === 'sm' ? 'footnote' : 'headline'} weight="600" style={{ color: fg[variant] }}>
            {title}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon, onPress, color, size = 20, accessibilityLabel, testID, background,
}: {
  icon: IconName;
  onPress: () => void;
  color?: string;
  size?: number;
  accessibilityLabel: string;
  testID?: string;
  background?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => ({
        width: size + 16,
        height: size + 16,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: background ?? 'transparent',
        opacity: pressed ? 0.6 : 1,
      })}>
      <Icon name={icon} size={size} color={color ?? theme.primary} weight="semibold" />
    </Pressable>
  );
}
