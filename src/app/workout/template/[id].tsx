import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, Card, EmptyState, IconButton, Screen, Stepper, TextField, Txt } from '@/components/ui';
import { useUnits } from '@/features/profile';
import {
  getExercise, moveTemplateExercise, removeTemplateExercise, startWorkout, updateTemplateExercise, useActiveSession, useTemplateExercises,
} from '@/features/workouts';
import { formatDuration } from '@/lib/dates';
import { notify, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useDb, updateRow } from '@/store/db';
import { spacing, useTheme } from '@/theme';
import type { TemplateSet, WorkoutTemplateExercise } from '@/types/models';

const REST_PRESETS = [60, 90, 120, 180, 240];

/** Edit a routine: name, exercises (order, sets, target reps, rest, supersets). */
export default function TemplateEditor() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tpl = useDb((s) => s.workout_templates[id]);
  const items = useTemplateExercises(id);
  const active = useActiveSession();

  if (!tpl || tpl.deleted_at) return <Screen><EmptyState icon="warning" title={t('workouts.templateNotFound')} /></Screen>;

  return (
    <Screen keyboard contentContainerStyle={{ gap: spacing.lg }}>
      <TextField testID="template-name" label={t('workouts.templateName')} value={tpl.name} onChangeText={(name) => updateRow('workout_templates', tpl.id, { name })} />
      {items.length ? items.map((te, i) => <TemplateExerciseCard key={te.id} te={te} index={i} count={items.length} />) : <EmptyState icon="list" title={t('workouts.templateEmpty')} />}
      <Button variant="tinted" icon="plus" title={t('workouts.addExercises')} onPress={() => router.push({ pathname: '/workout/exercises', params: { mode: 'template', id: tpl.id } })} />
      <Button
        icon="play"
        disabled={!items.length}
        title={t('workouts.startWorkout')}
        onPress={() => {
          if (active) return notify(t('workouts.alreadyActive'), t('workouts.finishCurrentFirst'));
          startWorkout({ name: tpl.name, templateId: tpl.id });
          haptics.medium();
          router.push('/workout/active');
        }}
      />
    </Screen>
  );
}

function TemplateExerciseCard({ te, index, count }: { te: WorkoutTemplateExercise; index: number; count: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const ex = getExercise(te.exercise_id);
  const working = te.sets.filter((s) => s.type !== 'warmup');
  const reps = working[0]?.reps ?? 8;
  const setSets = (n: number, r = reps) => {
    const warm = te.sets.filter((s) => s.type === 'warmup');
    const next: TemplateSet[] = [...warm, ...Array.from({ length: n }, (_, i) => ({ type: 'working' as const, weight_kg: working[i]?.weight_kg ?? null, reps: r }))];
    updateTemplateExercise(te.id, { sets: next });
  };
  return (
    <Card style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Txt variant="headline">{ex?.name ?? t('workouts.unknownExercise')}</Txt>
          <Txt variant="caption" color="textSecondary">
            {ex ? t(`muscles.${ex.primary_muscle}`) : ''} · {t('workouts.restShort', { time: formatDuration(te.rest_seconds ?? 90) })}
            {working[0]?.weight_kg ? ` · ${u.weight(working[0].weight_kg)}` : ''}
          </Txt>
        </View>
        <IconButton
          icon="more"
          accessibilityLabel={t('workouts.exerciseOptions')}
          onPress={() =>
            showActions(ex?.name ?? '', [
              ...(index > 0 ? [{ label: t('workouts.moveUp'), onPress: () => moveTemplateExercise(te, -1) }] : []),
              ...(index < count - 1 ? [{ label: t('workouts.moveDown'), onPress: () => moveTemplateExercise(te, 1) }] : []),
              { label: t('workouts.restTimeTitle'), onPress: () => showActions(t('workouts.restTimeTitle'), REST_PRESETS.map((s) => ({ label: formatDuration(s), onPress: () => updateTemplateExercise(te.id, { rest_seconds: s }) }))) },
              { label: t('workouts.removeExercise'), destructive: true, onPress: () => removeTemplateExercise(te) },
            ])
          }
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt variant="subhead" color="textSecondary">{t('workouts.sets')}</Txt>
        <Stepper value={working.length} min={1} max={10} onChange={(n) => setSets(n)} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt variant="subhead" color="textSecondary">{t('workouts.targetReps')}</Txt>
        <Stepper value={reps} min={1} max={50} onChange={(r) => setSets(working.length || 1, r)} />
      </View>
      <View style={{ height: 0.5, backgroundColor: theme.separator }} />
      <Txt variant="caption" color="textTertiary">{t('workouts.templateWeightHint')}</Txt>
    </Card>
  );
}
