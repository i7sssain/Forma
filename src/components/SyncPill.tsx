import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Icon, Txt } from '@/components/ui';
import { useDb } from '@/store/db';
import { useSession } from '@/store/session';
import { useSyncStatus } from '@/store/sync';
import { radius, spacing, useTheme } from '@/theme';

/** Small status indicator: synced / syncing / offline (changes saved on device) / local-only. */
export function SyncPill() {
  const { t } = useTranslation();
  const theme = useTheme();
  const mode = useSession((s) => s.mode);
  const state = useSyncStatus((s) => s.state);
  const pending = useDb((s) => Object.keys(s.outbox).length);
  let label: string;
  let color = theme.textSecondary;
  if (mode === 'local') label = t('sync.local');
  else if (state === 'syncing') label = t('sync.syncing');
  else if (state === 'offline') { label = t('sync.offline', { count: pending }); color = theme.warning; }
  else if (state === 'error') { label = t('sync.error'); color = theme.danger; }
  else if (pending > 0) label = t('sync.pending', { count: pending });
  else { label = t('sync.synced'); color = theme.success; }
  return (
    <Pressable testID="sync-pill" accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/settings/account')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: theme.surface }}>
        <Icon name={mode === 'local' ? 'shield' : 'cloud'} size={12} color={color} />
        <Txt variant="caption2" style={{ color }}>{label}</Txt>
      </View>
    </Pressable>
  );
}
