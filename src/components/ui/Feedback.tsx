import { ActivityIndicator, View } from 'react-native';
import { radius, spacing, useTheme } from '@/theme';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

export function EmptyState({ icon, title, message, actionLabel, onAction, testID }: { icon: IconName; title: string; message?: string; actionLabel?: string; onAction?: () => void; testID?: string }) {
  const theme = useTheme();
  return (
    <View testID={testID} style={{ alignItems: 'center', paddingVertical: spacing.xxxl, paddingHorizontal: spacing.xl, gap: spacing.md }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={28} color={theme.primary} />
      </View>
      <Txt variant="headline" align="center">{title}</Txt>
      {message ? <Txt variant="subhead" color="textSecondary" align="center">{message}</Txt> : null}
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} full={false} size="md" /> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  const theme = useTheme();
  return (
    <View style={{ padding: spacing.xxl, alignItems: 'center', gap: spacing.md }} accessibilityRole="progressbar">
      <ActivityIndicator color={theme.primary} />
      {label ? <Txt variant="footnote" color="textSecondary">{label}</Txt> : null}
    </View>
  );
}

export function Banner({ tone = 'info', title, message, icon, action }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: string; message: string; icon?: IconName; action?: React.ReactNode }) {
  const theme = useTheme();
  const color = { info: theme.protein, warning: theme.warning, danger: theme.danger, success: theme.success }[tone];
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: color + '1A', alignItems: 'flex-start' }}>
      <Icon name={icon ?? (tone === 'info' ? 'info' : tone === 'success' ? 'checkCircle' : 'warning')} size={18} color={color} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? <Txt variant="subhead" weight="600">{title}</Txt> : null}
        <Txt variant="footnote" color="textSecondary">{message}</Txt>
        {action}
      </View>
    </View>
  );
}

/** Data provenance badge: verified database / community database / user-created / estimated. */
export function SourceBadge({ source, verified, estimated, label }: { source: string; verified?: boolean; estimated?: boolean; label: string }) {
  const theme = useTheme();
  const color = estimated ? theme.warning : verified ? theme.success : source === 'open_food_facts' ? theme.protein : theme.textSecondary;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.sm, backgroundColor: color + '1F', alignSelf: 'flex-start' }}>
      {verified && !estimated ? <Icon name="verified" size={11} color={color} /> : null}
      <Txt variant="caption2" style={{ color }}>{label}</Txt>
    </View>
  );
}
