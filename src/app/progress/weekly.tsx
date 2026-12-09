import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Banner, Button, Card, Screen, Txt } from '@/components/ui';
import { goalForDate, setNutritionGoal } from '@/features/nutrition';
import { useProfile, useUnits } from '@/features/profile';
import { shortDate } from '@/i18n';
import { addDays, dateRange, today, toDateKey } from '@/lib/dates';
import { confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { calorieCheckIn, CHECKIN_WINDOW, macrosForNewTarget, summarizeWeek, type DayTotals } from '@/lib/weekly';
import { useRows } from '@/store/db';
import { spacing } from '@/theme';

/** Last 7 days at a glance, and a calorie check-in based on intake vs. actual weight change. */
export default function WeeklyReport() {
  const { t } = useTranslation();
  const u = useUnits();
  const profile = useProfile();
  const entries = useRows('food_entries');
  const goals = useRows('nutrition_goals');
  const measurements = useRows('body_measurements');
  const sessions = useRows('workout_sessions', (s) => s.status === 'completed');
  const sets = useRows('workout_sets', (s) => s.completed && s.set_type !== 'warmup');
  const [applied, setApplied] = useState<number | null>(null);

  const asOf = addDays(today(), -1); // last complete day
  const data = useMemo(() => {
    const byDate = new Map<string, { calories: number; protein_g: number }>();
    for (const e of entries) {
      const d = byDate.get(e.date) ?? { calories: 0, protein_g: 0 };
      d.calories += e.calories;
      d.protein_g += e.protein_g;
      byDate.set(e.date, d);
    }
    const days: DayTotals[] = dateRange(addDays(asOf, -(CHECKIN_WINDOW - 1)), asOf).map((date) => ({
      date,
      totals: byDate.get(date) ?? { calories: 0, protein_g: 0 },
      goal: goalForDate(goals, date),
    }));
    const weights = measurements.filter((m) => m.weight_kg != null).map((m) => ({ date: m.date, value: m.weight_kg as number }));
    const setsBySession = new Map<string, number>();
    for (const s of sets) setsBySession.set(s.session_id, (setsBySession.get(s.session_id) ?? 0) + 1);
    const workouts = sessions.map((s) => ({ date: toDateKey(new Date(s.started_at)), sets: setsBySession.get(s.id) ?? 0 }));
    const goal = goalForDate(goals, today());
    return {
      week: summarizeWeek(days, weights, workouts, asOf),
      goal,
      checkIn: goal
        ? calorieCheckIn({ days, weights, asOf, goal: profile.goal, pace: profile.goal_pace_kg_per_week, sex: profile.sex, currentTarget: goal.calories })
        : null,
    };
  }, [entries, goals, measurements, sessions, sets, asOf, profile.goal, profile.goal_pace_kg_per_week, profile.sex]);

  const { week, goal, checkIn } = data;
  const kcal = (n: number | null) => (n == null ? '–' : `${u.kcal(n)} ${t('units.kcal')}`);
  const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${u.weight(Math.abs(n), 2)}`;

  const stats: [string, string, string?][] = [
    [t('weekly.daysLogged'), `${week.loggedDays} / 7`, week.countedDays !== week.loggedDays ? t('weekly.countedDays', { count: week.countedDays }) : undefined],
    [t('weekly.avgCalories'), kcal(week.avgCalories), goal ? t('weekly.targetIs', { value: kcal(goal.calories) }) : undefined],
    [t('weekly.avgProtein'), week.avgProtein == null ? '–' : u.grams(week.avgProtein), goal ? t('weekly.targetIs', { value: u.grams(goal.protein_g) }) : undefined],
    [t('weekly.onCalorieTarget'), `${week.daysOnCalorieTarget} / ${week.countedDays}`, t('weekly.withinTen')],
    [t('weekly.onProteinTarget'), `${week.daysOnProteinTarget} / ${week.countedDays}`],
    [t('weekly.workouts'), String(week.workouts), t('weekly.workingSets', { count: week.workingSets })],
    [t('weekly.weightTrend'), week.weightRatePerWeek == null ? '–' : `${signed(week.weightRatePerWeek)} ${t('weekly.perWeek')}`, week.weightRatePerWeek == null ? t('weekly.needWeighIns') : t('weekly.lastTwoWeeks')],
  ];

  const apply = async () => {
    if (!checkIn || checkIn.status !== 'ok' || !goal) return;
    const macros = macrosForNewTarget(goal, checkIn.change);
    const ok = await confirm(
      t('weekly.applyTitle', { kcal: u.kcal(checkIn.suggested) }),
      t('weekly.applyMessage', { from: u.kcal(goal.calories), to: u.kcal(checkIn.suggested), p: macros.protein_g, c: macros.carbs_g, f: macros.fat_g }),
      t('weekly.applyConfirm'),
      false,
    );
    if (!ok) return;
    setNutritionGoal({ calories: checkIn.suggested, ...macros, fiber_g: goal.fiber_g, method: 'custom', tdee: checkIn.maintenance, calorie_adjustment: checkIn.suggested - checkIn.maintenance });
    haptics.success();
    setApplied(checkIn.suggested);
  };

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Txt variant="subhead" color="textSecondary">{t('weekly.range', { from: shortDate(week.from), to: shortDate(week.to) })}</Txt>
      <Card style={{ gap: spacing.md }} testID="weekly-stats">
        {stats.map(([label, value, hint]) => (
          <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Txt variant="subhead">{label}</Txt>
              {hint ? <Txt variant="caption" color="textTertiary">{hint}</Txt> : null}
            </View>
            <Txt variant="headline" tabular>{value}</Txt>
          </View>
        ))}
      </Card>
      <Txt variant="caption" color="textTertiary">{t('weekly.countRule')}</Txt>

      <Txt variant="title3" accessibilityRole="header">{t('weekly.checkInTitle')}</Txt>
      {applied != null ? <Banner tone="success" message={t('weekly.applied', { kcal: u.kcal(applied) })} /> : null}
      {!goal ? (
        <Banner tone="warning" message={t('today.noGoal')} action={<Button size="sm" full={false} title={t('settings.nutritionTargets')} onPress={() => router.push('/settings/goals')} />} />
      ) : checkIn?.status === 'not_enough' ? (
        <Card style={{ gap: spacing.sm }} testID="checkin-not-enough">
          <Txt variant="subhead">{t('weekly.notEnough')}</Txt>
          <Txt variant="footnote" color="textSecondary">{t('weekly.needDays', { have: checkIn.countedDays, need: checkIn.neededDays })}</Txt>
          <Txt variant="footnote" color="textSecondary">{t('weekly.needWeights', { have: checkIn.weighIns, need: checkIn.neededWeighIns, span: checkIn.spanDays, needSpan: checkIn.neededSpan })}</Txt>
        </Card>
      ) : checkIn?.status === 'ok' ? (
        <Card style={{ gap: spacing.md }} testID="checkin-result">
          <Txt variant="subhead">
            {t('weekly.explain', { intake: u.kcal(checkIn.avgIntake), rate: `${signed(checkIn.ratePerWeek)}`, maintenance: u.kcal(checkIn.maintenance) })}
          </Txt>
          {checkIn.onTrack || applied === checkIn.suggested ? (
            <Banner tone="success" title={t('weekly.onTrackTitle')} message={t('weekly.onTrack', { target: u.kcal(checkIn.currentTarget) })} />
          ) : (
            <>
              <Txt variant="subhead" weight="600">
                {t(checkIn.targetRate === 0 ? 'weekly.suggestMaintain' : 'weekly.suggest', { rate: signed(checkIn.targetRate), kcal: u.kcal(checkIn.suggested), current: u.kcal(checkIn.currentTarget) })}
              </Txt>
              {checkIn.floorApplied ? <Banner tone="warning" message={t('weekly.floor', { kcal: u.kcal(checkIn.suggested) })} /> : null}
              <Button testID="checkin-apply" title={t('weekly.applyButton', { kcal: u.kcal(checkIn.suggested) })} onPress={apply} />
            </>
          )}
          <Txt variant="caption" color="textTertiary">{t('weekly.estimateNote')}</Txt>
        </Card>
      ) : null}
    </Screen>
  );
}
