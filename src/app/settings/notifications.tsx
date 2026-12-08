import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { Banner, Row, Screen, Section, TextField, Toggle } from '@/components/ui';
import { ensureNotificationPermission, rescheduleReminders } from '@/features/notifications';
import { saveProfile, useProfile } from '@/features/profile';
import { MEALS, type NotificationPrefs } from '@/types/models';

const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

export default function NotificationSettings() {
  const { t } = useTranslation();
  const p = useProfile();
  const prefs = p.notification_prefs ?? {};
  const [denied, setDenied] = useState(false);
  const [times, setTimes] = useState<Record<string, string>>({ ...(prefs.meal_times ?? {}), weigh: prefs.weigh_in_time ?? '07:30' });

  async function update(patch: NotificationPrefs) {
    const next = { ...prefs, ...patch };
    const turningOn = Object.entries(patch).some(([, v]) => v === true);
    if (turningOn && !(await ensureNotificationPermission())) {
      setDenied(true);
      return;
    }
    saveProfile({ notification_prefs: patch });
    await rescheduleReminders(next).catch(() => undefined);
  }

  const timeField = (key: string, label: string, onValid: (v: string) => void) => (
    <TextField
      key={key}
      label={label}
      value={times[key] ?? ''}
      placeholder="08:30"
      keyboardType="numbers-and-punctuation"
      error={times[key] && !TIME_RE.test(times[key]) ? t('errors.invalidTime') : null}
      onChangeText={(v) => {
        setTimes({ ...times, [key]: v });
        if (TIME_RE.test(v)) onValid(v.padStart(5, '0'));
      }}
    />
  );

  return (
    <Screen keyboard>
      {Platform.OS === 'web' ? <Banner tone="info" message={t('settings.notificationsDeviceOnly')} /> : null}
      {denied ? <Banner tone="warning" message={t('settings.notificationsDenied')} /> : null}
      <Section title={t('settings.reminders')}>
        <Row title={t('settings.mealReminders')} right={<Toggle value={!!prefs.meal_reminders} onChange={(v) => update({ meal_reminders: v })} />} />
        <Row title={t('settings.waterReminders')} subtitle={t('settings.waterRemindersHint')} right={<Toggle value={!!prefs.water_reminders} onChange={(v) => update({ water_reminders: v })} />} />
        <Row title={t('settings.weighInReminder')} right={<Toggle value={!!prefs.weigh_in_reminder} onChange={(v) => update({ weigh_in_reminder: v })} />} />
        <Row title={t('settings.restTimerAlerts')} subtitle={t('settings.restTimerAlertsHint')} right={<Toggle value={prefs.rest_timer_alerts !== false} onChange={(v) => update({ rest_timer_alerts: v })} />} />
      </Section>
      {prefs.meal_reminders ? (
        <Section title={t('settings.mealTimes')}>
          {MEALS.map((m) => timeField(m, t(`meals.${m}`), (v) => update({ meal_times: { ...(prefs.meal_times ?? {}), [m]: v } })))}
        </Section>
      ) : null}
      {prefs.weigh_in_reminder ? <Section title={t('settings.weighInTime')}>{timeField('weigh', t('settings.weighInTime'), (v) => update({ weigh_in_time: v }))}</Section> : null}
    </Screen>
  );
}
