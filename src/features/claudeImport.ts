import AsyncStorage from '@react-native-async-storage/async-storage';

import { addDays, isValidDateKey, nowIso, today } from '@/lib/dates';
import { KG_PER_LB } from '@/lib/units';
import { buildInsert, buildUpdate, commit, getRows, useDb, type Change } from '@/store/db';
import {
  MEALS, MUSCLE_GROUPS, type Exercise, type ExerciseType, type FoodEntry, type FoodItem, type ISODate, type MealType, type MeasurementField, type MuscleGroup,
  type SavedMeal, type SavedMealItem, type SetType, type TemplateSet, type WorkoutTemplate,
} from '@/types/models';

import { MEASUREMENT_FIELDS, MEASUREMENT_LIMITS } from './body';
import { BUILTIN_EXERCISES, finishWorkout, searchExercises } from './workouts';

/**
 * "Add from Claude": the user describes what they ate or trained in a Claude chat, Claude
 * answers with a small JSON block (format below), the user pastes it into Forma, checks the
 * preview and confirms. Nothing is logged without that confirmation.
 *
 * Nutrition values in these blocks come from Claude, not from a food database, so every
 * food is stored as an estimate unless Claude copied it from a label the user provided.
 */

/** Bump when CLAUDE_INSTRUCTIONS gains new kinds; older blocks must keep parsing. */
export const IMPORT_VERSION = 2;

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
- Never add things I didn't say I ate or did.

The same block can also hold these, when I ask for them:

Body weight or measurements I tell you ("measurements"; any of weight_kg or weight_lb, body_fat_pct, waist_cm, chest_cm, arms_cm, thighs_cm, hips_cm, neck_cm; use *_in for inches):
"measurements": [ { "date": "2026-12-09", "weight_kg": 81.2, "waist_cm": 86 } ]

A workout program you design for me ("programs"; one entry per training day; "reps" can be a range like "8-12"; "weight_kg" only if I gave you my numbers):
"programs": [ { "name": "Upper/Lower", "days": [ { "name": "Upper A", "exercises": [ { "name": "Barbell Bench Press", "muscle": "chest", "equipment": "barbell", "sets": 4, "reps": "6-8", "rest_sec": 120 } ] } ] } ]

