import type { ExerciseType, WorkoutSet } from '@/types/models';

/** Estimated one-rep max (Epley). Exact for a 1-rep set; less reliable above ~12 reps. */
export function estimateOneRepMax(weightKg: number, reps: number): number {
  if (!(weightKg > 0) || !(reps > 0)) return 0;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

export const usesWeight = (t: ExerciseType) => t === 'weight_reps' || t === 'weighted_bodyweight' || t === 'assisted_bodyweight';
export const usesReps = (t: ExerciseType) => t !== 'duration' && t !== 'distance_duration';

type SetLike = Pick<WorkoutSet, 'weight_kg' | 'reps' | 'completed' | 'set_type' | 'deleted_at'>;

export const isCountable = (s: SetLike) => s.completed && !s.deleted_at;

/** Volume = Σ weight × reps of completed sets (assisted weight does not add load). */
export function setVolume(s: SetLike, type: ExerciseType = 'weight_reps'): number {
  if (!isCountable(s) || type === 'assisted_bodyweight') return 0;
  return Math.max(0, (s.weight_kg ?? 0) * (s.reps ?? 0));
}

export function summarizeSets(sets: (SetLike & { exercise_type?: ExerciseType })[]) {
  let volume = 0;
  let count = 0;
  let reps = 0;
  for (const s of sets) {
    if (!isCountable(s)) continue;
    count++;
    reps += s.reps ?? 0;
    volume += setVolume(s, s.exercise_type);
  }
  return { volume: Math.round(volume * 10) / 10, sets: count, reps };
}

export interface ExerciseBests {
  maxWeight: number;
  maxE1rm: number;
  maxReps: number;
  maxSetVolume: number;
}
export const EMPTY_BESTS: ExerciseBests = { maxWeight: 0, maxE1rm: 0, maxReps: 0, maxSetVolume: 0 };

export function bestsFromSets(sets: SetLike[]): ExerciseBests {
  const b = { ...EMPTY_BESTS };
  for (const s of sets) {
    if (!isCountable(s) || s.set_type === 'warmup') continue;
    const w = s.weight_kg ?? 0;
    const r = s.reps ?? 0;
    b.maxWeight = Math.max(b.maxWeight, w);
    b.maxReps = Math.max(b.maxReps, r);
    b.maxE1rm = Math.max(b.maxE1rm, estimateOneRepMax(w, r));
    b.maxSetVolume = Math.max(b.maxSetVolume, w * r);
  }
  return b;
}

/**
 * Is this set a personal record versus everything before it?
 * Weighted exercises: heavier weight or higher estimated 1RM. Bodyweight: more reps.
 * A first-ever performance is not flagged (nothing to beat yet).
 */
export function isPersonalRecord(s: SetLike, prior: ExerciseBests, type: ExerciseType, hasHistory: boolean): boolean {
  if (!hasHistory || !isCountable(s) || s.set_type === 'warmup') return false;
  const w = s.weight_kg ?? 0;
  const r = s.reps ?? 0;
  if (type === 'bodyweight_reps') return r > prior.maxReps;
  if (type === 'assisted_bodyweight') return false;
  if (w <= 0 || r <= 0) return false;
  return w > prior.maxWeight || estimateOneRepMax(w, r) > prior.maxE1rm + 0.01;
}

/** Suggested warm-up ramp for a working weight, rounded to the plate increment. */
export function warmupRamp(workingKg: number, increment = 2.5): { weight_kg: number; reps: number }[] {
  if (workingKg < 30) return [];
  const steps: [number, number][] = [[0.4, 8], [0.6, 5], [0.8, 3]];
  return steps.map(([pct, reps]) => ({ weight_kg: Math.max(increment, Math.round((workingKg * pct) / increment) * increment), reps }));
}

/**
 * Weekly sets per muscle group: each completed working set counts 1 for the exercise's
 * primary muscle and 0.5 for each secondary muscle (a common way to credit compound lifts).
 */
export function setsPerMuscle(
  sets: { exerciseId: string; setType: string }[],
  lookup: (id: string) => { primary_muscle: string; secondary_muscles: string[] } | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sets) {
    if (s.setType === 'warmup') continue;
    const e = lookup(s.exerciseId);
    if (!e) continue;
    out[e.primary_muscle] = (out[e.primary_muscle] ?? 0) + 1;
    for (const m of e.secondary_muscles) if (m !== e.primary_muscle) out[m] = (out[m] ?? 0) + 0.5;
  }
  return out;
}
