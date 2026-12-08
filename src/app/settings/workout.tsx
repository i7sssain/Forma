import { useTranslation } from 'react-i18next';
import { Chip, Row, Screen, Section, Toggle } from '@/components/ui';
import { saveProfile, useProfile } from '@/features/profile';
import { View } from 'react-native';
import { spacing } from '@/theme';
import { formatDuration } from '@/lib/dates';

export default function WorkoutPrefs() {
  const { t } = useTranslation();
  const p = useProfile();
  const prefs = p.workout_prefs ?? {};
  const rest = prefs.default_rest_seconds ?? 90;
  return (
    <Screen>
      <Section title={t('settings.defaultRest')} footer={t('settings.defaultRestFooter')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.lg }}>
          {[0, 30, 60, 90, 120, 150, 180, 240, 300].map((s) => (
            <Chip key={s} label={s === 0 ? t('common.off') : formatDuration(s)} selected={rest === s} onPress={() => saveProfile({ workout_prefs: { default_rest_seconds: s } })} />
          ))}
        </View>
      </Section>
      <Section title={t('settings.duringWorkout')}>
        <Row title={t('settings.showPrevious')} subtitle={t('settings.showPreviousHint')} right={<Toggle value={prefs.show_previous !== false} onChange={(v) => saveProfile({ workout_prefs: { show_previous: v } })} />} />
      </Section>
      <Section title={t('settings.plateIncrement')} footer={t('settings.plateIncrementFooter')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, padding: spacing.lg }}>
          {[0.5, 1, 1.25, 2.5, 5].map((v) => (
            <Chip key={v} label={`${v} ${t('units.kg')}`} selected={(prefs.plate_increment_kg ?? 2.5) === v} onPress={() => saveProfile({ workout_prefs: { plate_increment_kg: v } })} />
          ))}
        </View>
      </Section>
    </Screen>
  );
}
