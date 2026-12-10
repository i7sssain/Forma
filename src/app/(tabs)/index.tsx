import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackupReminder } from '@/components/BackupReminder';
import { DayPicker } from '@/components/DayPicker';
import { Diary } from '@/components/Diary';
import { SyncPill } from '@/components/SyncPill';
import { UsualMeal } from '@/components/UsualMeal';
import { Banner, Button, Card, Icon, ProgressBar, ProgressRing, Screen, Txt, type IconName } from '@/components/ui';
import { addWater, useDailyActivity, useWaterForDate } from '@/features/body';
import { daySummaryFor } from '@/features/daySummary';
import { refreshFromHealth } from '@/features/health';
import { useDayNutrition, useGoalForDate } from '@/features/nutrition';
import { useProfile, useUnits } from '@/features/profile';
import { useActiveSession, useCompletedSessions, workoutDateKey } from '@/features/workouts';
import { haptics } from '@/lib/haptics';
import { macroSplit } from '@/lib/nutrition';
import { formatDuration, today } from '@/lib/dates';
import { syncNow } from '@/store/sync';
import { useSelectedDate } from '@/store/ui';
import { radius, spacing, useTheme } from '@/theme';
import type { Nutrients, NutritionGoal } from '@/types/models';

export default function Today() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const date = useSelectedDate((s) => s.date);
  const day = useDayNutrition(date);
  const goal = useGoalForDate(date);
  const activity = useDailyActivity(date);
  const [refreshing, setRefreshing] = useState(false);

  const hour = new Date().getHours();
  const greeting = t(hour < 12 ? 'today.morning' : hour < 18 ? 'today.afternoon' : 'today.evening');

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={async () => {
        setRefreshing(true);
        await Promise.allSettled([syncNow(), refreshFromHealth()]);
        setRefreshing(false);
      }}
      contentContainerStyle={{ paddingTop: insets.top + spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Txt variant="subhead" color="textSecondary">{profile.display_name ? `${greeting}, ${profile.display_name}` : greeting}</Txt>
          <Txt variant="largeTitle" accessibilityRole="header">{t('tabs.today')}</Txt>
        </View>
        <SyncPill />
      </View>
      <DayPicker />
      <BackupReminder />
      {goal ? <CalorieCard totals={day.totals} goal={goal} exerciseKcal={activity?.active_energy_kcal ?? null} addExercise={profile.add_exercise_calories} /> : (
        <Banner tone="warning" message={t('today.noGoal')} action={<Button size="sm" full={false} title={t('settings.nutritionTargets')} onPress={() => router.push('/settings/goals')} />} />
      )}
      {goal ? <MacroCard totals={day.totals} goal={goal} /> : null}
      <ActivityCard date={date} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm }}>
        <Txt variant="title2" accessibilityRole="header">{t('today.foodDiary')}</Txt>
        <Txt variant="subhead" color="textSecondary" tabular>{t('today.totalKcal', { kcal: Math.round(day.totals.calories) })}</Txt>
      </View>
      <Button testID="today-add-food" icon="plus" title={t('food.addFood')} onPress={() => router.push({ pathname: '/food/add', params: { meal: suggestMeal(), date } })} />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Button testID="today-say" size="md" variant="tinted" icon="mic" title={t('say.entry')} onPress={() => router.push({ pathname: '/say', params: { date } })} />
        </View>
        <View style={{ flex: 1 }}>
          <CopyDayButton date={date} />
        </View>
      </View>
      <UsualMeal date={date} />
      <Diary day={day} date={date} />
      <View style={{ height: spacing.xl, backgroundColor: theme.background }} />
    </Screen>
  );
}

function CopyDayButton({ date }: { date: string }) {
  const { t } = useTranslation();
  const profile = useProfile();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Button
      testID="today-copy-day"
      size="md"
      variant="secondary"
      icon={copied === date ? 'check' : 'copy'}
      title={copied === date ? t('claude.dayCopied') : t('claude.copyDay')}
      onPress={async () => {
        await Clipboard.setStringAsync(daySummaryFor(date, today(), profile));
        haptics.success();
        setCopied(date);
      }}
    />
  );
}

