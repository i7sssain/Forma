import { useTranslation } from 'react-i18next';
import { Row, Screen, Section, Toggle, Txt } from '@/components/ui';
import { saveProfile, useProfile } from '@/features/profile';
import { useSession } from '@/store/session';

export default function Privacy() {
  const { t } = useTranslation();
  const p = useProfile();
  const mode = useSession((s) => s.mode);
  return (
    <Screen>
      <Section title={t('progress.photos')} footer={t('privacy.photosFooter')}>
        <Row title={t('privacy.backupPhotos')} subtitle={mode === 'local' ? t('privacy.requiresAccount') : undefined} right={<Toggle value={p.privacy_prefs?.sync_photos !== false} onChange={(v) => saveProfile({ privacy_prefs: { sync_photos: v } })} />} />
      </Section>
      <Section title={t('privacy.yourData')}>
        <Txt variant="subhead" color="textSecondary" style={{ padding: 16 }}>{t('privacy.explain')}</Txt>
      </Section>
      <Section title={t('privacy.thirdParties')}>
        <Txt variant="subhead" color="textSecondary" style={{ padding: 16 }}>{t('privacy.thirdPartiesExplain')}</Txt>
      </Section>
    </Screen>
  );
}