A meal plan you make for me ("meal_plan"; every meal lists its foods with estimated calories and macros for the amount; "shopping_list" covers the whole plan):
"meal_plan": { "name": "Week 1", "meals": [ { "day": "Sunday", "meal": "breakfast", "name": "Oats with banana", "foods": [ { "name": "Rolled oats", "amount": "60 g", "calories": 228, "protein_g": 8, "carbs_g": 40, "fat_g": 4 } ] } ], "shopping_list": [ "Rolled oats, 500 g" ] }`;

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

export interface ImportedMeasurement {
  date: ISODate;
  values: Partial<Record<MeasurementField, number>>;
}

export interface ImportedTemplateExercise {
  name: string;
  muscle: MuscleGroup | null;
  equipment: string | null;
  exerciseType: ExerciseType | null;
  sets: TemplateSet[];
  repRange: string | null;
  restSeconds: number | null;
  notes: string | null;
}

export interface ImportedProgram {
  name: string;
  days: { name: string; exercises: ImportedTemplateExercise[] }[];
}

export interface ImportedPlanMeal {
  day: string;
  meal: MealType;
  name: string;
  foods: ImportedFood[];
}

export interface ImportedMealPlan {
  name: string;
  meals: ImportedPlanMeal[];
  shopping: string[];
}

export interface ParsedImport {
  foods: ImportedFood[];
  workouts: ImportedWorkout[];
  measurements: ImportedMeasurement[];
  programs: ImportedProgram[];
  mealPlan: ImportedMealPlan | null;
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

const CM_PER_IN = 2.54;

function parseMeasurement(raw: Record<string, unknown>, todayKey: ISODate): ImportedMeasurement | string {
  const d = parseDate(raw.date, todayKey);
  if ('problem' in d) return `measurement: ${d.problem}`;
  const values: Partial<Record<MeasurementField, number>> = {};
  const outOfRange: string[] = [];
  for (const field of MEASUREMENT_FIELDS) {
    let v = num(raw[field], 0, 10_000);
    if (v == null && field === 'weight_kg') {
      const lb = num(raw.weight_lb, 0, 2000);
      if (lb != null) v = lb * KG_PER_LB;
    }
    if (v == null && field.endsWith('_cm')) {
      const inches = num(raw[field.replace(/_cm$/, '_in')], 0, 500);
      if (inches != null) v = inches * CM_PER_IN;
    }
    if (v == null) continue;
    const [min, max] = MEASUREMENT_LIMITS[field];
    if (v < min || v > max) outOfRange.push(field);
    else values[field] = round1(v);
  }
  if (outOfRange.length) return `measurement on ${d.date}: ${outOfRange.join(', ')} out of range`;
  if (!Object.keys(values).length) return `measurement on ${d.date}: no values`;
  return { date: d.date, values };
}

function parseTemplateExercise(raw: Record<string, unknown>): ImportedTemplateExercise | string {
  const name = str(raw.name, 110);
  if (!name) return 'an exercise without a name';
  let repRange: string | null = null;
  let reps: number | null = num(raw.reps, 0, 1000);
  if (reps == null && typeof raw.reps === 'string') {
    const m = raw.reps.match(/^\s*(\d+)\s*[-–to]+\s*(\d+)\s*$/);
    if (m) {
      reps = Number(m[1]);
      repRange = `${m[1]}–${m[2]}`;
    }
  }
  const lb = num(raw.weight_lb, 0, 3000);
  const weight = num(raw.weight_kg, 0, 1500) ?? (lb != null ? round1(lb * KG_PER_LB) : null);
  let sets: TemplateSet[] = [];
  if (Array.isArray(raw.sets)) {
    sets = raw.sets
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map(parseSet)
      .filter((x): x is ImportedSet => !!x)
      .map((x) => ({ type: x.type, weight_kg: x.weight_kg, reps: x.reps }));
  } else {
    const count = num(raw.sets, 1, 20) ?? 3;
    sets = Array.from({ length: Math.round(count) }, () => ({ type: 'working' as SetType, weight_kg: weight, reps: reps == null ? null : Math.round(reps) }));
  }
  if (!sets.length) return `${name}: no sets`;
  const base = parseExercise({ ...raw, sets: [{ reps: 1 }] });
  const rest = num(raw.rest_sec ?? raw.rest_seconds, 0, 900);
  const noteParts = [repRange ? `${repRange} reps` : null, str(raw.notes, 300)].filter(Boolean);
  return {
    name,
    muscle: typeof base === 'string' ? null : base.muscle,
    equipment: typeof base === 'string' ? null : base.equipment,
    exerciseType: typeof base === 'string' ? null : base.exerciseType,
    sets,
    repRange,
    restSeconds: rest == null ? null : Math.round(rest),
    notes: noteParts.length ? noteParts.join(' · ') : null,
  };
}

function parseProgram(raw: Record<string, unknown>, problems: string[]): ImportedProgram | string {
  const name = str(raw.name, 80) ?? 'Program';
  const days: ImportedProgram['days'] = [];
  const rawDays = Array.isArray(raw.days) ? raw.days : Array.isArray(raw.exercises) ? [{ name, exercises: raw.exercises }] : [];
  rawDays.forEach((d, i) => {
    if (!d || typeof d !== 'object') return;
    const day = d as Record<string, unknown>;
    const dayName = str(day.name, 60) ?? `Day ${i + 1}`;
    const exercises: ImportedTemplateExercise[] = [];
    for (const e of Array.isArray(day.exercises) ? day.exercises : []) {
      if (!e || typeof e !== 'object') continue;
      const parsed = parseTemplateExercise(e as Record<string, unknown>);
      if (typeof parsed === 'string') problems.push(`${name} – ${dayName}: ${parsed}`);
      else exercises.push(parsed);
    }
    if (exercises.length) days.push({ name: dayName, exercises });
    else problems.push(`${name} – ${dayName}: no exercises`);
  });
  if (!days.length) return `${name}: no training days`;
  return { name, days };
}

function parseMealPlan(raw: Record<string, unknown>, todayKey: ISODate, problems: string[]): ImportedMealPlan | string {
  const name = str(raw.name, 60) ?? 'Meal plan';
  const meals: ImportedPlanMeal[] = [];
  for (const m of Array.isArray(raw.meals) ? raw.meals : []) {
    if (!m || typeof m !== 'object') continue;
    const meal = m as Record<string, unknown>;
    const mealKey = typeof meal.meal === 'string' ? meal.meal.trim().toLowerCase() : '';
    const type = MEAL_ALIASES[mealKey] ?? (MEALS.includes(mealKey as MealType) ? (mealKey as MealType) : 'snacks');
    const day = str(meal.day, 30) ?? '';
    const mealName = str(meal.name, 80);
    const foods: ImportedFood[] = [];
    const rawFoods = Array.isArray(meal.foods) ? meal.foods : Array.isArray(meal.items) ? meal.items : [meal];
    for (const f of rawFoods) {
      if (!f || typeof f !== 'object') continue;
      const parsed = parseFood({ ...(f as Record<string, unknown>), date: undefined, meal: type }, todayKey, type);
      if (typeof parsed === 'string') problems.push(`${name}: ${parsed}`);
      else foods.push(parsed);
    }
    if (!foods.length) {
      problems.push(`${name}: ${[day, mealName].filter(Boolean).join(' ') || 'a meal'} has no foods with calories`);
      continue;
    }
    meals.push({ day, meal: type, name: mealName ?? foods.map((f) => f.name).join(', ').slice(0, 80), foods });
  }
  const shopping = (Array.isArray(raw.shopping_list) ? raw.shopping_list : [])
    .map((x) => (typeof x === 'string' ? str(x, 120) : x && typeof x === 'object' ? str([(x as Record<string, unknown>).name, (x as Record<string, unknown>).amount].filter(Boolean).join(', '), 120) : null))
    .filter((x): x is string => !!x)
    .slice(0, 200);
  if (!meals.length) return `${name}: no meals`;
  return { name, meals, shopping };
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
  const measurements: ImportedMeasurement[] = [];
  const rawMeasurements = Array.isArray(obj.measurements) ? obj.measurements : obj.measurement && typeof obj.measurement === 'object' ? [obj.measurement] : [];
  for (const m of rawMeasurements) {
    if (!m || typeof m !== 'object') continue;
    const parsed = parseMeasurement(m as Record<string, unknown>, todayKey);
    if (typeof parsed === 'string') problems.push(parsed);
    else measurements.push(parsed);
  }
  const programs: ImportedProgram[] = [];
  const rawPrograms = Array.isArray(obj.programs) ? obj.programs : obj.program && typeof obj.program === 'object' ? [obj.program] : [];
  for (const p of rawPrograms) {
    if (!p || typeof p !== 'object') continue;
    const parsed = parseProgram(p as Record<string, unknown>, problems);
    if (typeof parsed === 'string') problems.push(parsed);
    else programs.push(parsed);
  }
  let mealPlan: ImportedMealPlan | null = null;
  if (obj.meal_plan && typeof obj.meal_plan === 'object') {
    const parsed = parseMealPlan(obj.meal_plan as Record<string, unknown>, todayKey, problems);
    if (typeof parsed === 'string') problems.push(parsed);
    else mealPlan = parsed;
  }
  if (!foods.length && !workouts.length && !measurements.length && !programs.length && !mealPlan && !problems.length) return { error: 'nothing' };
  // Older (food + workout only) blocks keep the fingerprint they had before.
  const extra = measurements.length || programs.length || mealPlan ? { measurements, programs, mealPlan } : {};
  return { foods, workouts, measurements, programs, mealPlan, problems, fingerprint: fingerprintOf(JSON.stringify({ foods, workouts, ...extra })) };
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

/** Library id for an imported exercise; queues a new custom exercise (once per name) when none matched. */
function exerciseIdFor(
  imported: { name: string; muscle: MuscleGroup | null; equipment: string | null },
  type: ExerciseType,
  match: Exercise | null,
  created: Map<string, string>,
  changes: Change[],
): string {
  if (match) return match.id;
  const key = normalizeName(imported.name);
  const existing = created.get(key);
  if (existing) return existing;
  const custom = buildInsert('exercise_library', {
    name: imported.name, name_ar: null, primary_muscle: imported.muscle ?? 'abs', secondary_muscles: [],
    equipment: imported.equipment ?? 'other', exercise_type: type, category: 'strength', level: null, mechanic: null,
    instructions: [], images: [], source: 'user', source_ref: null,
  });
  changes.push({ table: 'exercise_library', row: custom });
  created.set(key, custom.id);
  return custom.id;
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
    const exerciseId = exerciseIdFor(imported, inferType(imported), match, created, changes);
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
// Measurements, programs, meal plans
// ---------------------------------------------------------------------------------------
export function applyMeasurements(list: ImportedMeasurement[]): number {
  const today_ = today();
  const changes: Change[] = list.map((m) => ({
    table: 'body_measurements' as const,
    row: buildInsert('body_measurements', {
      date: m.date, measured_at: m.date === today_ ? nowIso() : new Date(`${m.date}T12:00:00`).toISOString(),
      weight_kg: m.values.weight_kg ?? null, body_fat_pct: m.values.body_fat_pct ?? null, waist_cm: m.values.waist_cm ?? null,
      chest_cm: m.values.chest_cm ?? null, arms_cm: m.values.arms_cm ?? null, thighs_cm: m.values.thighs_cm ?? null,
      hips_cm: m.values.hips_cm ?? null, neck_cm: m.values.neck_cm ?? null, source: 'manual', healthkit_uuid: null, notes: null,
    }),
  }));
  commit(changes);
  return changes.length;
}

function inferTemplateType(e: ImportedTemplateExercise): ExerciseType {
  if (e.exerciseType) return e.exerciseType;
  if (e.equipment === 'bodyweight' && e.sets.every((x) => !x.weight_kg)) return 'bodyweight_reps';
  return 'weight_reps';
}

export interface ProgramPlan {
  program: ImportedProgram;
  /** per day, per exercise: matched library exercise or null (new) */
  matches: (Exercise | null)[][];
}

export function planProgram(program: ImportedProgram, library: Exercise[]): ProgramPlan {
  return { program, matches: program.days.map((d) => d.exercises.map((e) => matchExercise(e.name, library, e.equipment))) };
}

export const templateName = (program: ImportedProgram, day: { name: string }) =>
  (program.days.length === 1 ? day.name : `${program.name}: ${day.name}`).slice(0, 120);

/** Saves each training day as a routine (template) on the Workouts tab. */
export function applyProgram({ program, matches }: ProgramPlan): WorkoutTemplate[] {
  const changes: Change[] = [];
  const created = new Map<string, string>();
  let order = getRows('workout_templates').reduce((m, t) => Math.max(m, t.sort_order), -1) + 1;
  const templates: WorkoutTemplate[] = [];
  program.days.forEach((day, d) => {
    const tpl = buildInsert('workout_templates', { name: templateName(program, day), split: 'custom', notes: `From Claude: ${program.name}`.slice(0, 500), sort_order: order++, last_used_at: null });
    changes.push({ table: 'workout_templates', row: tpl });
    templates.push(tpl);
    day.exercises.forEach((e, i) => {
      const exerciseId = exerciseIdFor(e, inferTemplateType(e), matches[d][i], created, changes);
      changes.push({
        table: 'workout_template_exercises',
        row: buildInsert('workout_template_exercises', {
          template_id: tpl.id, exercise_id: exerciseId, sort_order: i, superset_group: null, rest_seconds: e.restSeconds, sets: e.sets, notes: e.notes,
        }),
      });
    });
  });
  commit(changes);
  return templates;
}

export const planMealName = (m: ImportedPlanMeal) => (m.day ? `${m.day}: ${m.name}` : m.name).slice(0, 120);

const toPlanItem = (f: ImportedFood): SavedMealItem => ({
  food_item_id: null, recipe_id: null, name: displayFoodName(f), brand: null, quantity: 1, unit: 'serving', base_quantity: 1,
  source: 'quick_add', is_verified: false, is_estimated: !f.fromLabel,
  calories: f.calories, protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g, fiber_g: f.fiber_g, sugar_g: null, sat_fat_g: null, sodium_mg: null,
});

/**
 * Saves each planned meal as a saved meal (log it in one tap) and returns them in plan order.
 * `replaceIds`: saved meals of the previous plan to remove.
 */
export function applyMealPlan(plan: ImportedMealPlan, replaceIds: string[] = []): SavedMeal[] {
  const changes: Change[] = [];
  const state = useDb.getState();
  for (const id of replaceIds) {
    const old = state.meals[id];
    if (old && !old.deleted_at) changes.push({ table: 'meals', row: buildUpdate('meals', id, { deleted_at: nowIso() })! });
  }
  const saved = plan.meals.map((m) => buildInsert('meals', { name: planMealName(m), default_meal: m.meal, items: m.foods.map(toPlanItem) }));
  saved.forEach((row) => changes.push({ table: 'meals', row }));
  commit(changes);
  return saved;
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

// ---------------------------------------------------------------------------------------
// Which version of the instructions the user last copied (to say when they changed)
// ---------------------------------------------------------------------------------------
const instructionsKey = () => `forma:v1:${useDb.getState().userId}:claude-instructions-version`;

/** True when the user set Claude up with older instructions and should copy them again. */
export async function instructionsOutdated(): Promise<boolean> {
  try {
    const [version, imports] = await Promise.all([AsyncStorage.getItem(instructionsKey()), AsyncStorage.getItem(importsKey())]);
    const copied = version ? Number(version) : 0;
    const usedBefore = !!imports && imports !== '{}';
    return copied < IMPORT_VERSION && (copied > 0 || usedBefore);
  } catch {
    return false;
  }
}

export async function markInstructionsCopied(): Promise<void> {
  await AsyncStorage.setItem(instructionsKey(), String(IMPORT_VERSION)).catch(() => undefined);
}
