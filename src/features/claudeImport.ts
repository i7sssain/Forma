import AsyncStorage from '@react-native-async-storage/async-storage';

import { addDays, isValidDateKey, nowIso, today } from '@/lib/dates';
import { KG_PER_LB } from '@/lib/units';
import { buildInsert, commit, getRows, useDb, type Change } from '@/store/db';
import {
  MEALS, MUSCLE_GROUPS, type Exercise, type ExerciseType, type FoodEntry, type FoodItem, type ISODate, type MealType, type MuscleGroup, type SetType,
} from '@/types/models';

import { BUILTIN_EXERCISES, finishWorkout, searchExercises } from './workouts';

/**
 * "Add from Claude": the user describes what they ate or trained in a Claude chat, Claude
 * answers with a small JSON block (format below), the user pastes it into Forma, checks the
 * preview and confirms. Nothing is logged without that confirmation.
 *
 * Nutrition values in these blocks come from Claude, not from a food database, so every
 * food is stored as an estimate unless Claude copied it from a label the user provided.
 */

export const IMPORT_VERSION = 1;

// ---------------------------------------------------------------------------------------
// Instructions the user gives Claude once (Forma copies them to the clipboard)
// ---------------------------------------------------------------------------------------
export const CLAUDE_INSTRUCTIONS = `You help me log food and workouts in my app, Forma.

When I tell you what I ate or what training I did, reply with one short sentence in my language, then a code block that starts with \`\`\`forma and contains JSON in exactly this format:

\`\`\`forma
{
  "forma": 1,
  "foods": [
    {
      "name": "Chicken kabsa",
      "amount": "1 plate, about 400 g",
      "meal": "lunch",
      "date": "2026-12-09",
      "calories": 650,
      "protein_g": 35,
      "carbs_g": 80,
      "fat_g": 20,
      "fiber_g": 3,
      "from_label": false,
      "save": false
    }
  ],
  "workouts": [
    {
      "name": "Push day",
      "date": "2026-12-09",
      "start_time": "18:30",
      "duration_min": 50,
      "exercises": [
        { "name": "Barbell Bench Press", "muscle": "chest", "equipment": "barbell", "sets": [ { "reps": 10, "weight_kg": 60 }, { "reps": 8, "weight_kg": 65 } ] },
        { "name": "Push-ups", "muscle": "chest", "equipment": "bodyweight", "sets": [ { "reps": 20 } ] },
        { "name": "Plank", "muscle": "abs", "equipment": "bodyweight", "sets": [ { "duration_sec": 60 } ] }
      ]
    }
  ]
}
\`\`\`

Rules:
- Leave out "foods" or "workouts" when there is nothing of that kind.
- One food per item. Use separate items for separate foods (rice and chicken = 2 items) unless I ate them as one dish.
- "meal" is one of: breakfast, lunch, dinner, snacks.
- "date" is YYYY-MM-DD. Leave "date" out when I mean today; never guess the year.
- Calories and macros are for the whole amount I ate. Give your honest best estimate. If I give you values from a nutrition label, use them exactly and set "from_label": true.
- Set "save": true only when I ask you to save the food for later.
- Weights are in kg ("weight_kg"). If I give pounds, use "weight_lb" instead. Leave the weight out for bodyweight exercises.
- Use common exercise names (for example "Barbell Squat", "Dumbbell Bicep Curl", "Lat Pulldown"). "muscle" is one of: chest, back, shoulders, biceps, triceps, forearms, quadriceps, hamstrings, glutes, calves, abs. "equipment" is one of: barbell, dumbbell, machine, cable, bodyweight, kettlebell, band, other.
- Leave out "start_time" or "duration_min" if I didn't say.
- If something is unclear (how much, which day), ask me before writing the block.
- Never add things I didn't say I ate or did.`;

// ---------------------------------------------------------------------------------------
// Parsing (pure)
// ---------------------------------------------------------------------------------------
export interface ImportedFood {
  name: string;
  amount: string | null;
  meal: MealType;
  date: ISODate;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  fromLabel: boolean;
  save: boolean;
}

export interface ImportedSet {
  type: SetType;
  reps: number | null;
  weight_kg: number | null;
  duration_seconds: number | null;
  distance_m: number | null;
}

export interface ImportedExercise {
  name: string;
  muscle: MuscleGroup | null;
  equipment: string | null;
  exerciseType: ExerciseType | null;
  sets: ImportedSet[];
}

