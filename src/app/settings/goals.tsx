import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { GoalBreakdown } from '@/components/GoalBreakdown';
import { Banner, Button, Card, NumberField, Screen, Segmented, Txt } from '@/components/ui';
import { latestValue, useMeasurements } from '@/features/body';
import { setNutritionGoal, useGoalForDate } from '@/features/nutrition';
import { useProfile, useUnits } from '@/features/profile';
import { ageFromBirthDate, today } from '@/lib/dates';
import { confirm, notify } from '@/lib/dialogs';
import { calculateTargets, macrosFromPercent } from '@/lib/goals';
import { spacing } from '@/theme';

export default function Goals() {
  const { t } = useTranslation();
  const u = useUnits();
  const p = useProfile();
  const goal = useGoalForDate(today());
  const weight = latestValue(useMeasurements(), 'weight_kg');
  const [mode, setMode] = useState<'grams' | 'percent'>('grams');
  const [cal, setCal] = useState<number | null>(goal?.calories ?? null);
  const [pr, setPr] = useState<number | null>(goal?.protein_g ?? null);
  const [cb, setCb] = useState<number | null>(goal?.carbs_g ?? null);
  const [ft, setFt] = useState<number | null>(goal?.fat_g ?? null);
  const [fiber, setFiber] = useState<number | null>(goal?.fiber_g ?? null);
  const initialPct = goal && goal.calories ? [Math.round((goal.protein_g * 4 * 100) / goal.calories), Math.round((goal.carbs_g * 4 * 100) / goal.calories), Math.round((goal.fat_g * 9 * 100) / goal.calories)] : [30, 40, 30];
  const [pct, setPct] = useState<(number | null)[]>(initialPct);

  const calc = useMemo(() => {
    if (!p.sex || !p.birth_date || !p.height_cm || !weight || !p.activity_level || !p.goal) return null;
    return calculateTargets({ sex: p.sex, age: ageFromBirthDate(p.birth_date), heightCm: p.height_cm, weightKg: weight, targetWeightKg: p.target_weight_kg, activity: p.activity_level, goal: p.goal, paceKgPerWeek: p.goal_pace_kg_per_week });
  }, [p, weight]);

  const pctSum = (pct[0] ?? 0) + (pct[1] ?? 0) + (pct[2] ?? 0);
  const fromPct = cal != null ? macrosFromPercent(cal, pct[0] ?? 0, pct[1] ?? 0, pct[2] ?? 0) : null;
  const grams = mode === 'grams' ? { protein_g: pr, carbs_g: cb, fat_g: ft } : fromPct;
  const valid = cal != null && cal >= 800 && cal <= 10000 && grams != null && [grams.protein_g, grams.carbs_g, grams.fat_g].every((v) => v != null && v >= 0) && (mode === 'grams' || pctSum === 100);
  const macroKcal = grams && valid ? grams.protein_g! * 4 + grams.carbs_g! * 4 + grams.fat_g! * 9 : null;

  return (
    <Screen keyboard>
      <Txt variant="subhead" color="textSecondary">{t('goals.intro')}</Txt>
      <Card style={{ gap: spacing.md }}>
        <NumberField testID="goal-calories" label={t('goals.dailyCalories')} unit={t('units.kcal')} value={cal} onChange={setCal} decimals={0} min={800} max={10000} />
        <Segmented value={mode} onChange={setMode} options={[{ value: 'grams', label: t('goals.byGrams') }, { value: 'percent', label: t('goals.byPercent') }]} />
        {mode === 'grams' ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <NumberField compact testID="goal-protein" label={t('macros.protein')} unit={t('units.g')} value={pr} onChange={setPr} decimals={0} />
            <NumberField compact testID="goal-carbs" label={t('macros.carbs')} unit={t('units.g')} value={cb} onChange={setCb} decimals={0} />
            <NumberField compact testID="goal-fat" label={t('macros.fat')} unit={t('units.g')} value={ft} onChange={setFt} decimals={0} />
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {(['protein', 'carbs', 'fat'] as const).map((k, i) => (
                <NumberField key={k} compact label={t(`macros.${k}`)} unit="%" value={pct[i]} onChange={(v) => setPct(pct.map((x, j) => (j === i ? v : x)))} decimals={0} min={0} max={100} />
              ))}
            </View>
            {pctSum !== 100 ? <Txt variant="footnote" color="danger">{t('goals.percentMustTotal', { sum: pctSum })}</Txt> : fromPct ? <Txt variant="footnote" color="textSecondary">{t('goals.percentResult', { p: fromPct.protein_g, c: fromPct.carbs_g, f: fromPct.fat_g })}</Txt> : null}
          </>
        )}
        <NumberField label={t('goals.fiberOptional')} unit={t('units.g')} value={fiber} onChange={setFiber} decimals={0} />
        {macroKcal != null && cal != null && Math.abs(macroKcal - cal) > 50 ? <Banner tone="warning" message={t('goals.macroMismatch', { macro: Math.round(macroKcal), cal })} /> : null}
        <Button
          testID="goal-save"
          title={t('goals.saveTargets')}
          disabled={!valid}
          onPress={() => {
            setNutritionGoal({ calories: cal!, protein_g: grams!.protein_g!, carbs_g: grams!.carbs_g!, fat_g: grams!.fat_g!, fiber_g: fiber, method: 'custom', bmr: calc?.bmr, tdee: calc?.tdee, calorie_adjustment: calc?.adjustment });
            notify(t('goals.saved'), t('goals.savedBody'));
          }}
        />
      </Card>
      <Txt variant="title3">{t('goals.suggested')}</Txt>
      {calc ? (
        <>
          <GoalBreakdown r={calc} />
          <Txt variant="footnote" color="textSecondary">{t('goals.basedOn', { weight: u.weight(weight) })}</Txt>
          <Button
            testID="goal-apply-suggested"
            variant="tinted"
            title={t('goals.applySuggested')}
            onPress={async () => {
              if (!(await confirm(t('goals.applySuggested'), t('goals.applyConfirm', { kcal: calc.calories }), t('common.apply'), false))) return;
              setNutritionGoal({ calories: calc.calories, protein_g: calc.protein_g, carbs_g: calc.carbs_g, fat_g: calc.fat_g, fiber_g: fiber, method: 'calculated', bmr: calc.bmr, tdee: calc.tdee, calorie_adjustment: calc.adjustment });
              setCal(calc.calories); setPr(calc.protein_g); setCb(calc.carbs_g); setFt(calc.fat_g); setMode('grams');
            }}
          />
        </>
      ) : (
        <Banner tone="info" message={t('goals.needProfile')} />
      )}
      <Txt variant="caption" color="textTertiary">{t('goals.neverAutomatic')}</Txt>
    </Screen>
  );
}
