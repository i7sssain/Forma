import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { Bars, TrendChart, type SeriesPoint } from '@/components/Charts';
import { DateField } from '@/components/DateField';
import { Card, Chip, ProgressBar, Screen, Segmented, Txt } from '@/components/ui';
import { goalForDate } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { buildSessionDetail } from '@/features/workouts';
import { addDays, dateRange, rangeStart, startOfWeek, today, toDateKey, type RangeKey } from '@/lib/dates';
import { macroSplit, sumNutrients } from '@/lib/nutrition';
import { mean, rollingAverage } from '@/lib/stats';
import { useDb, useRows } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import { MUSCLE_GROUPS, type MuscleGroup } from '@/types/models';

type Section = 'nutrition' | 'body' | 'training';
type Range = Exclude<RangeKey, 'all'> | 'custom';

/** Group daily values into weeks when the range is long, so bars stay readable. */
function bucket(points: SeriesPoint[], weekly: boolean, agg: 'sum' | 'mean'): SeriesPoint[] {
  if (!weekly) return points;
  const map = new Map<string, number[]>();
  for (const p of points) {
    const k = startOfWeek(p.date);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(p.value);
  }
  return [...map.entries()].map(([date, vals]) => {
    const nonZero = vals.filter((v) => v > 0);
    return { date, value: agg === 'sum' ? vals.reduce((a, b) => a + b, 0) : mean(nonZero) ?? 0 };
  });
}

