import { useMemo } from 'react';

import exerciseData from '@/data/exercises.json';
import { nowIso, toDateKey } from '@/lib/dates';
import { bestsFromSets, estimateOneRepMax, EMPTY_BESTS, isPersonalRecord, summarizeSets, type ExerciseBests } from '@/lib/training';
import { buildInsert, buildUpdate, commit, getRows, insertRow, updateRow, useDb, useRows, type Change } from '@/store/db';
import type {
  CustomExercise, Exercise, MuscleGroup, SetType, SplitType, TemplateSet, WorkoutExercise, WorkoutSession, WorkoutSet, WorkoutTemplate, WorkoutTemplateExercise,
} from '@/types/models';

// ---------------------------------------------------------------------------------------
// Exercise catalogue: bundled library (free-exercise-db, public domain) + user's custom exercises
// ---------------------------------------------------------------------------------------
export const BUILTIN_EXERCISES: Exercise[] = (exerciseData as Omit<Exercise, 'user_id' | 'source'>[]).map((e) => ({
  ...e,
  user_id: null,
  source: 'free-exercise-db' as const,
}));
const BUILTIN_BY_ID = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
const BUILTIN_BY_REF = new Map(BUILTIN_EXERCISES.map((e) => [e.source_ref!, e]));

export function getExercise(id: string): Exercise | undefined {
  return BUILTIN_BY_ID.get(id) ?? (useDb.getState().exercise_library[id] as CustomExercise | undefined);
}

export function useExercises(): Exercise[] {
  const custom = useRows('exercise_library');
  return useMemo(() => [...custom, ...BUILTIN_EXERCISES].sort((a, b) => a.name.localeCompare(b.name)), [custom]);
}

export function useExercise(id: string | undefined): Exercise | undefined {
  const custom = useDb((s) => (id ? s.exercise_library[id] : undefined));
  return id ? BUILTIN_BY_ID.get(id) ?? (custom && !custom.deleted_at ? custom : undefined) : undefined;
}

export function createCustomExercise(data: Pick<Exercise, 'name' | 'primary_muscle' | 'secondary_muscles' | 'equipment' | 'exercise_type'> & { instructions?: string[] }) {
  return insertRow('exercise_library', {
    name: data.name.trim(), name_ar: null, primary_muscle: data.primary_muscle, secondary_muscles: data.secondary_muscles,
    equipment: data.equipment, exercise_type: data.exercise_type, category: 'strength', level: null, mechanic: null,
    instructions: data.instructions ?? [], images: [], source: 'user', source_ref: null,
  });
}

/** Matches every word of the query in any order ("bench press medium" finds "Barbell Bench Press - Medium Grip"). */
export function searchExercises(list: Exercise[], query: string, muscle: MuscleGroup | 'all', equipment: string | 'all') {
  const words = query.toLowerCase().split(/[\s\-–,()/]+/).filter(Boolean);
  return list.filter((e) => {
    if (muscle !== 'all' && e.primary_muscle !== muscle) return false;
    if (equipment !== 'all' && e.equipment !== equipment) return false;
    if (!words.length) return true;
    const hay = `${e.name.toLowerCase()} ${e.name_ar ?? ''}`;
    return words.every((w) => hay.includes(w));
  });
}

// ---------------------------------------------------------------------------------------
// Session read models
// ---------------------------------------------------------------------------------------
export interface SessionExercise {
  we: WorkoutExercise;
  exercise: Exercise | undefined;
  sets: WorkoutSet[];
}

export function buildSessionDetail(
  sessionId: string,
  wes: Record<string, WorkoutExercise>,
  sets: Record<string, WorkoutSet>,
): SessionExercise[] {
  const exs = Object.values(wes).filter((w) => w.session_id === sessionId && !w.deleted_at).sort((a, b) => a.sort_order - b.sort_order);
  const allSets = Object.values(sets).filter((s) => s.session_id === sessionId && !s.deleted_at);
  return exs.map((we) => ({
    we,
    exercise: getExercise(we.exercise_id),
    sets: allSets.filter((s) => s.workout_exercise_id === we.id).sort((a, b) => a.set_index - b.set_index),
  }));
}

export function useSessionDetail(sessionId: string | undefined) {
  const wes = useDb((s) => s.workout_exercises);
  const sets = useDb((s) => s.workout_sets);
  const session = useDb((s) => (sessionId ? s.workout_sessions[sessionId] : undefined));
  const exercises = useMemo(() => (sessionId ? buildSessionDetail(sessionId, wes, sets) : []), [sessionId, wes, sets]);
  return { session, exercises };
}

