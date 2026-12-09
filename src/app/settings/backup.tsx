import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Card, Screen, Txt } from '@/components/ui';
import { backupNow, loadBackupInfo, parseBackup, pickBackupFile, restoreBackup, useBackupInfo, type ParsedBackup, type RestoreResult } from '@/features/backup';
import { shortDate } from '@/i18n';
import { haptics } from '@/lib/haptics';
import { spacing } from '@/theme';
import type { TableName } from '@/types/models';

/** Tables shown in the restore preview, with their label keys. */
const SUMMARY: [TableName, string][] = [
  ['food_entries', 'backup.counts.food'],
  ['workout_sessions', 'backup.counts.workouts'],
  ['body_measurements', 'backup.counts.body'],
  ['food_items', 'backup.counts.foods'],
  ['meals', 'backup.counts.meals'],
  ['workout_templates', 'backup.counts.templates'],
  ['water_entries', 'backup.counts.water'],
];

export default function BackupScreen() {
  const { t } = useTranslation();
  const last = useBackupInfo((s) => s.lastBackupAt);
  const [busy, setBusy] = useState<'backup' | 'pick' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ParsedBackup | null>(null);
  const [restored, setRestored] = useState<RestoreResult | null>(null);

  useEffect(() => {
    void loadBackupInfo();
  }, []);

  const doBackup = async () => {
    setError(null);
    setBusy('backup');
    try {
      if (await backupNow()) haptics.success();
    } catch {
      setError(t('errors.exportFailed'));
    } finally {
      setBusy(null);
    }
  };

  const pick = async () => {
    setError(null);
    setRestored(null);
    setBusy('pick');
    try {
      const text = await pickBackupFile();
      if (text == null) return;
      const parsed = parseBackup(text);
      if ('error' in parsed) setError(t(`backup.errors.${parsed.error}`));
      else setPicked(parsed);
    } catch {
      setError(t('backup.errors.unreadable'));
    } finally {
      setBusy(null);
    }
  };

  const restore = () => {
    if (!picked) return;
    setRestored(restoreBackup(picked));
    setPicked(null);
    haptics.success();
  };

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Card style={{ gap: spacing.md }}>
        <Txt variant="headline">{t('backup.backupTitle')}</Txt>
        <Txt variant="subhead" color="textSecondary" testID="last-backup">
          {last ? t('backup.lastBackup', { date: shortDate(last, true) }) : t('backup.never')}
        </Txt>
        <Txt variant="footnote" color="textSecondary">{t('backup.backupHint')}</Txt>
        <Button testID="backup-now" icon="download" title={busy === 'backup' ? t('common.working') : t('backup.backupNow')} loading={busy === 'backup'} onPress={doBackup} />
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Txt variant="headline">{t('backup.restoreTitle')}</Txt>
        <Txt variant="footnote" color="textSecondary">{t('backup.restoreHint')}</Txt>
        <Button testID="restore-pick" variant="secondary" icon="refresh" title={t('backup.chooseFile')} loading={busy === 'pick'} onPress={pick} />
      </Card>

      {error ? <Banner tone="danger" message={error} /> : null}

      {picked ? (
        <Card style={{ gap: spacing.sm }} testID="restore-preview">
          <Txt variant="headline">{picked.exportedAt ? t('backup.fileFrom', { date: shortDate(picked.exportedAt, true) }) : t('backup.fileUndated')}</Txt>
          {SUMMARY.filter(([table]) => picked.counts[table]).map(([table, key]) => (
            <View key={table} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt variant="subhead">{t(key)}</Txt>
              <Txt variant="subhead" tabular>{picked.counts[table]}</Txt>
            </View>
          ))}
          <Txt variant="footnote" color="textSecondary">{t('backup.mergeNote')}</Txt>
          <Button testID="restore-confirm" title={t('backup.restore')} onPress={restore} />
          <Button variant="plain" title={t('common.cancel')} onPress={() => setPicked(null)} />
        </Card>
      ) : null}

      {restored ? (
        <Banner tone="success" title={t('backup.restoredTitle')} message={t('backup.restoredMessage', { added: restored.added, updated: restored.updated, unchanged: restored.unchanged })} />
      ) : null}

      <Txt variant="caption" color="textTertiary">{t('backup.photosNote')}</Txt>
    </Screen>
  );
}
