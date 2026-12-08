import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Banner, Button, Row, Screen, Section, Txt } from '@/components/ui';
import { formatDateLabel } from '@/i18n';
import { confirm, notify } from '@/lib/dialogs';
import { useDb } from '@/store/db';
import { cloudAvailable, deleteAccount, signOut, useSession } from '@/store/session';
import { syncNow, useSyncStatus } from '@/store/sync';

export default function Account() {
  const { t } = useTranslation();
  const { mode, email } = useSession();
  const sync = useSyncStatus();
  const pending = useDb((s) => Object.keys(s.outbox).length);
  const rejected = useDb((s) => s.rejected);
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Section title={t('settings.account')}>
        <Row title={t('auth.email')} value={mode === 'cloud' ? email : t('sync.localAccount')} />
        <Row title={t('sync.status')} value={mode === 'local' ? t('sync.local') : t(`sync.states.${sync.state}`)} />
        {mode === 'cloud' ? <Row title={t('sync.pendingChanges')} value={String(pending)} /> : null}
        {sync.lastSyncedAt ? <Row title={t('sync.lastSynced')} value={formatDateLabel(new Date(sync.lastSyncedAt), { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })} /> : null}
      </Section>
      {sync.error ? <Banner tone="warning" message={t('sync.errorDetail', { error: sync.error })} /> : null}
      {Object.keys(rejected).length ? <Banner tone="danger" message={t('sync.rejected', { count: Object.keys(rejected).length })} /> : null}
      {mode === 'cloud' ? (
        <Button testID="sync-now" variant="secondary" icon="sync" title={t('sync.syncNow')} loading={busy} onPress={async () => { setBusy(true); await syncNow(); setBusy(false); }} />
      ) : cloudAvailable ? (
        <>
          <Banner tone="info" message={t('sync.localExplain')} />
          <Button testID="upgrade-account" title={t('sync.createToBackup')} onPress={() => router.push('/sign-in-upgrade')} />
        </>
      ) : (
        <Banner tone="info" message={t('sync.cloudNotConfigured')} />
      )}
      <Section>
        <Row
          testID="sign-out"
          title={mode === 'cloud' ? t('auth.signOut') : t('auth.leaveLocal')}
          destructive
          onPress={async () => {
            const msg = mode === 'cloud' ? t('auth.signOutConfirm') : t('auth.leaveLocalConfirm');
            if (await confirm(mode === 'cloud' ? t('auth.signOut') : t('auth.leaveLocal'), msg, t('common.continue'))) await signOut();
          }}
        />
        <Row
          testID="delete-account"
          title={mode === 'cloud' ? t('auth.deleteAccount') : t('auth.deleteLocalData')}
          destructive
          onPress={async () => {
            if (!(await confirm(t('auth.deleteAccount'), t('auth.deleteConfirm'), t('common.delete')))) return;
            try {
              await deleteAccount();
            } catch {
              notify(t('errors.deleteFailed'));
            }
          }}
        />
      </Section>
      <Txt variant="caption" color="textTertiary">{t('sync.howItWorks')}</Txt>
    </Screen>
  );
}
