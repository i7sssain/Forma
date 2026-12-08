import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GoalBreakdown } from '@/components/GoalBreakdown';
import { Banner, Button, Card, Chip, NumberField, ProgressBar, Screen, Segmented, TextField, Txt } from '@/components/ui';
import { addMeasurement } from '@/features/body';
import { setNutritionGoal } from '@/features/nutrition';
import { saveProfile, useProfile } from '@/features/profile';
import { ageFromBirthDate, isValidDateKey, today } from '@/lib/dates';
import { calculateTargets, DEFAULT_PACE, type GoalInputs } from '@/lib/goals';
import { displayToCm, displayToKg, kgToDisplay } from '@/lib/units';
import { spacing, useTheme } from '@/theme';
import type { ActivityLevel, FitnessGoal, Sex } from '@/types/models';

const GOALS: FitnessGoal[] = ['fat_loss', 'muscle_gain', 'recomposition', 'maintenance'];
const ACTIVITY: ActivityLevel[] = ['sedentary', 'light', 'moderate', 'very', 'extra'];
const STEPS = 5;

export default function Onboarding() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile.display_name ?? '');
  const [sex, setSex] = useState<Sex | null>(profile.sex);
  const [dob, setDob] = useState({ y: null as number | null, m: null as number | null, d: null as number | null });
  const [unitW, setUnitW] = useState<'kg' | 'lb'>(profile.unit_weight);
  const [unitL, setUnitL] = useState<'cm' | 'in'>(profile.unit_length);
  const [height, setHeight] = useState<number | null>(null);
  const [weight, setWeight] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [goal, setGoal] = useState<FitnessGoal | null>(null);
  const [pace, setPace] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityLevel | null>(null);
  const [days, setDays] = useState<number>(3);
  const [custom, setCustom] = useState<{ calories: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null } | null>(null);

  const birthDate = dob.y && dob.m && dob.d ? `${dob.y}-${String(dob.m).padStart(2, '0')}-${String(dob.d).padStart(2, '0')}` : null;
  const age = birthDate && isValidDateKey(birthDate) ? ageFromBirthDate(birthDate) : null;
  const heightCm = height != null ? displayToCm(height, unitL) : null;
  const weightKg = weight != null ? displayToKg(weight, unitW) : null;
  const targetKg = target != null ? displayToKg(target, unitW) : null;
  const paceKg = pace ?? (goal ? DEFAULT_PACE[goal] : 0);

  const valid = [
    true,
    !!sex && age != null && age >= 13 && age <= 100,
    heightCm != null && heightCm >= 100 && heightCm <= 250 && weightKg != null && weightKg >= 30 && weightKg <= 300 && (targetKg == null || (targetKg >= 30 && targetKg <= 300)),
    !!goal,
    !!activity,
  ];

  const result = useMemo(() => {
    if (!sex || age == null || !heightCm || !weightKg || !goal || !activity) return null;
    const inputs: GoalInputs = { sex, age, heightCm, weightKg, targetWeightKg: targetKg, activity, goal, paceKgPerWeek: paceKg };
    return calculateTargets(inputs);
  }, [sex, age, heightCm, weightKg, targetKg, goal, activity, paceKg]);

  const targets = custom ?? (result ? { calories: result.calories, protein_g: result.protein_g, carbs_g: result.carbs_g, fat_g: result.fat_g } : null);
  const customValid = !!targets && targets.calories != null && targets.calories >= 800 && targets.calories <= 10000 && [targets.protein_g, targets.carbs_g, targets.fat_g].every((v) => v != null && v >= 0);

  function finish() {
    if (!result || !targets || !customValid || !weightKg || !heightCm) return;
    addMeasurement({ weight_kg: Math.round(weightKg * 100) / 100, date: today() });
    setNutritionGoal({
      calories: targets.calories!, protein_g: targets.protein_g!, carbs_g: targets.carbs_g!, fat_g: targets.fat_g!,
      method: custom ? 'custom' : 'calculated', bmr: result.bmr, tdee: result.tdee, calorie_adjustment: result.adjustment, fiber_g: null,
    });
    saveProfile({
      display_name: name.trim() || null, sex, birth_date: birthDate, height_cm: Math.round(heightCm * 10) / 10,
      target_weight_kg: targetKg ? Math.round(targetKg * 100) / 100 : null, activity_level: activity, goal, goal_pace_kg_per_week: paceKg,
      weekly_training_days: days, unit_weight: unitW, unit_length: unitL, onboarding_completed: true,
    });
  }

  const paceOptions = goal === 'fat_loss' ? [0.25, 0.5, 0.75, 1] : goal === 'muscle_gain' ? [0.1, 0.25, 0.5] : [];

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm }}>
        <ProgressBar value={(step + 1) / (STEPS + 1)} />
        <Txt variant="footnote" color="textSecondary">{t('onboarding.stepOf', { step: step + 1, total: STEPS + 1 })}</Txt>
      </View>
      <Screen keyboard>
        {step === 0 && (
          <>
            <Txt variant="title1">{t('onboarding.welcomeTitle')}</Txt>
            <Txt variant="body" color="textSecondary">{t('onboarding.welcomeBody')}</Txt>
            <TextField testID="ob-name" label={t('onboarding.nameLabel')} value={name} onChangeText={setName} placeholder={t('onboarding.namePlaceholder')} maxLength={80} />
            <Txt variant="footnote" color="textSecondary">{t('onboarding.unitsTitle')}</Txt>
            <Segmented testID="ob-unitw" value={unitW} onChange={setUnitW} options={[{ value: 'kg', label: t('units.kg') }, { value: 'lb', label: t('units.lb') }]} />
            <Segmented testID="ob-unitl" value={unitL} onChange={setUnitL} options={[{ value: 'cm', label: t('units.cm') }, { value: 'in', label: t('units.in') }]} />
          </>
        )}
        {step === 1 && (
          <>
            <Txt variant="title1">{t('onboarding.aboutTitle')}</Txt>
            <Txt variant="body" color="textSecondary">{t('onboarding.aboutBody')}</Txt>
            <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.sex')}</Txt>
            <Segmented testID="ob-sex" value={sex ?? ('' as Sex)} onChange={setSex} options={[{ value: 'male', label: t('profile.male') }, { value: 'female', label: t('profile.female') }]} />
            <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.birthDate')}</Txt>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <NumberField compact testID="ob-dob-d" placeholder={t('onboarding.day')} value={dob.d} onChange={(d) => setDob({ ...dob, d })} decimals={0} min={1} max={31} />
              <NumberField compact testID="ob-dob-m" placeholder={t('onboarding.month')} value={dob.m} onChange={(m) => setDob({ ...dob, m })} decimals={0} min={1} max={12} />
              <NumberField compact testID="ob-dob-y" placeholder={t('onboarding.year')} value={dob.y} onChange={(y) => setDob({ ...dob, y })} decimals={0} min={1920} max={new Date().getFullYear()} />
            </View>
            {birthDate && age == null ? <Txt variant="footnote" color="danger">{t('errors.invalidDate')}</Txt> : null}
            {age != null ? <Txt variant="footnote" color="textSecondary">{t('onboarding.ageIs', { age })}</Txt> : null}
            {age != null && age < 13 ? <Banner tone="warning" message={t('onboarding.tooYoung')} /> : null}
          </>
        )}
        {step === 2 && (
          <>
            <Txt variant="title1">{t('onboarding.bodyTitle')}</Txt>
            <NumberField testID="ob-height" label={t('profile.height')} unit={t(`units.${unitL}`)} value={height} onChange={setHeight} decimals={1} min={unitL === 'cm' ? 100 : 40} max={unitL === 'cm' ? 250 : 99} />
            <NumberField testID="ob-weight" label={t('profile.currentWeight')} unit={t(`units.${unitW}`)} value={weight} onChange={setWeight} decimals={1} min={unitW === 'kg' ? 30 : 66} max={unitW === 'kg' ? 300 : 660} />
            <NumberField testID="ob-target" label={t('profile.targetWeight')} unit={t(`units.${unitW}`)} value={target} onChange={setTarget} decimals={1} placeholder={t('common.optional')} />
          </>
        )}
        {step === 3 && (
          <>
            <Txt variant="title1">{t('onboarding.goalTitle')}</Txt>
            {GOALS.map((g) => (
              <Card key={g} testID={`ob-goal-${g}`} onPress={() => { setGoal(g); setPace(null); setCustom(null); }} style={{ borderWidth: 2, borderColor: goal === g ? theme.primary : 'transparent' }}>
                <Txt variant="headline">{t(`goals.types.${g}`)}</Txt>
                <Txt variant="subhead" color="textSecondary">{t(`goals.typeHints.${g}`)}</Txt>
              </Card>
            ))}
            {paceOptions.length ? (
              <View style={{ gap: spacing.sm }}>
                <Txt variant="footnote" color="textSecondary" weight="600">{t('onboarding.pace')}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  {paceOptions.map((p) => (
                    <Chip key={p} testID={`ob-pace-${p}`} selected={paceKg === p} label={`${Math.round(kgToDisplay(p, unitW) * 100) / 100} ${t(`units.${unitW}`)}/${t('units.week')}`} onPress={() => { setPace(p); setCustom(null); }} />
                  ))}
                </View>
                {paceKg >= 1 ? <Banner tone="warning" message={t('onboarding.fastPaceWarning')} /> : null}
              </View>
            ) : null}
          </>
        )}
        {step === 4 && (
          <>
            <Txt variant="title1">{t('onboarding.activityTitle')}</Txt>
            {ACTIVITY.map((a) => (
              <Card key={a} testID={`ob-activity-${a}`} onPress={() => { setActivity(a); setCustom(null); }} style={{ borderWidth: 2, borderColor: activity === a ? theme.primary : 'transparent' }}>
                <Txt variant="headline">{t(`activityLevels.${a}`)}</Txt>
                <Txt variant="subhead" color="textSecondary">{t(`activityLevels.${a}Hint`)}</Txt>
              </Card>
            ))}
            <Txt variant="footnote" color="textSecondary" weight="600">{t('profile.trainingDays')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((d) => <Chip key={d} testID={`ob-days-${d}`} label={String(d)} selected={days === d} onPress={() => setDays(d)} />)}
            </View>
          </>
        )}
        {step === 5 && result && targets && (
          <>
            <Txt variant="title1">{t('onboarding.planTitle')}</Txt>
            <Txt variant="body" color="textSecondary">{t('onboarding.planBody')}</Txt>
            <GoalBreakdown r={result} />
            <Txt variant="headline">{t('onboarding.adjustTitle')}</Txt>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <NumberField compact testID="ob-cal" label={t('units.kcal')} value={targets.calories} onChange={(v) => setCustom({ ...targets, calories: v })} decimals={0} min={800} max={10000} />
              <NumberField compact testID="ob-p" label={t('macros.proteinShort')} value={targets.protein_g} onChange={(v) => setCustom({ ...targets, protein_g: v })} decimals={0} />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <NumberField compact testID="ob-c" label={t('macros.carbsShort')} value={targets.carbs_g} onChange={(v) => setCustom({ ...targets, carbs_g: v })} decimals={0} />
              <NumberField compact testID="ob-f" label={t('macros.fatShort')} value={targets.fat_g} onChange={(v) => setCustom({ ...targets, fat_g: v })} decimals={0} />
            </View>
            {custom && customValid ? (
              <Txt variant="footnote" color="textSecondary">
                {t('goals.customMacroCalories', { kcal: Math.round(targets.protein_g! * 4 + targets.carbs_g! * 4 + targets.fat_g! * 9) })}
              </Txt>
            ) : null}
            {custom ? <Button variant="plain" title={t('goals.resetToCalculated')} onPress={() => setCustom(null)} /> : null}
          </>
        )}
      </Screen>
      <View style={{ flexDirection: 'row', gap: spacing.md, padding: spacing.lg, paddingBottom: insets.bottom + spacing.md }}>
        {step > 0 ? <Button style={{ flex: 1 }} variant="secondary" title={t('common.back')} onPress={() => setStep(step - 1)} /> : null}
        {step < STEPS ? (
          <Button testID="ob-next" style={{ flex: 2 }} title={t('common.continue')} disabled={!valid[step]} onPress={() => setStep(step + 1)} />
        ) : (
          <Button testID="ob-finish" style={{ flex: 2 }} title={t('onboarding.start')} disabled={!customValid} onPress={finish} />
        )}
      </View>
    </View>
  );
}
