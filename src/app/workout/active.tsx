import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Card, EmptyState, Icon, IconButton, Screen, TextField, Txt } from '@/components/ui';
import { writeWorkout } from '@/features/health';
import { useProfile, useUnits } from '@/features/profile';
import { restFor, useRestTimer } from '@/features/restTimer';
import {
  addSet, discardWorkout, finishWorkout, moveSessionExercise, previousPerformance, removeSessionExercise, removeSet, saveSessionAsTemplate,
  setExerciseRest, toggleSetCompleted, toggleSuperset, updateSet, useActiveSession, useSessionDetail, type FinishSummary, type SessionExercise,
} from '@/features/workouts';
import { isRTL } from '@/i18n';
import { formatDuration } from '@/lib/dates';
import { confirm, notify, showActions } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useNow } from '@/lib/useNow';
import { usesReps, usesWeight, warmupRamp } from '@/lib/training';
import { displayToKg, kgToDisplay, parseNumber, round } from '@/lib/units';
import { insertRow, updateRow } from '@/store/db';
import { radius, spacing, type as typeScale, useTheme } from '@/theme';
import type { ExerciseType, SetType, WorkoutSet } from '@/types/models';

const SET_TYPES: SetType[] = ['warmup', 'working', 'drop', 'failure'];
const REST_PRESETS = [30, 60, 90, 120, 150, 180, 240, 300];