export function useActiveSession(): WorkoutSession | undefined {
  const sessions = useRows('workout_sessions', (s) => s.status === 'active');
  return sessions.sort((a, b) => (a.started_at > b.started_at ? -1 : 1))[0];
}

export function useCompletedSessions(): WorkoutSession[] {
  const sessions = useRows('workout_sessions', (s) => s.status === 'completed');
  return useMemo(() => [...sessions].sort((a, b) => (a.started_at > b.started_at ? -1 : 1)), [sessions]);
}

/** Every completed set for an exercise, grouped by session (newest first). */
export function exerciseHistory(exerciseId: string, excludeSessionId?: string) {
  const s = useDb.getState();
  const sessions = s.workout_sessions;
  const wes = Object.values(s.workout_exercises).filter(
    (w) => w.exercise_id === exerciseId && !w.deleted_at && w.session_id !== excludeSessionId && sessions[w.session_id]?.status === 'completed' && !sessions[w.session_id]?.deleted_at,
  );
  const setsByWe = new Map<string, WorkoutSet[]>();
  for (const set of Object.values(s.workout_sets)) {
    if (set.deleted_at || !set.completed) continue;
    const list = setsByWe.get(set.workout_exercise_id);
    if (list) list.push(set);
    else setsByWe.set(set.workout_exercise_id, [set]);
  }
  return wes
    .map((we) => ({ session: sessions[we.session_id], we, sets: (setsByWe.get(we.id) ?? []).sort((a, b) => a.set_index - b.set_index) }))
    .filter((h) => h.sets.length > 0)
    .sort((a, b) => (a.session.started_at > b.session.started_at ? -1 : 1));
}