export interface ImportedWorkout {
  name: string;
  date: ISODate;
  startTime: string | null; // HH:MM
  durationMin: number | null;
  notes: string | null;
  exercises: ImportedExercise[];
}

export interface ParsedImport {
  foods: ImportedFood[];
  workouts: ImportedWorkout[];
  /** human-readable problems with individual items (those items are skipped) */
  problems: string[];
  /** stable fingerprint of the block, to warn when the same block is pasted twice */
  fingerprint: string;
}

export type ParseError = 'empty' | 'no_block' | 'bad_json' | 'nothing';

const MEAL_ALIASES: Record<string, MealType> = {
  breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', snack: 'snacks', snacks: 'snacks', supper: 'dinner',
  فطور: 'breakfast', إفطار: 'breakfast', غداء: 'lunch', عشاء: 'dinner', 'وجبة خفيفة': 'snacks', سناك: 'snacks',
};
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'ez_bar', 'medicine_ball', 'exercise_ball', 'other'];
const EXERCISE_TYPES: ExerciseType[] = ['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'distance_duration'];
const SET_TYPES: SetType[] = ['warmup', 'working', 'drop', 'failure'];

/** Meal that fits the current time of day (same rule as the Today screen). */
export function mealForNow(d = new Date()): MealType {
  const h = d.getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
}

/** Finds the JSON in Claude's reply: a ```forma block, any ``` block with JSON, or bare JSON. */
export function extractJson(text: string): string | null {
  const blocks = [...text.matchAll(/```[ \t]*([a-zA-Z]*)[^\n]*\n([\s\S]*?)```/g)];
  const forma = blocks.find((b) => b[1].toLowerCase() === 'forma') ?? blocks.find((b) => b[2].trim().startsWith('{'));
  if (forma) return forma[2].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : null;
}

function num(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : null;
}
function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null;
}
const round1 = (n: number) => Math.round(n * 10) / 10;

function parseDate(v: unknown, todayKey: ISODate): { date: ISODate } | { problem: string } {
  if (v == null || v === '' || v === 'today') return { date: todayKey };
  if (v === 'yesterday') return { date: addDays(todayKey, -1) };
  if (typeof v !== 'string' || !isValidDateKey(v)) return { problem: `date “${String(v)}” is not a valid date` };
  if (v > todayKey) return { problem: `date ${v} is in the future` };
  if (v < addDays(todayKey, -366)) return { problem: `date ${v} is more than a year ago` };
  return { date: v };
}

function parseFood(raw: Record<string, unknown>, todayKey: ISODate, defaultMeal: MealType): ImportedFood | string {
  const name = str(raw.name, 150);
  if (!name) return 'a food without a name';
  const calories = num(raw.calories ?? raw.kcal, 0, 10000);
  if (calories == null) return `${name}: calories missing or not a number`;
  const d = parseDate(raw.date, todayKey);
  if ('problem' in d) return `${name}: ${d.problem}`;
  const mealKey = typeof raw.meal === 'string' ? raw.meal.trim().toLowerCase() : '';
  return {
    name,
    amount: str(raw.amount ?? raw.portion ?? raw.serving, 60),
    meal: MEAL_ALIASES[mealKey] ?? (MEALS.includes(mealKey as MealType) ? (mealKey as MealType) : defaultMeal),
    date: d.date,
    calories: Math.round(calories),
    protein_g: round1(num(raw.protein_g ?? raw.protein, 0, 1000) ?? 0),
    carbs_g: round1(num(raw.carbs_g ?? raw.carbs, 0, 1000) ?? 0),
    fat_g: round1(num(raw.fat_g ?? raw.fat, 0, 1000) ?? 0),
    fiber_g: (() => {
      const f = num(raw.fiber_g ?? raw.fiber, 0, 500);
      return f == null ? null : round1(f);
    })(),
    fromLabel: raw.from_label === true,
    save: raw.save === true,
  };
}