function suggestMeal() {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
}

function CalorieCard({ totals, goal, exerciseKcal, addExercise }: { totals: Nutrients; goal: NutritionGoal; exerciseKcal: number | null; addExercise: boolean }) {
  const { t } = useTranslation();
  const u = useUnits();
  // Whole calories everywhere, so target − consumed adds up to the "remaining" shown.
  const exercise = addExercise ? Math.round(exerciseKcal ?? 0) : 0;
  const budget = goal.calories + exercise;
  const consumed = Math.round(totals.calories);
  const remaining = budget - consumed;
  const over = remaining < 0;
  return (
    <Card testID="calorie-card" accessibilityLabel={t('today.caloriesA11y', { consumed, target: goal.calories, remaining })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xl }}>
        <ProgressRing value={budget > 0 ? consumed / budget : 0} size={148} stroke={14}>
          <Txt testID="kcal-remaining" variant="title1" tabular color={over ? 'danger' : 'text'}>{u.kcal(Math.abs(remaining))}</Txt>
          <Txt variant="caption" color="textSecondary">{over ? t('today.over') : t('today.remaining')}</Txt>
        </ProgressRing>
        <View style={{ flex: 1, gap: spacing.md }}>
          <Stat testID="kcal-target" label={t('today.target')} value={`${u.kcal(goal.calories)} ${t('units.kcal')}`} />
          <Stat testID="kcal-consumed" label={t('today.consumed')} value={`${u.kcal(consumed)} ${t('units.kcal')}`} />
          <Stat
            testID="kcal-exercise"
            label={addExercise ? t('today.exerciseAdded') : t('today.exerciseBurned')}
            value={exerciseKcal != null ? `${u.kcal(exerciseKcal)} ${t('units.kcal')}` : '–'}
          />
        </View>
      </View>
      <Txt variant="caption" color="textTertiary" style={{ marginTop: spacing.md }} tabular>
        {addExercise
          ? t('today.formulaWithExercise', { goal: u.kcal(goal.calories), food: u.kcal(consumed), exercise: u.kcal(exercise), remaining: u.kcal(remaining) })
          : t('today.formula', { goal: u.kcal(goal.calories), food: u.kcal(consumed), remaining: u.kcal(remaining) })}
      </Txt>
    </Card>
  );
}

