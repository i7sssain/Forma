import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Card, EmptyState, Screen, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import { deleteWorkout, repeatWorkout, saveSessionAsTemplate, useActiveSession, useSessionDetail } from '@/features/workouts';
import { shortDate } from '@/i18n';
import { formatDuration } from '@/lib/dates';
import { confirm, notify } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { usesReps, usesWeight } from '@/lib/training';
import { spacing, useTheme } from '@/theme';

/** A completed workout: totals, every set, PR markers; repeat or save as template. */
export default function SessionDetail() {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, exercises } = useSessionDetail(id);
  const active = useActiveSession();

  if (!session || session.deleted_at) return <Screen><EmptyState icon="warning" title={t('workouts.notFound')} /></Screen>;

  const repeat = () => {
    if (active) return notify(t('workouts.alreadyActive'), t('workouts.finishCurrentFirst'));
    repeatWorkout(session.id);
    haptics.medium();
    router.push('/workout/active');
  };

  return (
    <Screen contentContainerStyle={{ gap: spacing.lg }}>
      <View>
        <Txt variant="title2">{session.name}</Txt>
        <Txt variant="subhead" color="textSecondary">{shortDate(session.started_at, true)} · {new Date(session.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Txt>
      </View>
      <Card style={{ flexDirection: 'row' }}>
        {[
          [t('workouts.duration'), formatDuration(session.duration_seconds ?? 0)],
          [t('workouts.volume'), u.weight(session.total_volume_kg ?? 0, 0)],
          [t('workouts.sets'), u.num(session.total_sets ?? 0)],
          [t('workouts.reps'), u.num(session.total_reps ?? 0)],
        ].map(([label, value]) => (
          <View key={label} style={{ flex: 1, alignItems: 'center' }}>
            <Txt variant="headline" tabular>{value}</Txt>
            <Txt variant="caption" color="textSecondary">{label}</Txt>
          </View>
        ))}
      </Card>
      {exercises.map(({ we, exercise, sets }) => {
        const type = exercise?.exercise_type ?? 'weight_reps';
        let n = 0;
        return (
          <Card key={we.id} style={{ gap: spacing.xs }} onPress={() => router.push(`/workout/exercise/${we.exercise_id}`)}>
            <Txt variant="headline" style={{ color: theme.primary }}>{exercise?.name ?? t('workouts.unknownExercise')}</Txt>
            {sets.map((s) => {
              if (s.set_type !== 'warmup') n++;
              const label = s.set_type === 'warmup' ? 'W' : s.set_type === 'drop' ? 'D' : s.set_type === 'failure' ? 'F' : String(n);
              return (
                <View key={s.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="subhead" tabular color={s.set_type === 'warmup' ? 'textTertiary' : 'text'}>
                    {label}. {usesReps(type) ? `${usesWeight(type) && s.weight_kg != null ? u.weight(s.weight_kg) + ' × ' : ''}${s.reps ?? 0}` : formatDuration(s.duration_seconds ?? 0)}
                  </Txt>
                  {s.is_pr ? <Txt variant="caption" style={{ color: theme.carbs }}>🏆 {t('workouts.pr')}</Txt> : null}
                </View>
              );
            })}
          </Card>
        );
      })}
      {session.notes ? <Card><Txt variant="subhead">{session.notes}</Txt></Card> : null}
      {session.healthkit_uuid ? <Txt variant="caption" color="textTertiary">{t('workouts.savedToHealth')}</Txt> : null}
      <Button icon="play" title={t('workouts.repeat')} onPress={repeat} />
      <Button variant="secondary" icon="list" title={t('workouts.saveAsTemplate')} onPress={() => { saveSessionAsTemplate(session.id, session.name); haptics.success(); notify(t('workouts.templateSaved')); }} />
      <Button
        variant="destructive"
        icon="trash"
        title={t('workouts.deleteWorkout')}
        onPress={async () => {
          if (await confirm(t('workouts.deleteWorkout'), t('workouts.deleteWorkoutMessage'), t('common.delete'))) {
            deleteWorkout(session.id);
            router.back();
          }
        }}
      />
    </Screen>
  );
}