function parseSet(raw: Record<string, unknown>): ImportedSet | null {
  const lb = num(raw.weight_lb, 0, 3000);
  const kg = num(raw.weight_kg ?? raw.weight, 0, 1500) ?? (lb != null ? round1(lb * KG_PER_LB) : null);
  const reps = num(raw.reps, 0, 1000);
  const durationMin = num(raw.duration_min, 0, 1440);
  const duration = num(raw.duration_sec ?? raw.duration_seconds, 0, 86400) ?? (durationMin != null ? Math.round(durationMin * 60) : null);
  const km = num(raw.distance_km, 0, 1000);
  const distance = num(raw.distance_m, 0, 1_000_000) ?? (km != null ? Math.round(km * 1000) : null);
  if (reps == null && duration == null && distance == null) return null;
  const type = typeof raw.type === 'string' && SET_TYPES.includes(raw.type as SetType) ? (raw.type as SetType) : 'working';
  return { type, reps: reps == null ? null : Math.round(reps), weight_kg: kg == null ? null : round1(kg), duration_seconds: duration == null ? null : Math.round(duration), distance_m: distance };
}

function parseExercise(raw: Record<string, unknown>): ImportedExercise | string {
  const name = str(raw.name, 110);
  if (!name) return 'an exercise without a name';
  let sets: ImportedSet[] = [];
  if (Array.isArray(raw.sets)) {
    sets = raw.sets.filter((s): s is Record<string, unknown> => !!s && typeof s === 'object').map(parseSet).filter((s): s is ImportedSet => !!s);
  } else {
    // Compact form: { "sets": 3, "reps": 10, "weight_kg": 60 }
    const count = num(raw.sets, 1, 50);
    const one = parseSet(raw);
    if (count && one) sets = Array.from({ length: Math.round(count) }, () => ({ ...one }));
  }
  if (!sets.length) return `${name}: no sets with reps, time or distance`;
  const muscle = typeof raw.muscle === 'string' && MUSCLE_GROUPS.includes(raw.muscle.toLowerCase() as MuscleGroup) ? (raw.muscle.toLowerCase() as MuscleGroup) : null;
  const equipment = typeof raw.equipment === 'string' && EQUIPMENT.includes(raw.equipment.toLowerCase()) ? raw.equipment.toLowerCase() : null;
  const exerciseType = typeof raw.type === 'string' && EXERCISE_TYPES.includes(raw.type as ExerciseType) ? (raw.type as ExerciseType) : null;
  return { name, muscle, equipment, exerciseType, sets };
}

function parseWorkout(raw: Record<string, unknown>, todayKey: ISODate, problems: string[]): ImportedWorkout | string {
  const name = str(raw.name, 120) ?? 'Workout';
  const d = parseDate(raw.date, todayKey);
  if ('problem' in d) return `${name}: ${d.problem}`;
  const exercises: ImportedExercise[] = [];
  for (const e of Array.isArray(raw.exercises) ? raw.exercises : []) {
    if (!e || typeof e !== 'object') continue;
    const parsed = parseExercise(e as Record<string, unknown>);
    if (typeof parsed === 'string') problems.push(`${name}: ${parsed}`);
    else exercises.push(parsed);
  }
  if (!exercises.length) return `${name}: no exercises`;
  const time = typeof raw.start_time === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.start_time.trim()) ? raw.start_time.trim().padStart(5, '0') : null;
  const duration = num(raw.duration_min, 1, 1440);
  return { name, date: d.date, startTime: time, durationMin: duration == null ? null : Math.round(duration), notes: str(raw.notes, 500), exercises };
}

function fingerprintOf(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function parseClaudeReply(text: string, opts: { today?: ISODate; now?: Date } = {}): ParsedImport | { error: ParseError } {
  if (!text.trim()) return { error: 'empty' };
  const json = extractJson(text);
  if (!json) return { error: 'no_block' };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { error: 'bad_json' };
  }
  if (Array.isArray(data)) data = { foods: data };
  if (!data || typeof data !== 'object') return { error: 'bad_json' };
  const obj = data as Record<string, unknown>;
  const todayKey = opts.today ?? today();
  const defaultMeal = mealForNow(opts.now);
  const problems: string[] = [];
  const foods: ImportedFood[] = [];
  const workouts: ImportedWorkout[] = [];
  for (const f of Array.isArray(obj.foods) ? obj.foods : []) {
    if (!f || typeof f !== 'object') continue;
    const parsed = parseFood(f as Record<string, unknown>, todayKey, defaultMeal);
    if (typeof parsed === 'string') problems.push(parsed);
    else foods.push(parsed);
  }
  for (const w of Array.isArray(obj.workouts) ? obj.workouts : []) {
    if (!w || typeof w !== 'object') continue;
    const parsed = parseWorkout(w as Record<string, unknown>, todayKey, problems);
    if (typeof parsed === 'string') problems.push(parsed);
    else workouts.push(parsed);
  }
  if (!foods.length && !workouts.length && !problems.length) return { error: 'nothing' };
  return { foods, workouts, problems, fingerprint: fingerprintOf(JSON.stringify({ foods, workouts })) };
}

