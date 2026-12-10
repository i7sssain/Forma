import { addDays, toDateKey } from '@/lib/dates';
import { useDb } from '@/store/db';
import type { FoodEntry, ISODate, MealType } from '@/types/models';

import { applyWorkout, type ExercisePlan, type ImportedWorkout } from './claudeImport';
import type { EntryFields } from './sayLog';
import { buildSessionDetail, getExercise } from './workouts';

/**
 * One-tap logging from the user's own history: "your usual breakfast" (foods eaten at that
 * meal on at least half of the recent days) and "same as last time". Only past entries are
 * copied, so the values are exactly what the user logged before.
 */
export interface MealSuggestion {
  kind: 'usual' | 'last';
  meal: MealType;
  /** day the "last" suggestion comes from */
  fromDate: ISODate | null;
  items: EntryFields[];
  calories: number;
}

const LOOKBACK_DAYS = 28;
const MIN_DAYS_FOR_USUAL = 3;

const keyOf = (e: FoodEntry) => (e.food_item_id ? `f:${e.food_item_id}` : e.recipe_id ? `r:${e.recipe_id}` : `n:${e.name.trim().toLowerCase()}`);

export function toFields(e: FoodEntry): EntryFields {
  const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, date: _date, meal: _m, sort_order: _s, logged_at: _l, ...fields } = e;
  return fields;
}

const total = (items: EntryFields[]) => Math.round(items.reduce((s, i) => s + i.calories, 0));

/** Suggestions for one meal on one day, from the 4 weeks before it. Pure. */
export function mealSuggestions(all: FoodEntry[], meal: MealType, date: ISODate): MealSuggestion[] {
  const since = addDays(date, -LOOKBACK_DAYS);
  const past = all.filter((e) => !e.deleted_at && e.meal === meal && e.date < date && e.date >= since);
  if (!past.length) return [];
  const byDay = new Map<ISODate, FoodEntry[]>();
  for (const e of past) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const days = [...byDay.keys()].sort().reverse();
  const order = (list: FoodEntry[]) => [...list].sort((a, b) => a.sort_order - b.sort_order || (a.logged_at < b.logged_at ? -1 : 1));

  const lastDay = days[0];
  const lastItems = order(byDay.get(lastDay)!);
  const out: MealSuggestion[] = [];

  if (days.length >= MIN_DAYS_FOR_USUAL) {
    const counts = new Map<string, number>();
    const latest = new Map<string, FoodEntry>();
    for (const d of days) {
      const seen = new Set<string>();
      for (const e of byDay.get(d)!) {
        const k = keyOf(e);
        if (!latest.has(k)) latest.set(k, e); // days are newest first
        if (seen.has(k)) continue;
        seen.add(k);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    const usual = [...counts.entries()].filter(([, n]) => n >= 2 && n / days.length >= 0.5).map(([k]) => latest.get(k)!);
    if (usual.length) {
      const items = order(usual).map(toFields);
      out.push({ kind: 'usual', meal, fromDate: null, items, calories: total(items) });
      const sameAsLast = usual.length === lastItems.length && lastItems.every((e) => usual.some((u) => keyOf(u) === keyOf(e)));
      if (sameAsLast) return out;
    }
  }
  const items = lastItems.map(toFields);
  out.push({ kind: 'last', meal, fromDate: lastDay, items, calories: total(items) });
  return out;
}

export const isYesterday = (d: ISODate | null, date: ISODate) => d === addDays(date, -1);

// ---------------------------------------------------------------------------------------
// Workouts
// ---------------------------------------------------------------------------------------
/** The most recent finished workout of each name (newest first), for "repeat". */
export function repeatableWorkouts(limit = 3) {
  const sessions = Object.values(useDb.getState().workout_sessions)
    .filter((s) => !s.deleted_at && s.status === 'completed')
    .sort((a, b) => (a.started_at > b.started_at ? -1 : 1));
  const seen = new Set<string>();
  const out = [];
  for (const s of sessions) {
    const k = s.name.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Logs a past workout again as already done, ending now (same exercises, sets, weights and
 * duration). For when the user trained without tracking it live.
 */
export function logRepeatAsDone(sessionId: string, now = new Date()): string | null {
  const s = useDb.getState();
  const source = s.workout_sessions[sessionId];
  if (!source) return null;
  const detail = buildSessionDetail(sessionId, s.workout_exercises, s.workout_sets).filter((d) => d.exercise);
  const plans: ExercisePlan[] = detail.map((d) => {
    const ex = d.exercise ?? getExercise(d.we.exercise_id)!;
    const sets = d.sets.filter((x) => x.completed);
    return {
      match: ex,
      imported: {
        name: ex.name, muscle: ex.primary_muscle, equipment: ex.equipment, exerciseType: ex.exercise_type,
        sets: sets.map((x) => ({ type: x.set_type, reps: x.reps, weight_kg: x.weight_kg, duration_seconds: x.duration_seconds, distance_m: x.distance_m })),
      },
    };
  }).filter((p) => p.imported.sets.length);
  if (!plans.length) return null;
  const durationMin = source.duration_seconds ? Math.round(source.duration_seconds / 60) : null;
  const workout: ImportedWorkout = { name: source.name, date: toDateKey(now), startTime: null, durationMin, notes: null, exercises: plans.map((p) => p.imported) };
  return applyWorkout(workout, plans, now);
}