function MacroCard({ totals, goal }: { totals: Nutrients; goal: NutritionGoal }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const split = macroSplit(totals);
  const rows = [
    { key: 'protein', color: theme.protein, consumed: totals.protein_g, target: goal.protein_g, pct: split.proteinPct },
    { key: 'carbs', color: theme.carbs, consumed: totals.carbs_g, target: goal.carbs_g, pct: split.carbsPct },
    { key: 'fat', color: theme.fat, consumed: totals.fat_g, target: goal.fat_g, pct: split.fatPct },
  ] as const;
  return (
    <Card testID="macro-card" style={{ gap: spacing.lg }}>
      <Txt variant="headline">{t('today.macros')}</Txt>
      {rows.map((r) => {
        const remaining = r.target - r.consumed;
        return (
          <View key={r.key} style={{ gap: 6 }} testID={`macro-${r.key}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Txt variant="subhead" weight="600">{t(`macros.${r.key}`)}</Txt>
              <Txt variant="subhead" tabular>
                <Txt variant="subhead" weight="600" tabular testID={`macro-${r.key}-consumed`}>{u.num(r.consumed)}</Txt>
                <Txt variant="subhead" color="textSecondary"> / {u.num(r.target)} {t('units.g')}</Txt>
              </Txt>
            </View>
            <ProgressBar value={r.target > 0 ? r.consumed / r.target : 0} color={r.color} height={10} />
            <Txt variant="caption" color={remaining < 0 ? 'danger' : 'textSecondary'} tabular>
              {remaining >= 0 ? t('today.gramsLeft', { g: u.num(remaining) }) : t('today.gramsOver', { g: u.num(-remaining) })}
            </Txt>
          </View>
        );
      })}
      <View style={{ gap: spacing.sm }}>
        <Txt variant="footnote" color="textSecondary" weight="600">{t('today.distribution')}</Txt>
        {split.totalKcal > 0 ? (
          <>
            <View style={{ flexDirection: 'row', height: 10, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: theme.track }}>
              {rows.map((r) => <View key={r.key} style={{ width: `${r.pct}%`, backgroundColor: r.color }} />)}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {rows.map((r) => (
                <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: r.color }} />
                  <Txt variant="caption" tabular>{t(`macros.${r.key}Short`)} {u.num(r.pct)}%</Txt>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Txt variant="caption" color="textTertiary">{t('today.noFoodYet')}</Txt>
        )}
      </View>
    </Card>
  );
}

function ActivityCard({ date }: { date: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const profile = useProfile();
  const water = useWaterForDate(date);
  const activity = useDailyActivity(date);
  const active = useActiveSession();
  const sessions = useCompletedSessions();
  const todays = useMemo(() => sessions.filter((s) => workoutDateKey(s) === date), [sessions, date]);


  const workoutValue = active ? t('today.workoutInProgress') : todays.length ? t('today.workoutsDone', { count: todays.length }) : t('today.noWorkout');
  const workoutSub = todays.length ? formatDuration(todays.reduce((s, w) => s + (w.duration_seconds ?? 0), 0)) : activity?.exercise_minutes ? t('today.healthMinutes', { min: activity.exercise_minutes }) : undefined;

  return (
    <Card style={{ gap: spacing.md }}>
      <Txt variant="headline">{t('today.activity')}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Tile testID="tile-steps" icon="steps" color={theme.activity} label={t('activity.steps')} value={activity?.steps != null ? u.num(activity.steps) : '–'} sub={activity?.source === 'healthkit' ? t('settings.appleHealth') : t('activity.tapToLog')} onPress={() => router.push({ pathname: '/activity', params: { date } })} />
        <Tile testID="tile-water" icon="water" color={theme.water} label={t('water.title')} value={`${u.num(water.total)} ${t('units.ml')}`} sub={t('water.ofTarget', { target: u.num(profile.water_target_ml) })} onPress={() => router.push({ pathname: '/water', params: { date } })} />
        <Tile testID="tile-workout" icon="workouts" color={theme.strength} label={t('today.workout')} value={workoutValue} sub={workoutSub} onPress={() => (active ? router.push('/workout/active') : router.navigate('/workouts'))} />
        <Tile testID="tile-exercise" icon="flame" color={theme.primary} label={t('today.exerciseCalories')} value={activity?.active_energy_kcal != null ? `${u.kcal(activity.active_energy_kcal)} ${t('units.kcal')}` : '–'} sub={activity?.active_energy_kcal == null ? t('today.connectHealth') : undefined} onPress={() => router.push({ pathname: '/activity', params: { date } })} />
      </View>
      <View style={{ gap: spacing.xs }}>
        <ProgressBar value={profile.water_target_ml ? water.total / profile.water_target_ml : 0} color={theme.water} />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {[250, 500].map((ml) => (
            <Button key={ml} testID={`water-quick-${ml}`} size="sm" variant="tinted" full={false} icon="water" title={`+${ml} ${t('units.ml')}`} onPress={() => { addWater(ml, date); haptics.success(); }} />
          ))}
        </View>
      </View>
    </Card>
  );
}

function Stat({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt variant="caption" color="textSecondary">{label}</Txt>
      <Txt testID={testID} variant="headline" tabular>{value}</Txt>
    </View>
  );
}

function Tile({ icon, color, label, value, sub, onPress, testID }: { icon: IconName; color: string; label: string; value: string; sub?: string; onPress?: () => void; testID: string }) {
  const theme = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} style={({ pressed }) => ({ flex: 1, minWidth: '45%', backgroundColor: theme.surfaceMuted, borderRadius: radius.md, padding: spacing.md, gap: 4, opacity: pressed ? 0.75 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={14} color={color} />
        <Txt variant="caption" color="textSecondary">{label}</Txt>
      </View>
      <Txt variant="title3" tabular>{value}</Txt>
      {sub ? <Txt variant="caption" color="textTertiary" numberOfLines={1}>{sub}</Txt> : null}
    </Pressable>
  );
}
