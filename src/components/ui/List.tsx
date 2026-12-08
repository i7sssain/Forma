import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { haptics } from '@/lib/haptics';
import { radius, spacing, useTheme } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

/** iOS inset-grouped section. */
export function Section({
  title, footer, children, style, right,
}: {
  title?: string;
  footer?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  right?: React.ReactNode;
}) {
  const theme = useTheme();
  const items = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <View style={[{ gap: spacing.sm }, style]}>
      {title || right ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs }}>
          {title ? (
            <Txt variant="footnote" color="textSecondary" weight="600" style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>
              {title}
            </Txt>
          ) : <View />}
          {right}
        </View>
      ) : null}
      <View style={{ backgroundColor: theme.surface, borderRadius: radius.lg, overflow: 'hidden' }}>
        {items.map((child, i) => (
          <View key={i}>
            {child}
            {i < items.length - 1 ? (
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.separator, marginStart: spacing.lg }} />
            ) : null}
          </View>
        ))}
      </View>
      {footer ? (
        <Txt variant="footnote" color="textSecondary" style={{ paddingHorizontal: spacing.xs }}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

export function Row({
  title, subtitle, value, icon, iconColor, onPress, chevron, destructive, right, testID, accessibilityLabel, onLongPress,
}: {
  title: string;
  subtitle?: string | null;
  value?: string | null;
  icon?: IconName;
  iconColor?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  right?: React.ReactNode;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const content = (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 48, gap: spacing.md }}>
      {icon ? (
        <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: iconColor ?? theme.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={16} color="#fff" />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="body" color={destructive ? 'danger' : 'text'} numberOfLines={2}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="footnote" color="textSecondary" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt variant="body" color="textSecondary" tabular numberOfLines={1} style={{ maxWidth: '45%' }}>
          {value}
        </Txt>
      ) : null}
      {right}
      {chevron ? <Icon name="chevronForward" size={14} color={theme.textTertiary} weight="semibold" /> : null}
    </View>
  );
  if (!onPress && !onLongPress) return <View testID={testID}>{content}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress ? () => { haptics.tap(); onPress(); } : undefined}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ backgroundColor: pressed ? theme.surfaceMuted : 'transparent' })}>
      {content}
    </Pressable>
  );
}
