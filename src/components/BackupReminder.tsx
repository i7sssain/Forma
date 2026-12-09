import { router } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { Banner, Button } from '@/components/ui';
import { BACKUP_REMINDER_DAYS, loadBackupInfo, useBackupInfo } from '@/features/backup';
import { useNow } from '@/lib/useNow';
import { useDb } from '@/store/db';
import { useSession } from '@/store/session';

/**
 * Data in on-device mode lives only on this phone. Once there is something worth keeping,
 * remind the user to save a backup file if they haven't in a week.
 */
export function BackupReminder() {
  const { t } = useTranslation();
  const local = useSession((s) => s.mode !== 'cloud');
  const info = useBackupInfo();
  const userId = useDb((s) => s.userId);
  const logged = useDb((s) =>
    [s.food_entries, s.workout_sessions, s.body_measurements].reduce((n, rows) => n + Object.values(rows).filter((r) => !r.deleted_at).length, 0),
  );

  const now = useNow(60_000);
  useEffect(() => {
    void loadBackupInfo();
  }, [userId]);

  if (!local || info.loadedFor !== userId) return null;
  if (logged < 10) return null;
  const days = info.lastBackupAt ? (now - Date.parse(info.lastBackupAt)) / 86_400_000 : Infinity;
  if (days < BACKUP_REMINDER_DAYS) return null;
  return (
    <Banner
      tone="warning"
      icon="download"
      title={t('backup.reminderTitle')}
      message={info.lastBackupAt ? t('backup.reminderOld', { count: Math.floor(days) }) : t('backup.reminderNever')}
      action={<Button testID="backup-reminder" size="sm" full={false} variant="tinted" title={t('backup.backupNow')} onPress={() => router.push('/settings/backup')} />}
    />
  );
}