// ---------------------------------------------------------------------------------------
// Exercise matching
// ---------------------------------------------------------------------------------------
const normalizeName = (s: string) => s.toLowerCase().replace(/[\s\-–,()/]+/g, ' ').trim();

/**
 * Finds the library exercise Claude meant: exact name first, then the closest name that
 * contains every word (preferring the stated equipment). Returns null when none fits.
 */
export function matchExercise(name: string, list: Exercise[], equipment?: string | null): Exercise | null {
  const target = normalizeName(name);
  const exact = list.find((e) => normalizeName(e.name) === target || (e.name_ar && normalizeName(e.name_ar) === target));
  if (exact) return exact;
  let candidates = searchExercises(list, name, 'all', 'all');
  if (!candidates.length && /s$/i.test(name)) candidates = searchExercises(list, name.replace(/s$/i, ''), 'all', 'all');
  if (!candidates.length) return null;
  if (equipment && equipment !== 'other') {
    const sameEquipment = candidates.filter((e) => e.equipment === equipment);
    if (sameEquipment.length) candidates = sameEquipment;
  }
  // Fewest extra words = the most generic variant ("Barbell Squat" over "Barbell Squat To A Bench").
  return [...candidates].sort((a, b) => normalizeName(a.name).length - normalizeName(b.name).length || a.name.localeCompare(b.name))[0];
}

function inferType(e: ImportedExercise): ExerciseType {
  if (e.exerciseType) return e.exerciseType;
  const sets = e.sets;
  if (sets.some((s) => s.distance_m != null)) return 'distance_duration';
  if (sets.every((s) => s.reps == null && s.duration_seconds != null)) return 'duration';
  if (sets.every((s) => s.weight_kg == null || s.weight_kg === 0)) return 'bodyweight_reps';
  return e.equipment === 'bodyweight' ? 'weighted_bodyweight' : 'weight_reps';
}

export interface ExercisePlan {
  imported: ImportedExercise;
  /** matched library exercise, or null when a new custom exercise will be created */
  match: Exercise | null;
}

export function planExercises(workout: ImportedWorkout, library: Exercise[]): ExercisePlan[] {
  return workout.exercises.map((imported) => ({ imported, match: matchExercise(imported.name, library, imported.equipment) }));
}

export function exerciseLibrary(): Exercise[] {
  return [...getRows('exercise_library'), ...BUILTIN_EXERCISES];
}

// ---------------------------------------------------------------------------------------
// Applying (after the user confirms)
// ---------------------------------------------------------------------------------------
export const displayFoodName = (f: ImportedFood) => (f.amount ? `${f.name} (${f.amount})` : f.name).slice(0, 200);

function nextSortOrders(): (date: ISODate, meal: MealType) => number {
  const next = new Map<string, number>();
  return (date, meal) => {
    const key = `${date}|${meal}`;
    if (!next.has(key)) {
      const existing = getRows('food_entries').filter((e) => e.date === date && e.meal === meal);
      next.set(key, existing.reduce((m, e) => Math.max(m, e.sort_order), -1) + 1);
    }
    const value = next.get(key)!;
    next.set(key, value + 1);
    return value;
  };
}