export default function Analytics() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const params = useLocalSearchParams<{ section?: Section }>();
  const [section, setSection] = useState<Section>(params.section ?? 'nutrition');
  const [range, setRange] = useState<Range>('30d');
  const td = today();
  const [customFrom, setCustomFrom] = useState(addDays(td, -29));
  const [customTo, setCustomTo] = useState(td);
  const from = range === 'custom' ? customFrom : rangeStart(range, td);
  const to = range === 'custom' ? customTo : td;
  const days = useMemo(() => dateRange(from, to), [from, to]);
  const weekly = days.length > 92;

  const entries = useRows('food_entries');
  const goals = useRows('nutrition_goals');
  const measurements = useRows('body_measurements');
  const sessions = useRows('workout_sessions', (s) => s.status === 'completed');
  const wes = useDb((s) => s.workout_exercises);
  const sets = useDb((s) => s.workout_sets);

  // ---------- Nutrition ----------
  const nutrition = useMemo(() => {
    const byDate = new Map<string, typeof entries>();
    for (const e of entries) {
      if (e.date < from || e.date > to) continue;
      if (!byDate.has(e.date)) byDate.set(e.date, []);
      byDate.get(e.date)!.push(e);
    }
    const daily = days.map((d) => ({ date: d, n: sumNutrients(byDate.get(d) ?? []), logged: byDate.has(d) }));
    const logged = daily.filter((d) => d.logged);
    const avg = (k: 'calories' | 'protein_g' | 'carbs_g' | 'fat_g') => mean(logged.map((d) => d.n[k]));
    let adherent = 0;
    let withGoal = 0;
    for (const d of logged) {
      const g = goalForDate(goals, d.date);
      if (!g) continue;
      withGoal++;
      if (Math.abs(d.n.calories - g.calories) <= g.calories * 0.1) adherent++;
    }
    const totals = sumNutrients(logged.map((d) => d.n));
    return {
      calories: daily.map((d) => ({ date: d.date, value: d.n.calories })),
      protein: daily.map((d) => ({ date: d.date, value: d.n.protein_g })),
      loggedDays: logged.length,
      avgKcal: avg('calories'), avgP: avg('protein_g'), avgC: avg('carbs_g'), avgF: avg('fat_g'),
      split: macroSplit(totals),
      adherence: withGoal ? adherent / withGoal : null,
      goal: goalForDate(goals, to),
    };
  }, [entries, goals, days, from, to]);

  // ---------- Body ----------
  const body = useMemo(() => {
    const pts = measurements.filter((m) => m.weight_kg != null).map((m) => ({ date: m.date, value: m.weight_kg! }));
    const trend = rollingAverage(pts).filter((p) => p.date >= from && p.date <= to);
    const raw = pts.filter((p) => p.date >= from && p.date <= to);
    return { trend, raw, change: trend.length >= 2 ? trend[trend.length - 1].value - trend[0].value : null };
  }, [measurements, from, to]);

  // ---------- Training ----------
  const training = useMemo(() => {
    const inRange = sessions.filter((s) => {
      const d = toDateKey(new Date(s.started_at));
      return d >= from && d <= to;
    });
    const volumeByDay = new Map<string, number>();
    const muscleSets: Record<MuscleGroup, number> = Object.fromEntries(MUSCLE_GROUPS.map((m) => [m, 0])) as Record<MuscleGroup, number>;
    let totalSets = 0;
    for (const s of inRange) {
      const d = toDateKey(new Date(s.started_at));
      volumeByDay.set(d, (volumeByDay.get(d) ?? 0) + (s.total_volume_kg ?? 0));
      for (const ex of buildSessionDetail(s.id, wes, sets)) {
        const working = ex.sets.filter((x) => x.completed && x.set_type !== 'warmup');
        totalSets += working.length;
        if (ex.exercise) muscleSets[ex.exercise.primary_muscle] += working.length;
      }
    }
    const weekCount = Math.max(1, Math.round(days.length / 7));
    return {
      count: inRange.length,
      perWeek: inRange.length / weekCount,
      volume: days.map((d) => ({ date: d, value: u.weightValue(volumeByDay.get(d) ?? 0) })),
      totalVolume: inRange.reduce((a, s) => a + (s.total_volume_kg ?? 0), 0),
      totalSets,
      duration: mean(inRange.map((s) => s.duration_seconds ?? 0)),
      muscleSets: MUSCLE_GROUPS.map((m) => ({ m, n: muscleSets[m] })).sort((a, b) => b.n - a.n),
    };
  }, [sessions, wes, sets, days, from, to, u]);

  const stat = (label: string, value: string, testID?: string) => (
    <View style={{ width: '50%', gap: 2 }} key={label}>
      <Txt variant="headline" tabular testID={testID}>{value}</Txt>
      <Txt variant="caption" color="textSecondary">{label}</Txt>
    </View>
  );
  const maxMuscle = Math.max(1, ...training.muscleSets.map((x) => x.n));

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <Segmented<Section> value={section} onChange={setSection} options={[{ value: 'nutrition', label: t('analytics.nutrition') }, { value: 'body', label: t('analytics.body') }, { value: 'training', label: t('analytics.training') }]} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
        {(['7d', '30d', '90d', '6m', '1y', 'custom'] as Range[]).map((r) => <Chip key={r} label={t(`ranges.${r}`)} selected={range === r} onPress={() => setRange(r)} />)}
      </ScrollView>
      {range === 'custom' ? (
        <Card style={{ gap: spacing.md }}>
          <DateField label={t('analytics.from')} value={customFrom} onChange={setCustomFrom} max={customTo} />
          <DateField label={t('analytics.to')} value={customTo} onChange={setCustomTo} min={customFrom} max={td} />
        </Card>
      ) : null}

      {section === 'nutrition' ? (
        <>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{weekly ? t('analytics.avgCaloriesWeekly') : t('analytics.dailyCalories')}</Txt>
            <Bars testID="calories-chart" data={bucket(nutrition.calories, weekly, 'mean')} color={theme.primary} target={nutrition.goal?.calories} format={(v) => u.kcal(v)}
              colorFor={(p) => (nutrition.goal && p.value > nutrition.goal.calories * 1.1 ? theme.warning : theme.primary)} />
          </Card>
          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
            {stat(t('analytics.avgCalories'), nutrition.avgKcal == null ? '–' : `${u.kcal(nutrition.avgKcal)} ${t('units.kcal')}`, 'avg-calories')}
            {stat(t('analytics.loggedDays'), `${nutrition.loggedDays}/${days.length}`)}
            {stat(t('analytics.avgProtein'), u.grams(nutrition.avgP))}
            {stat(t('analytics.onTarget'), nutrition.adherence == null ? '–' : `${Math.round(nutrition.adherence * 100)}%`)}
            {stat(t('analytics.avgCarbs'), u.grams(nutrition.avgC))}
            {stat(t('analytics.avgFat'), u.grams(nutrition.avgF))}
          </Card>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{t('analytics.macroSplit')}</Txt>
            {([['protein', nutrition.split.proteinPct, theme.protein], ['carbs', nutrition.split.carbsPct, theme.carbs], ['fat', nutrition.split.fatPct, theme.fat]] as const).map(([k, pct, color]) => (
              <View key={k} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="subhead">{t(`macros.${k}`)}</Txt>
                  <Txt variant="subhead" tabular>{u.num(pct)}%</Txt>
                </View>
                <ProgressBar value={pct / 100} color={color} />
              </View>
            ))}
            <Txt variant="caption" color="textTertiary">{t('analytics.macroSplitHint')}</Txt>
          </Card>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{t('analytics.dailyProtein')}</Txt>
            <Bars data={bucket(nutrition.protein, weekly, 'mean')} color={theme.protein} target={nutrition.goal?.protein_g} format={(v) => u.grams(v)} />
          </Card>
          <Txt variant="caption" color="textTertiary">{t('analytics.loggedDaysNote')}</Txt>
        </>
      ) : null}

      {section === 'body' ? (
        <>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{t('progress.weight')}</Txt>
            <TrendChart data={body.raw.map((p) => ({ date: p.date, value: u.weightValue(p.value) }))} secondary={body.trend.map((p) => ({ date: p.date, value: u.weightValue(p.value) }))} color={theme.primary} secondaryColor={theme.text} format={(v) => u.num(v, 1)} />
          </Card>
          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
            {stat(t('progress.changeInRange'), body.change == null ? '–' : `${body.change > 0 ? '+' : body.change < 0 ? '−' : ''}${u.weight(Math.abs(body.change))}`)}
            {stat(t('progress.weighIns'), String(body.raw.length))}
          </Card>
          <Txt variant="caption" color="textTertiary">{t('progress.trendExplainer')}</Txt>
        </>
      ) : null}

      {section === 'training' ? (
        <>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{weekly ? t('analytics.weeklyVolume') : t('analytics.dailyVolume')} ({u.weightLabel})</Txt>
            <Bars testID="volume-chart" data={bucket(training.volume, weekly || days.length > 31, 'sum')} color={theme.strength} format={(v) => u.num(v)} />
          </Card>
          <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
            {stat(t('analytics.workouts'), String(training.count), 'workout-count')}
            {stat(t('analytics.perWeek'), u.num(training.perWeek, 1))}
            {stat(t('analytics.totalVolume'), u.weight(training.totalVolume, 0))}
            {stat(t('analytics.workingSets'), String(training.totalSets))}
            {stat(t('analytics.avgDuration'), training.duration ? `${Math.round(training.duration / 60)} ${t('units.min')}` : '–')}
          </Card>
          <Card style={{ gap: spacing.sm }}>
            <Txt variant="headline">{t('analytics.setsPerMuscle')}</Txt>
            {training.muscleSets.map(({ m, n }) => (
              <View key={m} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Txt variant="footnote" style={{ width: 90 }}>{t(`muscles.${m}`)}</Txt>
                <View style={{ flex: 1 }}><ProgressBar value={n / maxMuscle} color={theme.strength} /></View>
                <Txt variant="footnote" tabular style={{ width: 32, textAlign: 'right' }}>{n}</Txt>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
