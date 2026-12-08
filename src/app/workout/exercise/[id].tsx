import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { TrendChart } from '@/components/Charts';
import { Card, EmptyState, IconButton, Screen, Segmented, Txt } from '@/components/ui';
import { toggleFavorite, useIsFavorite } from '@/features/nutrition';
import { useUnits } from '@/features/profile';
import { useExercise, useExerciseHistory } from '@/features/workouts';
import { shortDate } from '@/i18n';
import { rangeStart, toDateKey, type RangeKey } from '@/lib/dates';
import { bestsFromSets, estimateOneRepMax, setVolume, usesReps, usesWeight } from '@/lib/training';
import { deleteRow } from '@/store/db';
import { confirm } from '@/lib/dialogs';
import { radius, spacing, useTheme } from '@/theme';

type Metric = 'e1rm' | 'weight' | 'volume' | 'reps';
type Tab = 'summary' | 'history' | 'charts';

export default function ExerciseDetail() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const { id } = useLocalSearchParams<{ id: string }>();
  const exercise = useExercise(id);
  const history = useExerciseHistory(id);
  const fav = useIsFavorite('exercise', id);
  const [tab, setTab] = useState<Tab>('summary');
  const [metric, setMetric] = useState<Metric>('e1rm');
  const [range, setRange] = useState<RangeKey>('90d');

  const type = exercise?.exercise_type ?? 'weight_reps';
  const weighted = usesWeight(type);
  const bests = useMemo(() => bestsFromSets(history.flatMap((h) => h.sets.filter((s) => s.set_type !== 'warmup'))), [history]);

  const series = useMemo(() => {
    const start = rangeStart(range, toDateKey(), history.length ? toDateKey(new Date(history[history.length - 1].session.started_at)) : undefined);
    return [...history]
      .reverse()
      .map((h) => {
        const sets = h.sets.filter((s) => s.set_type !== 'warmup');
        const value =
          metric === 'e1rm' ? Math.max(0, ...sets.map((s) => estimateOneRepMax(s.weight_kg ?? 0, s.reps ?? 0)))
          : metric === 'weight' ? Math.max(0, ...sets.map((s) => s.weight_kg ?? 0))
          : metric === 'volume' ? sets.reduce((a, s) => a + setVolume(s, type), 0)
          : Math.max(0, ...sets.map((s) => s.reps ?? 0));
        return { date: toDateKey(new Date(h.session.started_at)), value: metric === 'reps' ? value : u.weightValue(value) };
      })
      .filter((p) => p.date >= start && p.value > 0);
  }, [history, metric, range, type, u]);

  if (!exercise) return <Screen><EmptyState icon="warning" title={t('workouts.exerciseNotFound')} /></Screen>;

  const metrics: { value: Metric; label: string }[] = weighted
    ? [{ value: 'e1rm', label: t('workouts.e1rm') }, { value: 'weight', label: t('workouts.maxWeight') }, { value: 'volume', label: t('workouts.volume') }, { value: 'reps', label: t('workouts.reps') }]
    : [{ value: 'reps', label: t('workouts.reps') }];

  return (
    <>
      <Stack.Screen
        options={{
          title: exercise.name,
          headerRight: () => (
            <IconButton icon={fav ? 'starFill' : 'star'} color={fav ? theme.carbs : theme.primary} accessibilityLabel={t('food.favorite')} onPress={() => toggleFavorite('exercise', exercise.id)} />
          ),
        }}
      />
      <Screen contentContainerStyle={{ gap: spacing.lg }}>
        <Segmented<Tab> value={tab} onChange={setTab} options={[{ value: 'summary', label: t('workouts.about') }, { value: 'history', label: t('workouts.history') }, { value: 'charts', label: t('workouts.charts') }]} />
        {tab === 'summary' ? (
          <>
            {exercise.images.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
                {exercise.images.map((src) => (
                  <Image key={src} source={{ uri: src }} style={{ width: 220, height: 160, borderRadius: radius.md, backgroundColor: theme.surfaceMuted }} contentFit="cover" cachePolicy="disk" accessibilityLabel={exercise.name} />
                ))}
              </ScrollView>
            ) : null}
            <Card style={{ gap: spacing.xs }}>
              <Txt variant="headline">{t(`muscles.${exercise.primary_muscle}`)}</Txt>
              {exercise.secondary_muscles.length ? <Txt variant="footnote" color="textSecondary">{t('workouts.secondary')}: {exercise.secondary_muscles.map((m) => t(`muscles.${m}`)).join(', ')}</Txt> : null}
              <Txt variant="footnote" color="textSecondary">{t('workouts.equipmentLabel')}: {t(`equipment.${exercise.equipment}`)}</Txt>
            </Card>
            {history.length ? (
              <Card style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
                {[
                  ...(weighted ? [{ label: t('workouts.bestE1rm'), value: u.weight(bests.maxE1rm) }, { label: t('workouts.maxWeight'), value: u.weight(bests.maxWeight) }, { label: t('workouts.bestSetVolume'), value: u.weight(bests.maxSetVolume, 0) }] : []),
                  { label: t('workouts.maxReps'), value: u.num(bests.maxReps) },
                ].map((x) => (
                  <View key={x.label} style={{ width: '50%', gap: 2 }}>
                    <Txt variant="title3" tabular>{x.value}</Txt>
                    <Txt variant="caption" color="textSecondary">{x.label}</Txt>
                  </View>
                ))}
              </Card>
            ) : null}
            {exercise.instructions.length ? (
              <Card style={{ gap: spacing.sm }}>
                <Txt variant="headline">{t('workouts.instructions')}</Txt>
                {exercise.instructions.map((line, i) => <Txt key={i} variant="subhead">{i + 1}. {line}</Txt>)}
              </Card>
            ) : null}
            {exercise.source === 'free-exercise-db' ? <Txt variant="caption" color="textTertiary">{t('workouts.libraryAttribution')}</Txt> : null}
            {exercise.user_id ? (
              <Txt
                variant="subhead"
                color="danger"
                onPress={async () => {
                  if (await confirm(t('workouts.deleteExercise'), exercise.name, t('common.delete'))) {
                    deleteRow('exercise_library', exercise.id);
                    router.back();
                  }
                }}>
                {t('workouts.deleteExercise')}
              </Txt>
            ) : null}
          </>
        ) : null}

        {tab === 'history' ? (
          history.length ? (
            history.map((h) => (
              <Card key={h.we.id} onPress={() => router.push(`/workout/session/${h.session.id}`)} style={{ gap: spacing.xs }}>
                <Txt variant="headline">{h.session.name}</Txt>
                <Txt variant="caption" color="textSecondary">{shortDate(h.session.started_at, true)}</Txt>
                {h.sets.map((s) => (
                  <View key={s.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Txt variant="subhead" color={s.set_type === 'warmup' ? 'textTertiary' : 'text'} tabular>
                      {s.set_type === 'warmup' ? 'W' : s.set_index + 1}. {usesReps(type) ? `${weighted && s.weight_kg != null ? u.weight(s.weight_kg) + ' × ' : ''}${s.reps ?? 0}` : `${Math.round((s.duration_seconds ?? 0) / 60)} ${t('units.min')}`}
                    </Txt>
                    <Txt variant="caption" color="textSecondary" tabular>
                      {s.is_pr ? `🏆 ${t('workouts.pr')} · ` : ''}{weighted && s.reps ? `${t('workouts.e1rmShort')} ${u.weight(estimateOneRepMax(s.weight_kg ?? 0, s.reps))}` : ''}
                    </Txt>
                  </View>
                ))}
              </Card>
            ))
          ) : (
            <EmptyState icon="history" title={t('workouts.noExerciseHistory')} />
          )
        ) : null}

        {tab === 'charts' ? (
          <>
            <Segmented<Metric> value={metric} onChange={setMetric} options={metrics} />
            <Segmented<RangeKey> value={range} onChange={setRange} options={(['30d', '90d', '6m', '1y', 'all'] as RangeKey[]).map((r) => ({ value: r, label: t(`ranges.${r}`) }))} />
            <Card>
              <TrendChart testID="exercise-chart" data={series} color={theme.strength} format={(v) => (metric === 'reps' ? u.num(v) : u.num(v, 1))} />
            </Card>
            <Txt variant="caption" color="textTertiary">{metric === 'e1rm' ? t('workouts.e1rmExplainer') : t('workouts.chartExplainer')}</Txt>
          </>
        ) : null}
      </Screen>
    </>
  );
}
