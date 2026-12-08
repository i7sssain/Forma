import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Chip, NumberField, Screen, Segmented, TextField, Txt } from '@/components/ui';
import { saveProfile, useProfile } from '@/features/profile';
import { isValidDateKey } from '@/lib/dates';
import { cmToDisplay, displayToCm, displayToKg, kgToDisplay, round } from '@/lib/units';
import { spacing } from '@/theme';
import type { ActivityLevel, FitnessGoal, Sex } from '@/types/models';

export default function PersonalInfo() {
  const { t } = useTranslation();
  const p = useProfile();
  const [name, setName] = useState(p.display_name ?? '');
  const [sex, setSex] = useState<Sex | null>(p.sex);
  const [birth, setBirth] = useState(p.birth_date ?? '');
  const [height, setHeight] = useState<number | null>(p.height_cm != null ? round(cmToDisplay(p.height_cm, p.unit_length), 1) : null);
  const [target, setTarget] = useState<number | null>(p.target_weight_kg != null ? round(kgToDisplay(p.target_weight_kg, p.unit_weight), 1) : null);
  const [goal, setGoal] = useState<FitnessGoal | null>(p.goal);
  const [activity, setActivity] = useState<ActivityLevel | null>(p.activity_level);
  const [days, setDays] = useState(p.weekly_training_days ?? 3);
  const [saved, setSaved] = useState(false);
  const birthOk = birth === '' || isValidDateKey(birth);
  const heightCm = height != null ? displayToCm(height, p.unit_length) : null;
  const heightOk = heightCm == null || (heightCm >= 100 && heightCm <= 250);
  return (
    <Screen keyboard>
      <TextField label={t('onboarding.nameLabel')} value={name} onChangeText={setName} maxLength={80} />
      <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.sex')}</Txt>
      <Segmented value={sex ?? ('' as Sex)} onChange={setSex} options={[{ value: 'male', label: t('profile.male') }, { value: 'female', label: t('profile.female') }]} />
      <TextField label={t('profile.birthDateIso')} value={birth} onChangeText={setBirth} placeholder="1990-05-21" autoCapitalize="none" error={birthOk ? null : t('errors.invalidDate')} />
      <NumberField label={t('profile.height')} unit={t(`units.${p.unit_length}`)} value={height} onChange={setHeight} error={heightOk ? null : t('errors.outOfRange')} />
      <NumberField label={t('profile.targetWeight')} unit={t(`units.${p.unit_weight}`)} value={target} onChange={setTarget} />
      <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.goal')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {(['fat_loss', 'muscle_gain', 'recomposition', 'maintenance'] as FitnessGoal[]).map((g) => <Chip key={g} label={t(`goals.types.${g}`)} selected={goal === g} onPress={() => setGoal(g)} />)}
      </View>
      <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.activityLevel')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {(['sedentary', 'light', 'moderate', 'very', 'extra'] as ActivityLevel[]).map((a) => <Chip key={a} label={t(`activityLevels.${a}`)} selected={activity === a} onPress={() => setActivity(a)} />)}
      </View>
      <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.trainingDays')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((d) => <Chip key={d} label={String(d)} selected={days === d} onPress={() => setDays(d)} />)}
      </View>
      {saved ? <Banner tone="info" message={t('profile.savedTargetsUnchanged')} action={<Button size="sm" full={false} variant="plain" title={t('goals.recalculate')} onPress={() => router.push('/settings/goals')} />} /> : null}
      <Button
        testID="personal-save"
        title={t('common.save')}
        disabled={!birthOk || !heightOk}
        onPress={() => {
          saveProfile({
            display_name: name.trim() || null, sex, birth_date: birth || null, height_cm: heightCm != null ? round(heightCm, 1) : null,
            target_weight_kg: target != null ? round(displayToKg(target, p.unit_weight), 2) : null, goal, activity_level: activity, weekly_training_days: days,
          });
          setSaved(true);
        }}
      />
    </Screen>
  );
}
