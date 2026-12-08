import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Banner, Button, Row, Screen, Section, Toggle, Txt } from '@/components/ui';
import { healthAvailable, refreshFromHealth, requestHealthPermissions } from '@/features/health';
import { saveProfile, useProfile } from '@/features/profile';
import { notify } from '@/lib/dialogs';
import type { HealthPrefs } from '@/types/models';

export default function HealthSettings() {
  const { t } = useTranslation();
  const p = useProfile();
  const prefs = p.health_prefs ?? {};
  const available = healthAvailable();
  const [busy, setBusy] = useState(false);

  async function set(patch: HealthPrefs) {
    const next = { ...prefs, ...patch };
    saveProfile({ health_prefs: patch });
    if (next.enabled) {
      try {
        await requestHealthPermissions(next);
        await refreshFromHealth();
      } catch {
        notify(t('health.permissionError'));
      }
    }
  }

  const item = (key: keyof HealthPrefs, label: string, hint: string) => (
    <Row key={key} title={label} subtitle={hint} right={<Toggle value={!!prefs[key]} onChange={(v) => set({ [key]: v })} accessibilityLabel={label} />} />
  );

  return (
    <Screen>
      <Txt variant="subhead" color="textSecondary">{t('health.intro')}</Txt>
      {!available ? <Banner tone="info" message={t('health.unavailable')} /> : null}
      <Section footer={t('health.permissionFooter')}>
        <Row title={t('health.enable')} right={<Toggle testID="health-enable" value={!!prefs.enabled} onChange={(v) => set({ enabled: v })} accessibilityLabel={t('health.enable')} />} />
      </Section>
      {prefs.enabled ? (
        <>
          <Section title={t('health.read')}>
            {item('read_weight', t('health.readWeight'), t('health.readWeightHint'))}
            {item('read_steps', t('activity.steps'), t('health.readStepsHint'))}
            {item('read_active_energy', t('health.activeEnergy'), t('health.activeEnergyHint'))}
            {item('read_workouts', t('health.workouts'), t('health.readWorkoutsHint'))}
          </Section>
          <Section title={t('health.write')}>
            {item('write_workouts', t('health.workouts'), t('health.writeWorkoutsHint'))}
            {item('write_weight', t('health.readWeight'), t('health.writeWeightHint'))}
          </Section>
          <Button
            variant="secondary"
            icon="sync"
            title={t('health.syncNow')}
            loading={busy}
            disabled={!available}
            onPress={async () => {
              setBusy(true);
              await refreshFromHealth();
              setBusy(false);
            }}
          />
          <Txt variant="caption" color="textTertiary">{t('health.duplicatesNote')}</Txt>
        </>
      ) : null}
    </Screen>
  );
}
