import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Card, ProgressBar, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import { getExercise } from '@/features/workouts';
import { addDays, today, toDateKey } from '@/lib/dates';
import { setsPerMuscle } from '@/lib/training';
import { useRows } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import { MUSCLE_GROUPS } from '@/types/models';

/** Working sets per muscle over the last 7 days, from completed workouts only. */
export function MuscleMap() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const sessions = useRows('workout_sessions', (s) => s.status === 'completed');
  const exercises = useRows('workout_exercises');
  const sets = useRows('workout_sets', (s) => s.completed);

  const counts = useMemo(() => {
    const from = addDays(today(), -6);
    const recent = new Set(sessions.filter((s) => toDateKey(new Date(s.started_at)) >= from).map((s) => s.id));
    const exerciseOf = new Map(exercises.map((w) => [w.id, w.exercise_id]));
    const list = sets
      .filter((s) => recent.has(s.session_id) && exerciseOf.has(s.workout_exercise_id))
      .map((s) => ({ exerciseId: exerciseOf.get(s.workout_exercise_id)!, setType: s.set_type }));
    return setsPerMuscle(list, getExercise);
  }, [sessions, exercises, sets]);

  const colorFor = (n: number) => (n >= 10 && n <= 20 ? theme.activity : n > 20 ? theme.warning : theme.strength);
  const trained = MUSCLE_GROUPS.filter((m) => (counts[m] ?? 0) > 0).length;

  return (
    <Card style={{ gap: spacing.md }} testID="muscle-map">
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Txt variant="headline">{t('muscleMap.title')}</Txt>
        <Txt variant="footnote" color="textSecondary">{t('muscleMap.trained', { count: trained, total: MUSCLE_GROUPS.length })}</Txt>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md, columnGap: spacing.lg }}>
        {MUSCLE_GROUPS.map((m) => {
          const n = counts[m] ?? 0;
          return (
            <View key={m} style={{ width: '46%', flexGrow: 1, gap: 4 }} testID={`muscle-${m}`} accessibilityLabel={t('muscleMap.a11y', { muscle: t(`muscles.${m}`), count: n })}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Txt variant="subhead" color={n ? 'text' : 'textTertiary'}>{t(`muscles.${m}`)}</Txt>
                <Txt variant="subhead" tabular color={n ? 'text' : 'textTertiary'}>{u.num(n, n % 1 ? 1 : 0)}</Txt>
              </View>
              <ProgressBar value={Math.min(1, n / 20)} color={colorFor(n)} height={6} />
            </View>
          );
        })}
      </View>
      <Txt variant="caption" color="textTertiary">{t('muscleMap.note')}</Txt>
    </Card>
  );
}