export default function ActiveWorkout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const active = useActiveSession();
  const [summary, setSummary] = useState<FinishSummary | null>(null);
  const { session, exercises } = useSessionDetail(active?.id ?? summary?.session.id);
  const now = useNow(1000);
  const [finishing, setFinishing] = useState(false);

  if (summary) return <Summary summary={summary} />;
  if (!session || session.status !== 'active') {
    return (
      <Screen contentContainerStyle={{ paddingTop: insets.top + spacing.xl }}>
        <EmptyState icon="workouts" title={t('workouts.noActive')} actionLabel={t('common.close')} onAction={() => router.back()} />
      </Screen>
    );
  }

  const elapsed = Math.max(0, Math.round((now - Date.parse(session.started_at)) / 1000));
  const allSets = exercises.flatMap((e) => e.sets);
  const done = allSets.filter((s) => s.completed).length;

  const finish = async () => {
    if (done === 0) {
      notify(t('workouts.nothingCompleted'), t('workouts.nothingCompletedMessage'));
      return;
    }
    const pending = allSets.length - done;
    const ok = await confirm(
      t('workouts.finishTitle'),
      pending ? t('workouts.finishWithIncomplete', { count: pending }) : t('workouts.finishMessage'),
      t('workouts.finish'),
      false,
    );
    if (!ok) return;
    setFinishing(true);
    const result = finishWorkout(session.id);
    useRestTimer.getState().stop();
    if (result) {
      haptics.success();
      setSummary(result);
      void writeWorkout(result.session).catch(() => undefined);
    }
    setFinishing(false);
  };

  const menu = () =>
    showActions(session.name, [
      {
        label: t('workouts.saveAsTemplate'),
        onPress: () => {
          if (!exercises.length) return;
          saveSessionAsTemplate(session.id, session.name);
          haptics.success();
          notify(t('workouts.templateSaved'));
        },
      },
      {
        label: t('workouts.discard'),
        destructive: true,
        onPress: async () => {
          if (await confirm(t('workouts.discardTitle'), t('workouts.discardMessage'), t('workouts.discard'))) {
            useRestTimer.getState().stop();
            discardWorkout(session.id);
            router.back();
          }
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={{ paddingTop: insets.top + spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: theme.surface, borderBottomWidth: 0.5, borderColor: theme.separator }}>
        <IconButton icon="chevronDown" accessibilityLabel={t('workouts.minimize')} onPress={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Txt variant="headline" tabular testID="workout-elapsed">{formatDuration(elapsed)}</Txt>
          <Txt variant="caption" color="textSecondary">{t('workouts.setsDone', { done, total: allSets.length })}</Txt>
        </View>
        <IconButton icon="more" accessibilityLabel={t('common.more')} onPress={menu} />
        <Button testID="finish-workout" size="sm" full={false} title={t('workouts.finish')} loading={finishing} onPress={finish} />
      </View>
      <RestBar />
      <Screen keyboard contentContainerStyle={{ gap: spacing.lg, paddingBottom: insets.bottom + spacing.xxl }}>
        <TextInput
          value={session.name}
          onChangeText={(name) => updateRow('workout_sessions', session.id, { name })}
          accessibilityLabel={t('workouts.workoutName')}
          style={[typeScale.title2, { color: theme.text, textAlign: isRTL() ? 'right' : 'left' }]}
        />
        {exercises.map((ex, i) => (
          <ExerciseCard key={ex.we.id} ex={ex} index={i} count={exercises.length} sessionId={session.id} />
        ))}
        {!exercises.length ? <EmptyState icon="workouts" title={t('workouts.emptyWorkout')} message={t('workouts.emptyWorkoutHint')} /> : null}
        <Button testID="add-exercises" variant="tinted" icon="plus" title={t('workouts.addExercises')} onPress={() => router.push({ pathname: '/workout/exercises', params: { mode: 'session', id: session.id } })} />
        <TextField label={t('workouts.notes')} value={session.notes ?? ''} onChangeText={(notes) => updateRow('workout_sessions', session.id, { notes })} multiline placeholder={t('common.optional')} />
      </Screen>
    </View>
  );
}

function RestBar() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { endsAt, duration, adjust, stop } = useRestTimer();
  const now = useNow(250, !!endsAt);
  useEffect(() => {
    if (!endsAt) return;
    // Fire exactly when the rest ends (the interval above only drives the display).
    const id = setTimeout(() => {
      haptics.success();
      stop();
    }, Math.max(0, endsAt - Date.now()));
    return () => clearTimeout(id);
  }, [endsAt, stop]);
  if (!endsAt) return null;
  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const progress = duration ? 1 - remaining / duration : 1;
  return (
    <View testID="rest-timer" style={{ backgroundColor: theme.strengthSoft, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Icon name="timer" color={theme.strength} />
        <Txt variant="headline" tabular style={{ flex: 1, color: theme.strength }} accessibilityLiveRegion="polite">{t('workouts.rest', { time: formatDuration(remaining) })}</Txt>
        <Button size="sm" variant="secondary" full={false} title="−15" accessibilityLabel={t('workouts.restMinus15')} onPress={() => adjust(-15)} />
        <Button size="sm" variant="secondary" full={false} title="+15" accessibilityLabel={t('workouts.restPlus15')} onPress={() => adjust(15)} />
        <Button size="sm" variant="plain" full={false} title={t('workouts.skip')} onPress={stop} />
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.track, overflow: 'hidden' }}>
        <View style={{ width: `${Math.min(100, progress * 100)}%`, height: 4, backgroundColor: theme.strength }} />
      </View>
    </View>
  );
}

function ExerciseCard({ ex, index, count, sessionId }: { ex: SessionExercise; index: number; count: number; sessionId: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const profile = useProfile();
  const { we, exercise, sets } = ex;
  const type: ExerciseType = exercise?.exercise_type ?? 'weight_reps';
  const previous = previousPerformance(we.exercise_id, sessionId);
  const showPrevious = profile.workout_prefs.show_previous !== false;
  const rest = restFor(we.rest_seconds);

  const menu = () =>
    showActions(exercise?.name ?? '', [
      ...(index > 0 ? [{ label: t('workouts.moveUp'), onPress: () => moveSessionExercise(we, -1) }] : []),
      ...(index < count - 1 ? [{ label: t('workouts.moveDown'), onPress: () => moveSessionExercise(we, 1) }] : []),
      ...(we.superset_group != null ? [{ label: t('workouts.unlinkSuperset'), onPress: () => toggleSuperset(we) }] : index < count - 1 ? [{ label: t('workouts.supersetWithNext'), onPress: () => toggleSuperset(we) }] : []),
      {
        label: t('workouts.restTime', { time: formatDuration(rest) }),
        onPress: () => showActions(t('workouts.restTimeTitle'), [...REST_PRESETS.map((s) => ({ label: formatDuration(s), onPress: () => setExerciseRest(we, s) })), { label: t('workouts.restOff'), onPress: () => setExerciseRest(we, 0) }]),
      },
      ...(usesWeight(type)
        ? [{
            label: t('workouts.addWarmups'),
            onPress: () => {
              const working = sets.find((s) => s.set_type !== 'warmup' && s.weight_kg);
              if (!working?.weight_kg) return notify(t('workouts.warmupNeedsWeight'));
              const ramp = warmupRamp(working.weight_kg, profile.unit_weight === 'lb' ? displayToKg(5, 'lb') : 2.5);
              // Insert warm-ups before the working sets by shifting indexes.
              sets.forEach((s, i) => updateSet(s.id, { set_index: i + ramp.length }));
              ramp.forEach((r, i) => addWarmup(we.session_id, we.id, i, r.weight_kg, r.reps));
            },
          }]
        : []),
      { label: t('workouts.exerciseDetails'), onPress: () => router.push(`/workout/exercise/${we.exercise_id}`) },
      { label: t('workouts.removeExercise'), destructive: true, onPress: () => removeSessionExercise(we) },
    ]);

  let workingNo = 0;
  return (
    <Card padded={false} style={{ borderStartWidth: we.superset_group != null ? 4 : 0, borderStartColor: theme.strength }} testID={`exercise-card-${exercise?.name}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm }}>
        <Pressable style={{ flex: 1 }} onPress={() => router.push(`/workout/exercise/${we.exercise_id}`)} accessibilityRole="button">
          <Txt variant="headline" style={{ color: theme.primary }}>{exercise?.name ?? t('workouts.unknownExercise')}</Txt>
          <Txt variant="caption" color="textSecondary">
            {exercise ? t(`muscles.${exercise.primary_muscle}`) : ''}
            {we.superset_group != null ? ` · ${t('workouts.superset')}` : ''}
            {rest ? ` · ${t('workouts.restShort', { time: formatDuration(rest) })}` : ''}
          </Txt>
        </Pressable>
        <IconButton icon="more" accessibilityLabel={t('workouts.exerciseOptions')} onPress={menu} />
      </View>
      <View style={{ flexDirection: 'row', paddingHorizontal: spacing.lg, paddingBottom: 4, gap: spacing.sm }}>
        <Txt variant="caption2" color="textTertiary" style={{ width: 34 }}>{t('workouts.set')}</Txt>
        {showPrevious ? <Txt variant="caption2" color="textTertiary" style={{ flex: 1.4 }}>{t('workouts.previous')}</Txt> : null}
        {usesWeight(type) ? <Txt variant="caption2" color="textTertiary" style={{ flex: 1, textAlign: 'center' }}>{type === 'assisted_bodyweight' ? `−${u.weightLabel}` : type === 'weighted_bodyweight' ? `+${u.weightLabel}` : u.weightLabel}</Txt> : null}
        {usesReps(type) ? <Txt variant="caption2" color="textTertiary" style={{ flex: 1, textAlign: 'center' }}>{t('workouts.reps')}</Txt> : null}
        {type === 'distance_duration' ? <Txt variant="caption2" color="textTertiary" style={{ flex: 1, textAlign: 'center' }}>{t('units.m')}</Txt> : null}
        {!usesReps(type) ? <Txt variant="caption2" color="textTertiary" style={{ flex: 1, textAlign: 'center' }}>{t('units.min')}</Txt> : null}
        <View style={{ width: 40 }} />
      </View>
      {sets.map((s, i) => {
        if (s.set_type !== 'warmup') workingNo++;
        return <SetRow key={s.id} set={s} label={s.set_type === 'warmup' ? 'W' : s.set_type === 'drop' ? 'D' : s.set_type === 'failure' ? 'F' : String(workingNo)} prev={previous[i]} showPrevious={showPrevious} type={type} rest={rest} exerciseName={exercise?.name ?? ''} />;
      })}
      <View style={{ flexDirection: 'row', padding: spacing.md, gap: spacing.sm }}>
        <Button testID={`add-set-${exercise?.name}`} style={{ flex: 1 }} size="sm" variant="secondary" icon="plus" title={t('workouts.addSet')} onPress={() => { haptics.tap(); addSet(we); }} />
      </View>
    </Card>
  );
}

function addWarmup(sessionId: string, weId: string, index: number, weightKg: number, reps: number) {
  insertRow('workout_sets', {
    session_id: sessionId, workout_exercise_id: weId, set_index: index, set_type: 'warmup', weight_kg: weightKg, reps,
    duration_seconds: null, distance_m: null, rpe: null, completed: false, completed_at: null, is_pr: false,
  });
}

/** Small numeric cell that keeps raw text while typing. */
function Cell({ value, onChange, decimals, testID, label, placeholder }: { value: number | null; onChange: (v: number | null) => void; decimals: number; testID?: string; label: string; placeholder?: string }) {
  const theme = useTheme();
  const [text, setText] = useState(value == null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  // Sync with outside changes (e.g. "use previous") without clobbering what is being typed.
  if (value !== seen) {
    setSeen(value);
    if (parseNumber(text) !== value) setText(value == null ? '' : String(value));
  }
  return (
    <TextInput
      testID={testID}
      value={text}
      accessibilityLabel={label}
      placeholder={placeholder}
      placeholderTextColor={theme.textTertiary}
      onChangeText={(v) => {
        setText(v);
        const n = parseNumber(v);
        if (v.trim() === '') onChange(null);
        else if (n != null && n >= 0) onChange(decimals ? round(n, decimals) : Math.round(n));
      }}
      keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
      selectTextOnFocus
      style={[typeScale.body, { flex: 1, minWidth: 0, textAlign: 'center', backgroundColor: theme.surfaceMuted, borderRadius: radius.sm, paddingVertical: 6, color: theme.text, fontVariant: ['tabular-nums'] }]}
    />
  );
}

function SetRow({ set, label, prev, showPrevious, type, rest, exerciseName }: { set: WorkoutSet; label: string; prev: WorkoutSet | undefined; showPrevious: boolean; type: ExerciseType; rest: number; exerciseName: string }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const u = useUnits();
  const startRest = useRestTimer((s) => s.start);
  const prevText = prev
    ? usesReps(type)
      ? `${usesWeight(type) && prev.weight_kg != null ? `${u.num(u.weightValue(prev.weight_kg), 1)} × ` : ''}${prev.reps ?? '–'}`
      : formatDuration(prev.duration_seconds ?? 0)
    : '–';
  const typeColor = set.set_type === 'warmup' ? theme.carbs : set.set_type === 'drop' ? theme.protein : set.set_type === 'failure' ? theme.danger : theme.text;

  const onCheck = () => {
    if (!set.completed && usesReps(type) && !set.reps) {
      // Fill from "previous" when empty, like most trackers; otherwise ask for reps.
      if (prev?.reps) updateSet(set.id, { reps: prev.reps, weight_kg: set.weight_kg ?? prev.weight_kg });
      else return notify(t('workouts.enterReps'));
    }
    const nowDone = toggleSetCompleted(set);
    if (nowDone) {
      haptics.success();
      if (rest > 0 && set.set_type !== 'warmup') startRest(rest);
    } else haptics.light();
  };

  return (
    <View testID={`set-row-${exerciseName}-${set.set_index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 5, backgroundColor: set.completed ? theme.strengthSoft : 'transparent' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workouts.setTypeA11y', { type: t(`setTypes.${set.set_type}`) })}
        onPress={() =>
          showActions(t('workouts.setType'), [
            ...SET_TYPES.map((st) => ({ label: t(`setTypes.${st}`), onPress: () => updateSet(set.id, { set_type: st }) })),
            { label: t('workouts.removeSet'), destructive: true, onPress: () => removeSet(set) },
          ])
        }
        style={{ width: 34, height: 30, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceMuted }}>
        <Txt variant="subhead" weight="700" style={{ color: typeColor }}>{label}</Txt>
      </Pressable>
      {showPrevious ? (
        <Pressable
          style={{ flex: 1.4, minWidth: 0 }}
          disabled={!prev}
          accessibilityLabel={t('workouts.usePrevious', { value: prevText })}
          onPress={() => prev && updateSet(set.id, { weight_kg: prev.weight_kg, reps: prev.reps, duration_seconds: prev.duration_seconds, distance_m: prev.distance_m })}>
          <Txt variant="footnote" color="textTertiary" tabular numberOfLines={1}>{prevText}</Txt>
        </Pressable>
      ) : null}
      {usesWeight(type) ? (
        <Cell testID={`weight-${exerciseName}-${set.set_index}`} label={t('workouts.weight')} decimals={2} value={set.weight_kg == null ? null : round(kgToDisplay(set.weight_kg, u.weightUnit), 2)} onChange={(v) => updateSet(set.id, { weight_kg: v == null ? null : round(displayToKg(v, u.weightUnit), 3) })} />
      ) : null}
      {usesReps(type) ? <Cell testID={`reps-${exerciseName}-${set.set_index}`} label={t('workouts.reps')} decimals={0} value={set.reps} onChange={(v) => updateSet(set.id, { reps: v })} /> : null}
      {type === 'distance_duration' ? <Cell label={t('workouts.distance')} decimals={0} value={set.distance_m} onChange={(v) => updateSet(set.id, { distance_m: v })} /> : null}
      {!usesReps(type) ? (
        <Cell label={t('workouts.durationMin')} decimals={2} value={set.duration_seconds == null ? null : round(set.duration_seconds / 60, 2)} onChange={(v) => updateSet(set.id, { duration_seconds: v == null ? null : Math.round(v * 60) })} />
      ) : null}
      <Pressable
        testID={`complete-${exerciseName}-${set.set_index}`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: set.completed }}
        accessibilityLabel={t('workouts.completeSet')}
        onPress={onCheck}
        style={{ width: 40, height: 32, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: set.completed ? theme.activity : theme.surfaceMuted }}>
        <Icon name="check" size={16} color={set.completed ? '#fff' : theme.textTertiary} weight="bold" />
      </Pressable>
    </View>
  );
}

function Summary({ summary }: { summary: FinishSummary }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const u = useUnits();
  const s = summary.session;
  const stat = (label: string, value: string) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <Txt variant="title3" tabular>{value}</Txt>
      <Txt variant="caption" color="textSecondary">{label}</Txt>
    </View>
  );
  return (
    <ScrollView testID="workout-summary" style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: insets.top + spacing.xl, gap: spacing.lg }}>
      <View style={{ alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: theme.strengthSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="trophy" size={36} color={theme.strength} />
        </View>
        <Txt variant="title1" testID="workout-complete">{t('workouts.complete')}</Txt>
        <Txt variant="subhead" color="textSecondary">{s.name}</Txt>
      </View>
      <Card style={{ flexDirection: 'row' }}>
        {stat(t('workouts.duration'), formatDuration(s.duration_seconds ?? 0))}
        {stat(t('workouts.volume'), u.weight(s.total_volume_kg ?? 0, 0))}
        {stat(t('workouts.sets'), u.num(s.total_sets ?? 0))}
        {stat(t('workouts.reps'), u.num(s.total_reps ?? 0))}
      </Card>
      {summary.prs.length ? (
        <Card style={{ gap: spacing.sm }}>
          <Txt variant="headline">{t('workouts.newPrs', { count: summary.prs.length })}</Txt>
          {summary.prs.map((pr, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Icon name="trophy" size={16} color={theme.carbs} />
              <Txt variant="body" style={{ flex: 1 }}>{pr.exerciseName}</Txt>
              <Txt variant="subhead" color="textSecondary" tabular>{pr.weight_kg != null ? `${u.weight(pr.weight_kg)} × ${pr.reps ?? 0}` : `${pr.reps ?? 0} ${t('workouts.reps')}`}</Txt>
            </View>
          ))}
        </Card>
      ) : null}
      {summary.discardedSets ? <Txt variant="footnote" color="textSecondary" align="center">{t('workouts.discardedSets', { count: summary.discardedSets })}</Txt> : null}
      <Button testID="summary-done" title={t('common.done')} onPress={() => router.back()} />
      <Button variant="plain" title={t('workouts.viewDetails')} onPress={() => router.replace(`/workout/session/${s.id}`)} />
    </ScrollView>
  );
}
