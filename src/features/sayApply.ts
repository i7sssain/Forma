import { nowIso } from '@/lib/dates';
import { buildInsert, commit, getRows, useDb, type Change } from '@/store/db';
import type { Exercise, FoodEntry, ISODate, MealType } from '@/types/models';

import { applyWorkout, type ExercisePlan, type ImportedWorkout } from './claudeImport';
import { toImportedExercise, type EntryFields, type WorkoutQuery } from './sayLog';
import { BUILTIN_EXERCISES, previousPerformance } from './workouts';

/** A food the user named that Forma didn't know yet, with the calories they entered for it. */
export interface NewFood {
  name: string;
  count: number;
  calories: number;
  protein_g: number | null;
  /** keep it in "My foods" so the next sentence finds it */
  save: boolean;
}

function sortOrders(date: ISODate, meal: MealType) {
  let next = getRows('food_entries').filter((e) => e.date === date && e.meal === meal).reduce((m, e) => Math.max(m, e.sort_order), -1) + 1;
  return () => next++;
}

/** Logs the confirmed foods in one change. Returns the new entries (for "undo"). */
export function logSaidFoods(known: EntryFields[], unknown: NewFood[], meal: MealType, date: ISODate): FoodEntry[] {
  const order = sortOrders(date, meal);
  const loggedAt = nowIso();
  const changes: Change[] = [];
  const entries: FoodEntry[] = [];
  const push = (fields: EntryFields) => {
    const row = buildInsert('food_entries', { ...fields, date, meal, sort_order: order(), logged_at: loggedAt });
    changes.push({ table: 'food_entries', row });
    entries.push(row);
  };
  known.forEach(push);
  for (const f of unknown) {
    const per = { calories: f.calories, protein_g: f.protein_g ?? 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null };
    let foodId: string | null = null;
    if (f.save) {
      const food = buildInsert('food_items', {
        name: f.name, name_ar: null, brand: null, brand_id: null, barcode: null, source: 'user', source_ref: null, is_verified: false, is_estimated: false,
        category: null, base_amount: 1, base_unit: 'serving', servings: [], notes: null, ...per,
      });
      changes.push({ table: 'food_items', row: food });
      foodId = food.id;
    }
    const k = f.count;
    push({
      food_item_id: foodId, recipe_id: null, name: f.name, brand: null, quantity: k, unit: 'serving', base_quantity: k,
      source: f.save ? 'user' : 'quick_add', is_verified: false, is_estimated: !f.save,
      calories: Math.round(f.calories * k), protein_g: Math.round((f.protein_g ?? 0) * k * 10) / 10, carbs_g: 0, fat_g: 0,
      fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null,
    });
  }
  commit(changes);
  return entries;
}

/** Exercises the user has trained before (their own history first when matching). */
export function doneExercises(): Exercise[] {
  const s = useDb.getState();
  const ids = new Set(Object.values(s.workout_exercises).filter((w) => !w.deleted_at).map((w) => w.exercise_id));
  const builtin = BUILTIN_EXERCISES.filter((e) => ids.has(e.id));
  const custom = Object.values(s.exercise_library).filter((e) => !e.deleted_at);
  return [...custom, ...builtin];
}

const WEIGHTED = new Set(['weight_reps', 'weighted_bodyweight']);

/** The weight to use when none was said: the last working weight for that exercise. */
export function lastWeight(exercise: Exercise | null): number | null {
  if (!exercise || !WEIGHTED.has(exercise.exercise_type)) return null;
  const prev = previousPerformance(exercise.id).filter((s) => s.set_type !== 'warmup' && s.weight_kg != null);
  return prev.length ? prev[prev.length - 1].weight_kg : null;
}

/** Logs the exercises as one finished workout that ends now (or at midday on an earlier day). */
export function logSaidWorkout(items: { query: WorkoutQuery; match: Exercise | null; fillWeight: number | null }[], name: string, date: ISODate): string {
  const plans: ExercisePlan[] = items.map(({ query, match, fillWeight }) => {
    const imported = toImportedExercise(query, match);
    if (query.weightMissing && fillWeight != null) imported.sets = imported.sets.map((s) => ({ ...s, weight_kg: fillWeight }));
    return { imported, match };
  });
  const workout: ImportedWorkout = { name, date, startTime: null, durationMin: null, notes: null, exercises: plans.map((p) => p.imported) };
  return applyWorkout(workout, plans);
}
