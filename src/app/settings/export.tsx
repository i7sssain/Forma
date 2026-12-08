import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Row, Screen, Section, Txt } from '@/components/ui';
import { exportAndShare, type ExportKind } from '@/features/exportData';
import { notify } from '@/lib/dialogs';
import { useTheme } from '@/theme';

export default function ExportData() {
  const { t } = useTranslation();
  const theme = useTheme();
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const run = async (k: ExportKind) => {
    setBusy(k);
    try {
      await exportAndShare(k);
    } catch {
      notify(t('errors.exportFailed'));
    } finally {
      setBusy(null);
    }
  };
  const row = (k: ExportKind, icon: 'food' | 'workouts' | 'scale' | 'water' | 'download', color: string) => (
    <Row key={k} testID={`export-${k}`} icon={icon} iconColor={color} title={t(`export.${k}`)} subtitle={busy === k ? t('common.working') : t(`export.${k}Hint`)} onPress={() => run(k)} chevron />
  );
  return (
    <Screen>
      <Txt variant="subhead" color="textSecondary">{t('export.intro')}</Txt>
      <Section title={t('export.csv')}>
        {row('food', 'food', theme.primary)}
        {row('workouts', 'workouts', theme.strength)}
        {row('body', 'scale', theme.activity)}
        {row('water', 'water', theme.water)}
      </Section>
      <Section title={t('export.full')} footer={t('export.fullFooter')}>
        {row('backup', 'download', theme.textSecondary)}
      </Section>
    </Screen>
  );
}