export function useExerciseHistory(exerciseId: string | undefined) {
  const sets = useDb((s) => s.workout_sets);
  const sessions = useDb((s) => s.workout_sessions);
  return useMemo(() => (exerciseId ? exerciseHistory(exerciseId) : []), [exerciseId, sets, sessions]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Sets from the most recent completed workout that included this exercise. */
export function previousPerformance(exerciseId: string, currentSessionId?: string): WorkoutSet[] {
  return exerciseHistory(exerciseId, currentSessionId)[0]?.sets ?? [];
}

export function priorBests(exerciseId: string, beforeIso: string, excludeSessionId?: string): { bests: ExerciseBests; hasHistory: boolean } {
  const hist = exerciseHistory(exerciseId, excludeSessionId).filter((h) => h.session.started_at < beforeIso);
  if (!hist.length) return { bests: EMPTY_BESTS, hasHistory: false };
  return { bests: bestsFromSets(hist.flatMap((h) => h.sets)), hasHistory: true };
}

// ---------------------------------------------------------------------------------------
// Session mutations
// ---------------------------------------------------------------------------------------
function planFromPrevious(exerciseId: string, count = 3): TemplateSet[] {
  const prev = previousPerformance(exerciseId).filter((s) => s.set_type !== 'warmup');
  if (prev.length) return prev.map((s) => ({ type: s.set_type, weight_kg: s.weight_kg, reps: s.reps }));
  return Array.from({ length: count }, () => ({ type: 'working' as SetType, weight_kg: null, reps: null }));
}

function buildExerciseWithSets(sessionId: string, exerciseId: string, sortOrder: number, plan: TemplateSet[], extra: Partial<WorkoutExercise> = {}): Change[] {
  const we = buildInsert('workout_exercises', {
    session_id: sessionId, exercise_id: exerciseId, sort_order: sortOrder, superset_group: extra.superset_group ?? null,
    rest_seconds: extra.rest_seconds ?? null, notes: extra.notes ?? null,
  });
  const changes: Change[] = [{ table: 'workout_exercises', row: we }];
  plan.forEach((p, i) => {
    changes.push({
      table: 'workout_sets',
      row: buildInsert('workout_sets', {
        session_id: sessionId, workout_exercise_id: we.id, set_index: i, set_type: p.type, weight_kg: p.weight_kg, reps: p.reps,
        duration_seconds: null, distance_m: null, rpe: null, completed: false, completed_at: null, is_pr: false,
      }),
    });
  });
  return changes;
}

export function startWorkout(opts: { name: string; templateId?: string | null }): WorkoutSession {
  const session = buildInsert('workout_sessions', {
    template_id: opts.templateId ?? null, name: opts.name, status: 'active', started_at: nowIso(), ended_at: null, duration_seconds: null,
    notes: null, total_volume_kg: null, total_sets: null, total_reps: null, healthkit_uuid: null,
  });
  const changes: Change[] = [{ table: 'workout_sessions', row: session }];
  if (opts.templateId) {
    const tes = getRows('workout_template_exercises').filter((t) => t.template_id === opts.templateId).sort((a, b) => a.sort_order - b.sort_order);
    tes.forEach((te, i) => {
      // Prefer what the user actually lifted last time; fall back to the template's plan.
      const prev = planFromPrevious(te.exercise_id, te.sets.length || 3);
      const plan = previousPerformance(te.exercise_id).length ? prev : te.sets.length ? te.sets : prev;
      changes.push(...buildExerciseWithSets(session.id, te.exercise_id, i, plan, te));
    });
    const tpl = useDb.getState().workout_templates[opts.templateId];
    if (tpl) changes.push({ table: 'workout_templates', row: buildUpdate('workout_templates', tpl.id, { last_used_at: nowIso() })! });
  }
  commit(changes);
  return session;
}

export function addExercisesToSession(sessionId: string, exerciseIds: string[]) {
  const existing = getRows('workout_exercises').filter((w) => w.session_id === sessionId);
  let order = existing.reduce((m, w) => Math.max(m, w.sort_order), -1) + 1;
  const changes: Change[] = [];
  for (const id of exerciseIds) changes.push(...buildExerciseWithSets(sessionId, id, order++, planFromPrevious(id, 1)));
  commit(changes);
}

export function addSet(we: WorkoutExercise, type: SetType = 'working') {
  const sets = getRows('workout_sets').filter((s) => s.workout_exercise_id === we.id).sort((a, b) => a.set_index - b.set_index);
  const last = sets[sets.length - 1];
  insertRow('workout_sets', {
    session_id: we.session_id, workout_exercise_id: we.id, set_index: (last?.set_index ?? -1) + 1, set_type: type,
    weight_kg: last?.weight_kg ?? null, reps: last?.reps ?? null, duration_seconds: last?.duration_seconds ?? null, distance_m: null, rpe: null,
    completed: false, completed_at: null, is_pr: false,
  });
}

export function updateSet(id: string, patch: Partial<WorkoutSet>) {
  updateRow('workout_sets', id, patch);
}

export function toggleSetCompleted(set: WorkoutSet) {
  const completed = !set.completed;
  updateRow('workout_sets', set.id, { completed, completed_at: completed ? nowIso() : null });
  return completed;
}

export function removeSet(set: WorkoutSet) {
  const siblings = getRows('workout_sets').filter((s) => s.workout_exercise_id === set.workout_exercise_id && s.id !== set.id).sort((a, b) => a.set_index - b.set_index);
  const changes: Change[] = [{ table: 'workout_sets', row: buildUpdate('workout_sets', set.id, { deleted_at: nowIso() })! }];
  siblings.forEach((s, i) => {
    if (s.set_index !== i) changes.push({ table: 'workout_sets', row: buildUpdate('workout_sets', s.id, { set_index: i })! });
  });
  commit(changes);
}

export function removeSessionExercise(we: WorkoutExercise) {
  const changes: Change[] = [{ table: 'workout_exercises', row: buildUpdate('workout_exercises', we.id, { deleted_at: nowIso() })! }];
  for (const s of getRows('workout_sets').filter((x) => x.workout_exercise_id === we.id)) {
    changes.push({ table: 'workout_sets', row: buildUpdate('workout_sets', s.id, { deleted_at: nowIso() })! });
  }
  commit(changes);
}

/** Moves an exercise up (-1) or down (+1) in the workout. */
export function moveSessionExercise(we: WorkoutExercise, direction: -1 | 1) {
  const list = getRows('workout_exercises').filter((w) => w.session_id === we.session_id).sort((a, b) => a.sort_order - b.sort_order);
  const i = list.findIndex((w) => w.id === we.id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  commit(list.map((w, idx) => ({ table: 'workout_exercises' as const, row: buildUpdate('workout_exercises', w.id, { sort_order: idx })! })).filter((c, idx) => list[idx].sort_order !== idx));
}

/** Links an exercise with the next one as a superset (or unlinks it). */
export function toggleSuperset(we: WorkoutExercise) {
  const list = getRows('workout_exercises').filter((w) => w.session_id === we.session_id).sort((a, b) => a.sort_order - b.sort_order);
  const i = list.findIndex((w) => w.id === we.id);
  const next = list[i + 1];
  if (we.superset_group != null) {
    const group = we.superset_group;
    const members = list.filter((w) => w.superset_group === group);
    // Unlinking a pair clears both; in a larger group only this exercise leaves.
    const targets = members.length <= 2 ? members : [we];
    commit(targets.map((w) => ({ table: 'workout_exercises' as const, row: buildUpdate('workout_exercises', w.id, { superset_group: null })! })));
    return;
  }
  if (!next) return;
  const group = next.superset_group ?? list.reduce((m, w) => Math.max(m, w.superset_group ?? 0), 0) + 1;
  commit([
    { table: 'workout_exercises', row: buildUpdate('workout_exercises', we.id, { superset_group: group })! },
    { table: 'workout_exercises', row: buildUpdate('workout_exercises', next.id, { superset_group: group })! },
  ]);
}

export function setExerciseRest(we: WorkoutExercise, seconds: number | null) {
  updateRow('workout_exercises', we.id, { rest_seconds: seconds });
}

export interface FinishSummary {
  session: WorkoutSession;
  prs: { exerciseName: string; weight_kg: number | null; reps: number | null; e1rm: number }[];
  discardedSets: number;
}

/**
 * Completes a workout: discards unfinished sets, flags personal records against all
 * earlier workouts, and stores totals.
 */
export function finishWorkout(sessionId: string, notes?: string | null, endedAt?: string): FinishSummary | null {
  const s = useDb.getState();
  const session = s.workout_sessions[sessionId];
  if (!session) return null;
  const detail = buildSessionDetail(sessionId, s.workout_exercises, s.workout_sets);
  const changes: Change[] = [];
  const prs: FinishSummary['prs'] = [];
  let discarded = 0;
  const countable: (WorkoutSet & { exercise_type?: Exercise['exercise_type'] })[] = [];
  for (const { we, exercise, sets } of detail) {
    const type = exercise?.exercise_type ?? 'weight_reps';
    const { bests, hasHistory } = priorBests(we.exercise_id, session.started_at, sessionId);
    let running = { ...bests };
    let kept = 0;
    let index = 0;
    for (const set of sets) {
      if (!set.completed) {
        changes.push({ table: 'workout_sets', row: buildUpdate('workout_sets', set.id, { deleted_at: nowIso() })! });
        discarded++;
        continue;
      }
      kept++;
      const isPr = isPersonalRecord(set, running, type, hasHistory);
      if (isPr) prs.push({ exerciseName: exercise?.name ?? '', weight_kg: set.weight_kg, reps: set.reps, e1rm: estimateOneRepMax(set.weight_kg ?? 0, set.reps ?? 0) });
      // Later sets in this workout must beat earlier ones too, not just history.
      const b = bestsFromSets([set]);
      running = {
        maxWeight: Math.max(running.maxWeight, b.maxWeight),
        maxE1rm: Math.max(running.maxE1rm, b.maxE1rm),
        maxReps: Math.max(running.maxReps, b.maxReps),
        maxSetVolume: Math.max(running.maxSetVolume, b.maxSetVolume),
      };
      if (isPr !== set.is_pr || set.set_index !== index) changes.push({ table: 'workout_sets', row: buildUpdate('workout_sets', set.id, { is_pr: isPr, set_index: index })! });
      countable.push({ ...set, exercise_type: type });
      index++;
    }
    if (kept === 0) changes.push({ table: 'workout_exercises', row: buildUpdate('workout_exercises', we.id, { deleted_at: nowIso() })! });
  }
  const totals = summarizeSets(countable);
  const ended = endedAt ?? nowIso();
  const updated = buildUpdate('workout_sessions', sessionId, {
    status: 'completed',
    ended_at: ended,
    duration_seconds: Math.max(0, Math.round((Date.parse(ended) - Date.parse(session.started_at)) / 1000)),
    total_volume_kg: totals.volume,
    total_sets: totals.sets,
    total_reps: totals.reps,
    notes: notes ?? session.notes,
  })!;
  changes.push({ table: 'workout_sessions', row: updated });
  commit(changes);
  return { session: updated, prs, discardedSets: discarded };
}

export function discardWorkout(sessionId: string) {
  const changes: Change[] = [{ table: 'workout_sessions', row: buildUpdate('workout_sessions', sessionId, { deleted_at: nowIso() })! }];
  for (const w of getRows('workout_exercises').filter((x) => x.session_id === sessionId)) changes.push({ table: 'workout_exercises', row: buildUpdate('workout_exercises', w.id, { deleted_at: nowIso() })! });
  for (const x of getRows('workout_sets').filter((y) => y.session_id === sessionId)) changes.push({ table: 'workout_sets', row: buildUpdate('workout_sets', x.id, { deleted_at: nowIso() })! });
  commit(changes);
}

export const deleteWorkout = discardWorkout;

// ---------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------
export function useTemplates(): WorkoutTemplate[] {
  const rows = useRows('workout_templates');
  return useMemo(() => [...rows].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)), [rows]);
}

export function useTemplateExercises(templateId: string | undefined): WorkoutTemplateExercise[] {
  const rows = useRows('workout_template_exercises', (t) => t.template_id === templateId, [templateId]);
  return useMemo(() => [...rows].sort((a, b) => a.sort_order - b.sort_order), [rows]);
}

export function createTemplate(name: string, split: SplitType = 'custom', exercises: { exerciseId: string; sets?: TemplateSet[] }[] = []): WorkoutTemplate {
  const order = getRows('workout_templates').reduce((m, t) => Math.max(m, t.sort_order), -1) + 1;
  const tpl = buildInsert('workout_templates', { name: name.trim(), split, notes: null, sort_order: order, last_used_at: null });
  const changes: Change[] = [{ table: 'workout_templates', row: tpl }];
  exercises.forEach((e, i) => {
    changes.push({
      table: 'workout_template_exercises',
      row: buildInsert('workout_template_exercises', {
        template_id: tpl.id, exercise_id: e.exerciseId, sort_order: i, superset_group: null, rest_seconds: null,
        sets: e.sets ?? [{ type: 'working', weight_kg: null, reps: 8 }, { type: 'working', weight_kg: null, reps: 8 }, { type: 'working', weight_kg: null, reps: 8 }],
        notes: null,
      }),
    });
  });
  commit(changes);
  return tpl;
}

export function addExercisesToTemplate(templateId: string, exerciseIds: string[]) {
  const existing = getRows('workout_template_exercises').filter((t) => t.template_id === templateId);
  let order = existing.reduce((m, t) => Math.max(m, t.sort_order), -1) + 1;
  commit(exerciseIds.map((exerciseId) => ({
    table: 'workout_template_exercises' as const,
    row: buildInsert('workout_template_exercises', {
      template_id: templateId, exercise_id: exerciseId, sort_order: order++, superset_group: null, rest_seconds: null,
      sets: [{ type: 'working', weight_kg: null, reps: 8 }, { type: 'working', weight_kg: null, reps: 8 }, { type: 'working', weight_kg: null, reps: 8 }],
      notes: null,
    }),
  })));
}

export function updateTemplateExercise(id: string, patch: Partial<WorkoutTemplateExercise>) {
  updateRow('workout_template_exercises', id, patch);
}

export function moveTemplateExercise(te: WorkoutTemplateExercise, direction: -1 | 1) {
  const list = getRows('workout_template_exercises').filter((t) => t.template_id === te.template_id).sort((a, b) => a.sort_order - b.sort_order);
  const i = list.findIndex((t) => t.id === te.id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  commit(list.map((t, idx) => ({ table: 'workout_template_exercises' as const, row: buildUpdate('workout_template_exercises', t.id, { sort_order: idx })! })));
}

export function removeTemplateExercise(te: WorkoutTemplateExercise) {
  updateRow('workout_template_exercises', te.id, { deleted_at: nowIso() });
}

export function deleteTemplate(id: string) {
  const changes: Change[] = [{ table: 'workout_templates', row: buildUpdate('workout_templates', id, { deleted_at: nowIso() })! }];
  for (const t of getRows('workout_template_exercises').filter((x) => x.template_id === id)) changes.push({ table: 'workout_template_exercises', row: buildUpdate('workout_template_exercises', t.id, { deleted_at: nowIso() })! });
  commit(changes);
}

export function saveSessionAsTemplate(sessionId: string, name: string): WorkoutTemplate {
  const s = useDb.getState();
  const detail = buildSessionDetail(sessionId, s.workout_exercises, s.workout_sets);
  return createTemplate(
    name,
    'custom',
    detail.map((d) => ({
      exerciseId: d.we.exercise_id,
      sets: (d.sets.length ? d.sets : [{ set_type: 'working', weight_kg: null, reps: null } as WorkoutSet]).map((x) => ({ type: x.set_type, weight_kg: x.weight_kg, reps: x.reps })),
    })),
  );
}

/** Starter programmes. Exercises come from the bundled library; users edit everything afterwards. */
export const SPLIT_PRESETS: Record<Exclude<SplitType, 'custom'>, { key: string; exercises: string[] }[]> = {
  upper_lower: [
    { key: 'upperA', exercises: ['Barbell_Bench_Press_-_Medium_Grip', 'Bent_Over_Barbell_Row', 'Standing_Military_Press', 'Wide-Grip_Lat_Pulldown', 'Barbell_Curl', 'Triceps_Pushdown'] },
    { key: 'lowerA', exercises: ['Barbell_Squat', 'Romanian_Deadlift', 'Leg_Press', 'Lying_Leg_Curls', 'Standing_Calf_Raises', 'Hanging_Leg_Raise'] },
    { key: 'upperB', exercises: ['Incline_Dumbbell_Press', 'Pullups', 'Dumbbell_Shoulder_Press', 'Seated_Cable_Rows', 'Hammer_Curls', 'Lying_Triceps_Press'] },
    { key: 'lowerB', exercises: ['Barbell_Deadlift', 'Front_Squat_Clean_Grip', 'Barbell_Hip_Thrust', 'Leg_Extensions', 'Seated_Calf_Raise', 'Cable_Crunch'] },
  ],
  push_pull_legs: [
    { key: 'push', exercises: ['Barbell_Bench_Press_-_Medium_Grip', 'Seated_Dumbbell_Press', 'Incline_Dumbbell_Press', 'Side_Lateral_Raise', 'Triceps_Pushdown', 'Dips_-_Triceps_Version'] },
    { key: 'pull', exercises: ['Barbell_Deadlift', 'Pullups', 'Seated_Cable_Rows', 'Face_Pull', 'Barbell_Curl', 'Hammer_Curls'] },
    { key: 'legs', exercises: ['Barbell_Squat', 'Romanian_Deadlift', 'Leg_Press', 'Lying_Leg_Curls', 'Standing_Calf_Raises', 'Plank'] },
  ],
  full_body: [
    { key: 'fullA', exercises: ['Barbell_Squat', 'Barbell_Bench_Press_-_Medium_Grip', 'Bent_Over_Barbell_Row', 'Standing_Military_Press', 'Plank'] },
    { key: 'fullB', exercises: ['Barbell_Deadlift', 'Incline_Dumbbell_Press', 'Pullups', 'Dumbbell_Lunges', 'Hanging_Leg_Raise'] },
  ],
};

export function createSplit(split: Exclude<SplitType, 'custom'>, nameFor: (key: string) => string): WorkoutTemplate[] {
  return SPLIT_PRESETS[split].map((day) =>
    createTemplate(
      nameFor(day.key),
      split,
      day.exercises.map((ref) => BUILTIN_BY_REF.get(ref)).filter((e): e is Exercise => !!e).map((e) => ({ exerciseId: e.id })),
    ),
  );
}

export const workoutDateKey = (s: WorkoutSession) => toDateKey(new Date(s.started_at));

/** Starts a new workout with the same exercises and set plan as a finished one. */
export function repeatWorkout(sessionId: string): WorkoutSession | null {
  const s = useDb.getState();
  const source = s.workout_sessions[sessionId];
  if (!source) return null;
  const detail = buildSessionDetail(sessionId, s.workout_exercises, s.workout_sets);
  const session = buildInsert('workout_sessions', {
    template_id: source.template_id, name: source.name, status: 'active', started_at: nowIso(), ended_at: null, duration_seconds: null,
    notes: null, total_volume_kg: null, total_sets: null, total_reps: null, healthkit_uuid: null,
  });
  const changes: Change[] = [{ table: 'workout_sessions', row: session }];
  detail.forEach((d, i) => {
    const plan: TemplateSet[] = d.sets.map((x) => ({ type: x.set_type, weight_kg: x.weight_kg, reps: x.reps }));
    changes.push(...buildExerciseWithSets(session.id, d.we.exercise_id, i, plan.length ? plan : [{ type: 'working', weight_kg: null, reps: null }], d.we));
  });
  commit(changes);
  return session;
}