export function applyFoods(foods: ImportedFood[]): FoodEntry[] {
  const changes: Change[] = [];
  const entries: FoodEntry[] = [];
  const sortOrder = nextSortOrders();
  const loggedAt = nowIso();
  for (const f of foods) {
    const nutrients = { calories: f.calories, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g, fiber_g: f.fiber_g, sugar_g: null, sat_fat_g: null, sodium_mg: null };
    let food: FoodItem | null = null;
    if (f.save) {
      food = buildInsert('food_items', {
        name: f.name, name_ar: null, brand: null, brand_id: null, barcode: null, source: 'user', source_ref: null,
        is_verified: false, is_estimated: !f.fromLabel, category: null, base_amount: 1, base_unit: 'serving',
        servings: f.amount ? [{ label: f.amount, amount: 1 }] : [], notes: f.fromLabel ? null : 'Estimated by Claude', ...nutrients,
      });
      changes.push({ table: 'food_items', row: food });
    }
    const entry = buildInsert('food_entries', {
      date: f.date, meal: f.meal, sort_order: sortOrder(f.date, f.meal), logged_at: loggedAt,
      food_item_id: food?.id ?? null, recipe_id: null, name: food ? f.name : displayFoodName(f), brand: null,
      quantity: 1, unit: 'serving', base_quantity: 1, source: food ? 'user' : 'quick_add', is_verified: false, is_estimated: !f.fromLabel,
      ...nutrients,
    });
    changes.push({ table: 'food_entries', row: entry });
    entries.push(entry);
  }
  commit(changes);
  return entries;
}

/** Local start time of an imported workout. */
export function workoutStart(w: ImportedWorkout, now = new Date()): Date {
  const [y, m, d] = w.date.split('-').map(Number);
  if (w.startTime) {
    const [hh, mm] = w.startTime.split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm);
  }
  // No time given: today → it just ended; an earlier day → midday.
  if (w.date === today()) return new Date(now.getTime() - (w.durationMin ?? 0) * 60_000);
  return new Date(y, m - 1, d, 12, 0);
}

export function applyWorkout(w: ImportedWorkout, plans: ExercisePlan[], now = new Date()): string {
  const start = workoutStart(w, now);
  const end = new Date(start.getTime() + (w.durationMin ?? 0) * 60_000);
  const startedAt = start.toISOString();
  const session = buildInsert('workout_sessions', {
    template_id: null, name: w.name, status: 'active', started_at: startedAt, ended_at: null, duration_seconds: null,
    notes: w.notes, total_volume_kg: null, total_sets: null, total_reps: null, healthkit_uuid: null,
  });
  const changes: Change[] = [{ table: 'workout_sessions', row: session }];
  const created = new Map<string, string>();
  plans.forEach(({ imported, match }, order) => {
    let exerciseId = match?.id;
    if (!exerciseId) {
      const key = normalizeName(imported.name);
      exerciseId = created.get(key);
      if (!exerciseId) {
        const custom = buildInsert('exercise_library', {
          name: imported.name, name_ar: null, primary_muscle: imported.muscle ?? 'abs', secondary_muscles: [],
          equipment: imported.equipment ?? 'other', exercise_type: inferType(imported), category: 'strength', level: null, mechanic: null,
          instructions: [], images: [], source: 'user', source_ref: null,
        });
        changes.push({ table: 'exercise_library', row: custom });
        exerciseId = custom.id;
        created.set(key, exerciseId);
      }
    }
    const we = buildInsert('workout_exercises', {
      session_id: session.id, exercise_id: exerciseId, sort_order: order, superset_group: null, rest_seconds: null, notes: null,
    });
    changes.push({ table: 'workout_exercises', row: we });
    imported.sets.forEach((s, i) => {
      changes.push({
        table: 'workout_sets',
        row: buildInsert('workout_sets', {
          session_id: session.id, workout_exercise_id: we.id, set_index: i, set_type: s.type, weight_kg: s.weight_kg, reps: s.reps,
          duration_seconds: s.duration_seconds, distance_m: s.distance_m, rpe: null, completed: true, completed_at: startedAt, is_pr: false,
        }),
      });
    });
  });
  commit(changes);
  // Same path as finishing a live workout: totals and personal records against earlier workouts.
  finishWorkout(session.id, w.notes, end.toISOString());
  return session.id;
}

// ---------------------------------------------------------------------------------------
// Duplicate warning
// ---------------------------------------------------------------------------------------
const importsKey = () => `forma:v1:${useDb.getState().userId}:claude-imports`;

export async function previousImportDate(fingerprint: string): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(importsKey());
    return raw ? ((JSON.parse(raw) as Record<string, string>)[fingerprint] ?? null) : null;
  } catch {
    return null;
  }
}

export async function rememberImport(fingerprint: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(importsKey());
    const seen = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    seen[fingerprint] = nowIso();
    // Keep the 200 most recent.
    const kept = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 200));
    await AsyncStorage.setItem(importsKey(), JSON.stringify(kept));
  } catch {
    // Only used for a warning; failing to store it is harmless.
  }
}
