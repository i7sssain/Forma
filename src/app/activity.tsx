import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useDayLabel } from '@/components/DayPicker';
import { Banner, Button, Footer, NumberField, Screen, Txt } from '@/components/ui';
import { setDailyActivity, useDailyActivity } from '@/features/body';
import { healthAvailable, refreshFromHealth } from '@/features/health';
import { useProfile } from '@/features/profile';
import { haptics } from '@/lib/haptics';
import { useSelectedDate } from '@/store/ui';
import { spacing } from '@/theme';

/** Steps, active energy and exercise minutes for a day: from Apple Health, or entered manually. */
export default function Activity() {
  const { t } = useTranslation();
  const profile = useProfile();
  const date = useSelectedDate((s) => s.date);
  const label = useDayLabel(date);
  const current = useDailyActivity(date);
  const [steps, setSteps] = useState<number | null>(current?.steps ?? null);
  const [energy, setEnergy] = useState<number | null>(current?.active_energy_kcal ?? null);
  const [minutes, setMinutes] = useState<number | null>(current?.exercise_minutes ?? null);
  const [refreshing, setRefreshing] = useState(false);
  const fromHealth = current?.source === 'healthkit';
  const healthOn = healthAvailable() && profile.health_prefs.enabled;

  return (
    <>
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
        <Txt variant="title3">{label}</Txt>
        {fromHealth ? <Banner tone="info" icon="heart" message={t('activity.fromHealth')} /> : null}
        <NumberField testID="steps-input" label={t('activity.steps')} value={steps} onChange={setSteps} decimals={0} min={0} max={200000} />
        <NumberField label={t('activity.activeEnergy')} value={energy} onChange={setEnergy} decimals={0} min={0} max={10000} unit={t('units.kcal')} />
        <NumberField label={t('activity.exerciseMinutes')} value={minutes} onChange={setMinutes} decimals={0} min={0} max={1440} unit={t('units.min')} />
        <Txt variant="caption" color="textTertiary">{profile.add_exercise_calories ? t('activity.addedToBudget') : t('activity.notAddedToBudget')}</Txt>
        {healthOn ? (
          <View>
            <Button
              variant="secondary"
              icon="refresh"
              loading={refreshing}
              title={t('activity.refreshFromHealth')}
              onPress={async () => {
                setRefreshing(true);
                await refreshFromHealth([date]);
                setRefreshing(false);
                router.back();
              }}
            />
          </View>
        ) : (
          <Txt variant="caption" color="textTertiary">{t('activity.healthHint')}</Txt>
        )}
      </Screen>
      <Footer>
        <Button
          testID="save-activity"
          title={t('common.save')}
          onPress={() => {
            setDailyActivity(date, { steps, active_energy_kcal: energy, exercise_minutes: minutes, source: 'manual' });
            haptics.success();
            router.back();
          }}
        />
      </Footer>
    </>
  );
}
