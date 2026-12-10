/**
 * Forma's Claude connector: a small Model Context Protocol (MCP) server that lets the owner's
 * own Claude chats read their day and log food, workouts, weight and water straight into Forma.
 *
 * Pure TypeScript (no Deno or React Native APIs) so the Edge Function (claude-mcp) runs it and
 * the Jest tests exercise it against an in-memory store.
 *
 * Privacy: the store passed in is bound to ONE user (the owner of the connector key). Every read
 * and write goes through it, and it only ever sees that user's rows (plus the shared, built-in
 * exercise library).
 *
 * Data honesty: nothing here invents nutrition values. Claude supplies them and they are saved as
 * estimates, unless Claude copied them from a nutrition label or reuses one of the user's own records.
 * There is deliberately no tool that changes the calorie target.
 */

export type Row = Record<string, unknown> & { id: string };

export type Table =
  | 'food_entries' | 'food_items' | 'meals' | 'nutrition_goals' | 'user_profiles' | 'water_entries'
  | 'body_measurements' | 'workout_sessions' | 'workout_exercises' | 'workout_sets' | 'exercise_library';

export interface Query {
  eq?: Record<string, string | number | boolean | null>;
  gte?: Record<string, string | number>;
  lte?: Record<string, string | number>;
  lt?: Record<string, string | number>;
  in?: Record<string, (string | number)[]>;
  order?: { column: string; ascending: boolean };
  limit?: number;
  columns?: string;
}

/** Access to ONE user's data. Implementations must scope every call to that user. */
export interface ConnectorStore {
  /** The user's own rows that are not deleted. */
  select(table: Table, query?: Query): Promise<Row[]>;
  /** Built-in exercises plus the user's own custom ones (not deleted). */
  exerciseLibrary(): Promise<Row[]>;
  /** Inserts rows owned by the user (the store sets user_id). */
  insert(table: Table, rows: Row[]): Promise<void>;
  /** Patches one of the user's own rows. Returns false when it isn't theirs or doesn't exist. */
  update(table: Table, id: string, patch: Record<string, unknown>): Promise<boolean>;
}

export interface ConnectorContext {
  store: ConnectorStore;
  /** IANA time zone of the owner's phone, saved with the connector key. */
  timeZone: string;
  now: () => Date;
  uuid: () => string;
}

// ---------------------------------------------------------------------------------------
// Dates and times in the owner's time zone
// ---------------------------------------------------------------------------------------
function zoneParts(d: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), min: get('minute'), s: get('second') };
}

const pad = (n: number) => String(n).padStart(2, '0');

export function localDate(d: Date, timeZone: string): string {
  const p = zoneParts(d, timeZone);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function localHour(d: Date, timeZone: string): number {
  return zoneParts(d, timeZone).h;
}

/** The UTC instant of a wall-clock time (YYYY-MM-DD, HH:MM) in the time zone. */
export function zonedTime(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  const p = zoneParts(new Date(guess), timeZone);
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - guess;
  return new Date(guess - offset);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
type Meal = (typeof MEALS)[number];

/** Same rule as the app's "Add from Claude": breakfast before 11, lunch before 15, dinner before 21. */
export function mealForHour(h: number): Meal {
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
}

// ---------------------------------------------------------------------------------------
// Input checking
// ---------------------------------------------------------------------------------------
export class ToolInputError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(v: unknown, field: string, opts: { min?: number; max?: number; required?: boolean } = {}): number | null {
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw new ToolInputError(`${field} is required`);
    return null;
  }
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ToolInputError(`${field} must be a number`);
  if (opts.min !== undefined && n < opts.min) throw new ToolInputError(`${field} must be at least ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) throw new ToolInputError(`${field} must be at most ${opts.max}`);
  return n;
}

function str(v: unknown, field: string, opts: { max?: number; required?: boolean } = {}): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (opts.required) throw new ToolInputError(`${field} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new ToolInputError(`${field} must be text`);
  return v.trim().slice(0, opts.max ?? 200);
}

function list(v: unknown, field: string, max: number): unknown[] {
  if (!Array.isArray(v) || !v.length) throw new ToolInputError(`${field} must be a non-empty list`);
  if (v.length > max) throw new ToolInputError(`${field} can have at most ${max} items`);
  return v;
}

function dateArg(v: unknown, ctx: ConnectorContext): string {
  const today = localDate(ctx.now(), ctx.timeZone);
  if (v === undefined || v === null || v === '' || v === 'today') return today;
  if (v === 'yesterday') return addDays(today, -1);
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new ToolInputError('date must be YYYY-MM-DD, "today" or "yesterday"');
  }
  if (v > addDays(today, 1)) throw new ToolInputError('date cannot be in the future');
  if (v < addDays(today, -366)) throw new ToolInputError('date is more than a year ago');
  return v;
}

function mealArg(v: unknown, ctx: ConnectorContext): Meal {
  if (v === undefined || v === null || v === '') return mealForHour(localHour(ctx.now(), ctx.timeZone));
  const m = String(v).toLowerCase().trim();
  const alias: Record<string, Meal> = { snack: 'snacks', supper: 'dinner' };
  const meal = (alias[m] ?? m) as Meal;
  if (!MEALS.includes(meal)) throw new ToolInputError('meal must be breakfast, lunch, dinner or snacks');
  return meal;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const n0 = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : 0) || 0;

// ---------------------------------------------------------------------------------------
// Text matching (English + Arabic)
// ---------------------------------------------------------------------------------------
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '') // tashkeel, tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\s\-–,()/.]+/g, ' ')
    .trim();
}

const words = (s: string) => normalizeText(s).split(' ').filter(Boolean);

function wordsMatch(query: string, ...names: (string | null | undefined)[]): boolean {
  const q = words(query);
  if (!q.length) return true;
  const hay = names.filter(Boolean).map((n) => normalizeText(n as string)).join(' ');
  return q.every((w) => hay.includes(w));
}

// ---------------------------------------------------------------------------------------
// Workouts: the same totals and personal-record rules as the app (src/lib/training.ts)
// ---------------------------------------------------------------------------------------
type ExerciseType = 'weight_reps' | 'bodyweight_reps' | 'weighted_bodyweight' | 'assisted_bodyweight' | 'duration' | 'distance_duration';
const EXERCISE_TYPES: ExerciseType[] = ['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'distance_duration'];
const MUSCLES = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'abs'];
const SET_TYPES = ['warmup', 'working', 'drop', 'failure'];

export const estimateOneRepMax = (w: number, r: number) => (!(w > 0) || !(r > 0) ? 0 : r === 1 ? w : w * (1 + r / 30));

interface SetLike { weight_kg: number | null; reps: number | null; set_type: string }
interface Bests { maxWeight: number; maxE1rm: number; maxReps: number }

function bestsOf(sets: SetLike[]): Bests {
  const b = { maxWeight: 0, maxE1rm: 0, maxReps: 0 };
  for (const s of sets) {
    if (s.set_type === 'warmup') continue;
    const w = s.weight_kg ?? 0;
    const r = s.reps ?? 0;
    b.maxWeight = Math.max(b.maxWeight, w);
    b.maxReps = Math.max(b.maxReps, r);
    b.maxE1rm = Math.max(b.maxE1rm, estimateOneRepMax(w, r));
  }
  return b;
}

export function isPr(s: SetLike, prior: Bests, type: ExerciseType, hasHistory: boolean): boolean {
  if (!hasHistory || s.set_type === 'warmup') return false;
  const w = s.weight_kg ?? 0;
  const r = s.reps ?? 0;
  if (type === 'bodyweight_reps') return r > prior.maxReps;
  if (type === 'assisted_bodyweight') return false;
  if (w <= 0 || r <= 0) return false;
  return w > prior.maxWeight || estimateOneRepMax(w, r) > prior.maxE1rm + 0.01;
}

/** Everyday names → the library's names (generic searches would otherwise pick a variant). */
export const COMMON_EXERCISES: Record<string, string> = {
  'bench press': 'Barbell Bench Press - Medium Grip', 'bench': 'Barbell Bench Press - Medium Grip', 'barbell bench press': 'Barbell Bench Press - Medium Grip',
  'incline bench press': 'Barbell Incline Bench Press - Medium Grip', 'incline bench': 'Barbell Incline Bench Press - Medium Grip',
  'squat': 'Barbell Squat', 'squats': 'Barbell Squat', 'back squat': 'Barbell Squat', 'deadlift': 'Barbell Deadlift', 'deadlifts': 'Barbell Deadlift',
  'rdl': 'Romanian Deadlift', 'pull up': 'Pullups', 'pull ups': 'Pullups', 'pullup': 'Pullups', 'chin up': 'Chin-Up', 'chin ups': 'Chin-Up',
  'push up': 'Pushups', 'push ups': 'Pushups', 'pushup': 'Pushups', 'dips': 'Dips - Triceps Version', 'overhead press': 'Standing Military Press',
  'ohp': 'Standing Military Press', 'military press': 'Standing Military Press', 'shoulder press': 'Dumbbell Shoulder Press',
  'lat pulldown': 'Wide-Grip Lat Pulldown', 'pulldown': 'Wide-Grip Lat Pulldown', 'cable row': 'Seated Cable Rows', 'seated row': 'Seated Cable Rows',
  'barbell row': 'Bent Over Barbell Row', 'bent over row': 'Bent Over Barbell Row', 'bicep curl': 'Dumbbell Bicep Curl', 'biceps curl': 'Dumbbell Bicep Curl',
  'hammer curl': 'Hammer Curls', 'tricep pushdown': 'Triceps Pushdown', 'lateral raise': 'Side Lateral Raise', 'lateral raises': 'Side Lateral Raise',
  'leg curl': 'Lying Leg Curls', 'leg extension': 'Leg Extensions', 'calf raise': 'Standing Calf Raises', 'calf raises': 'Standing Calf Raises',
  'hip thrust': 'Barbell Hip Thrust', 'lunges': 'Dumbbell Lunges', 'running': 'Running, Treadmill', 'treadmill': 'Running, Treadmill',
  'walking': 'Walking, Treadmill', 'cycling': 'Bicycling, Stationary', 'bike': 'Bicycling, Stationary', 'rowing': 'Rowing, Stationary',
  'elliptical': 'Elliptical Trainer', 'jump rope': 'Rope Jumping', 'crunch': 'Crunches', 'face pulls': 'Face Pull', 'chest fly': 'Dumbbell Flyes',
};

/**
 * Finds the library exercise: exact name first, then a common everyday name, then the closest
 * name containing every word, preferring ones the user has done before, then the shortest.
 */
export function matchExercise(name: string, library: Row[], equipment?: string | null, done: Set<string> = new Set()): Row | null {
  const target = normalizeText(name);
  const byName = (n: string) => library.find((e) => normalizeText(String(e.name)) === n || (e.name_ar && normalizeText(String(e.name_ar)) === n));
  const exact = byName(target);
  if (exact) return exact;
  const common = COMMON_EXERCISES[target] ?? COMMON_EXERCISES[target.replace(/s$/, '')];
  const commonMatch = common ? byName(normalizeText(common)) : undefined;
  const find = (q: string) => library.filter((e) => wordsMatch(q, e.name as string, e.name_ar as string | null));
  let candidates = find(name);
  if (!candidates.length && /s$/i.test(name)) candidates = find(name.replace(/s$/i, ''));
  if (!candidates.length) return commonMatch ?? null;
  if (equipment && equipment !== 'other') {
    const same = candidates.filter((e) => e.equipment === equipment);
    if (same.length) candidates = same;
  }
  const doneBefore = candidates.filter((e) => done.has(e.id));
  if (doneBefore.length) candidates = doneBefore;
  else if (commonMatch) return commonMatch;
  // Then the user's own exercises, then the most generic (shortest) name.
  return [...candidates].sort(
    (a, b) => Number(!a.user_id) - Number(!b.user_id) || normalizeText(String(a.name)).length - normalizeText(String(b.name)).length,
  )[0];
}

// ---------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------
const FOOD_COLUMNS = 'id,date,meal,name,quantity,unit,calories,protein_g,carbs_g,fat_g,fiber_g,source,is_verified,is_estimated,food_item_id,recipe_id,sort_order';

function originLabel(e: Row): string {
  if (e.is_estimated) return 'estimate';
  if (e.source === 'usda' || e.source === 'open_food_facts') return e.is_verified ? 'verified database' : 'database';
  if (e.source === 'recipe') return 'recipe';
  return 'user entered';
}

function sumFood(entries: Row[]) {
  const t = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 };
  for (const e of entries) {
    t.calories += n0(e.calories);
    t.protein_g += n0(e.protein_g);
    t.carbs_g += n0(e.carbs_g);
    t.fat_g += n0(e.fat_g);
  }
  return { calories: Math.round(t.calories), protein_g: round1(t.protein_g), carbs_g: round1(t.carbs_g), fat_g: round1(t.fat_g) };
}

async function goalFor(ctx: ConnectorContext, date: string): Promise<Row | null> {
  const goals = await ctx.store.select('nutrition_goals', { lte: { effective_date: date }, order: { column: 'effective_date', ascending: false }, limit: 1 });
  return goals[0] ?? null;
}

async function workoutsBetween(ctx: ConnectorContext, from: string, to: string) {
  const start = zonedTime(from, '00:00', ctx.timeZone).toISOString();
  const end = zonedTime(addDays(to, 1), '00:00', ctx.timeZone).toISOString();
  const sessions = await ctx.store.select('workout_sessions', {
    eq: { status: 'completed' }, gte: { started_at: start }, lt: { started_at: end }, order: { column: 'started_at', ascending: true },
    columns: 'id,name,started_at,duration_seconds,total_volume_kg,total_sets,total_reps',
  });
  return sessions;
}

async function getDay(args: Record<string, unknown>, ctx: ConnectorContext) {
  const date = dateArg(args.date, ctx);
  const [entries, goal, profiles, water, weights, sessions] = await Promise.all([
    ctx.store.select('food_entries', { eq: { date }, columns: FOOD_COLUMNS, order: { column: 'sort_order', ascending: true } }),
    goalFor(ctx, date),
    ctx.store.select('user_profiles', { columns: 'id,water_target_ml,unit_weight' }),
    ctx.store.select('water_entries', { eq: { date }, columns: 'id,amount_ml' }),
    ctx.store.select('body_measurements', { lte: { date }, order: { column: 'measured_at', ascending: false }, limit: 5, columns: 'id,date,weight_kg,body_fat_pct,waist_cm' }),
    workoutsBetween(ctx, date, date),
  ]);
  const totals = sumFood(entries);
  const target = goal
    ? { calories: n0(goal.calories), protein_g: n0(goal.protein_g), carbs_g: n0(goal.carbs_g), fat_g: n0(goal.fat_g) }
    : null;
  const meals: Record<string, unknown[]> = {};
  for (const m of MEALS) {
    const items = entries.filter((e) => e.meal === m);
    if (!items.length) continue;
    meals[m] = items.map((e) => ({
      id: e.id, name: e.name, amount: `${n0(e.quantity)} ${e.unit}`, calories: Math.round(n0(e.calories)),
      protein_g: round1(n0(e.protein_g)), carbs_g: round1(n0(e.carbs_g)), fat_g: round1(n0(e.fat_g)), values: originLabel(e),
    }));
  }
  const weight = weights.find((w) => w.weight_kg != null);
  return {
    date,
    calorie_target: target,
    eaten: totals,
    remaining: target
      ? { calories: target.calories - totals.calories, protein_g: round1(target.protein_g - totals.protein_g), carbs_g: round1(target.carbs_g - totals.carbs_g), fat_g: round1(target.fat_g - totals.fat_g) }
      : null,
    meals,
    water_ml: { drunk: water.reduce((s, w) => s + n0(w.amount_ml), 0), target: profiles[0] ? n0(profiles[0].water_target_ml) : null, entries: water.map((w) => ({ id: w.id, amount_ml: w.amount_ml })) },
    workouts: sessions.map((s) => ({
      id: s.id, name: s.name, minutes: Math.round(n0(s.duration_seconds) / 60), sets: n0(s.total_sets), reps: n0(s.total_reps), volume_kg: n0(s.total_volume_kg),
    })),
    latest_weight: weight ? { id: weight.id, date: weight.date, weight_kg: n0(weight.weight_kg), body_fat_pct: weight.body_fat_pct ?? null } : null,
    note: target ? undefined : 'No calorie target set yet in Forma.',
  };
}

async function getSummary(args: Record<string, unknown>, ctx: ConnectorContext) {
  const days = num(args.days, 'days', { min: 1, max: 31 }) ?? 7;
  const to = localDate(ctx.now(), ctx.timeZone);
  const from = addDays(to, -(days - 1));
  const [entries, goal, weights, sessions] = await Promise.all([
    ctx.store.select('food_entries', { gte: { date: from }, lte: { date: to }, columns: 'id,date,calories,protein_g,carbs_g,fat_g' }),
    goalFor(ctx, to),
    ctx.store.select('body_measurements', { gte: { date: addDays(from, -30) }, lte: { date: to }, order: { column: 'measured_at', ascending: true }, columns: 'id,date,weight_kg' }),
    workoutsBetween(ctx, from, to),
  ]);
  const byDay = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const dayEntries = entries.filter((e) => e.date === d);
    byDay.push({ date: d, logged: dayEntries.length > 0, ...sumFood(dayEntries) });
  }
  const logged = byDay.filter((d) => d.logged);
  const avg = (k: 'calories' | 'protein_g') => (logged.length ? Math.round(logged.reduce((s, d) => s + d[k], 0) / logged.length) : null);
  return {
    from, to,
    calorie_target: goal ? n0(goal.calories) : null,
    protein_target_g: goal ? n0(goal.protein_g) : null,
    days_logged: logged.length,
    average_calories_on_logged_days: avg('calories'),
    average_protein_g_on_logged_days: avg('protein_g'),
    days: byDay,
    workouts: sessions.map((s) => ({ id: s.id, date: localDate(new Date(String(s.started_at)), ctx.timeZone), name: s.name, sets: n0(s.total_sets), volume_kg: n0(s.total_volume_kg) })),
    weights: weights.filter((w) => w.weight_kg != null).map((w) => ({ date: w.date, weight_kg: n0(w.weight_kg) })),
  };
}

async function findMyFoods(args: Record<string, unknown>, ctx: ConnectorContext) {
  const query = str(args.query, 'query', { required: true, max: 100 })!;
  const since = addDays(localDate(ctx.now(), ctx.timeZone), -180);
  const [foods, meals, entries] = await Promise.all([
    ctx.store.select('food_items', { columns: 'id,name,name_ar,brand,source,is_verified,is_estimated,base_amount,base_unit,calories,protein_g,carbs_g,fat_g,servings', limit: 2000 }),
    ctx.store.select('meals', { columns: 'id,name,items', limit: 500 }),
    ctx.store.select('food_entries', { gte: { date: since }, columns: FOOD_COLUMNS + ',logged_at', order: { column: 'logged_at', ascending: false }, limit: 3000 }),
  ]);
  const results: Record<string, unknown>[] = [];
  for (const f of foods.filter((x) => wordsMatch(query, x.name as string, x.name_ar as string | null, x.brand as string | null)).slice(0, 10)) {
    results.push({
      copy_of: `food:${f.id}`, kind: 'my food', name: f.name, brand: f.brand ?? undefined,
      per: `${n0(f.base_amount)} ${f.base_unit}`, calories: n0(f.calories), protein_g: n0(f.protein_g), carbs_g: n0(f.carbs_g), fat_g: n0(f.fat_g),
      values: originLabel(f), servings: Array.isArray(f.servings) && f.servings.length ? f.servings : undefined,
    });
  }
  for (const m of meals.filter((x) => wordsMatch(query, x.name as string)).slice(0, 5)) {
    const items = Array.isArray(m.items) ? (m.items as Record<string, unknown>[]) : [];
    results.push({ copy_of: `meal:${m.id}`, kind: 'saved meal', name: m.name, items: items.length, ...sumFood(items.map((i, k) => ({ id: String(k), ...i }))) });
  }
  // Past diary entries, newest first, one per name: "what I usually log".
  const seen = new Set<string>();
  for (const e of entries) {
    const key = normalizeText(String(e.name));
    if (seen.has(key) || !wordsMatch(query, e.name as string)) continue;
    seen.add(key);
    results.push({
      copy_of: `entry:${e.id}`, kind: 'logged before', name: e.name, last_logged: e.date, amount: `${n0(e.quantity)} ${e.unit}`,
      calories: Math.round(n0(e.calories)), protein_g: round1(n0(e.protein_g)), carbs_g: round1(n0(e.carbs_g)), fat_g: round1(n0(e.fat_g)), values: originLabel(e),
    });
    if (seen.size >= 10) break;
  }
  return { query, results, tip: results.length ? 'Pass copy_of (and servings) to log_food to reuse these exact values.' : 'Nothing saved matches. Log it with your own estimate.' };
}

// ---------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------
function stamp(ctx: ConnectorContext, extra: Record<string, unknown>): Row {
  const now = ctx.now().toISOString();
  return { id: ctx.uuid(), created_at: now, updated_at: now, deleted_at: null, ...extra };
}

async function nextSortOrder(ctx: ConnectorContext, date: string, meal: Meal): Promise<number> {
  const rows = await ctx.store.select('food_entries', { eq: { date, meal }, columns: 'id,sort_order', order: { column: 'sort_order', ascending: false }, limit: 1 });
  return rows.length ? n0(rows[0].sort_order) + 1 : 0;
}

const NUTRIENTS = ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg'] as const;

async function copyValues(ref: string, servings: number, ctx: ConnectorContext): Promise<Record<string, unknown>[]> {
  const [kind, id] = ref.split(':');
  if (!id || !['food', 'entry', 'meal'].includes(kind)) throw new ToolInputError('copy_of must come from find_my_foods (food:…, entry:… or meal:…)');
  const scale = (row: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const k of NUTRIENTS) out[k] = row[k] == null ? (k === 'calories' || k === 'protein_g' || k === 'carbs_g' || k === 'fat_g' ? 0 : null) : round1(n0(row[k]) * servings);
    return out;
  };
  if (kind === 'food') {
    const [f] = await ctx.store.select('food_items', { eq: { id } });
    if (!f) throw new ToolInputError(`${ref} was not found in your foods`);
    return [{
      name: f.name, brand: f.brand ?? null, food_item_id: f.id, recipe_id: null, quantity: round1(n0(f.base_amount) * servings), unit: f.base_unit,
      base_quantity: round1(n0(f.base_amount) * servings), source: f.source, is_verified: !!f.is_verified, is_estimated: !!f.is_estimated, ...scale(f),
    }];
  }
  if (kind === 'entry') {
    const [e] = await ctx.store.select('food_entries', { eq: { id } });
    if (!e) throw new ToolInputError(`${ref} was not found in your diary`);
    return [{
      name: e.name, brand: e.brand ?? null, food_item_id: e.food_item_id ?? null, recipe_id: e.recipe_id ?? null,
      quantity: round1(n0(e.quantity) * servings), unit: e.unit, base_quantity: e.base_quantity == null ? null : round1(n0(e.base_quantity) * servings),
      source: e.source, is_verified: !!e.is_verified, is_estimated: !!e.is_estimated, ...scale(e),
    }];
  }
  const [m] = await ctx.store.select('meals', { eq: { id } });
  if (!m) throw new ToolInputError(`${ref} was not found in your saved meals`);
  const items = Array.isArray(m.items) ? (m.items as Record<string, unknown>[]) : [];
  if (!items.length) throw new ToolInputError(`${ref} has no items`);
  return items.map((i) => ({
    name: String(i.name ?? m.name).slice(0, 200), brand: i.brand ?? null, food_item_id: i.food_item_id ?? null, recipe_id: i.recipe_id ?? null,
    quantity: round1(n0(i.quantity ?? 1) * servings) || 1, unit: i.unit ?? 'serving', base_quantity: i.base_quantity == null ? null : round1(n0(i.base_quantity) * servings),
    source: i.source ?? 'user', is_verified: !!i.is_verified, is_estimated: !!i.is_estimated, ...scale(i),
  }));
}

async function logFood(args: Record<string, unknown>, ctx: ConnectorContext) {
  const date = dateArg(args.date, ctx);
  const meal = mealArg(args.meal, ctx);
  const items = list(args.items, 'items', 30);
  const rows: Row[] = [];
  let order = await nextSortOrder(ctx, date, meal);
  const loggedAt = ctx.now().toISOString();
  for (const [i, raw] of items.entries()) {
    if (!isObj(raw)) throw new ToolInputError(`items[${i}] must be an object`);
    const at = `items[${i}]`;
    const ref = str(raw.copy_of, `${at}.copy_of`, { max: 80 });
    let values: Record<string, unknown>[];
    if (ref) {
      values = await copyValues(ref, num(raw.servings, `${at}.servings`, { min: 0.05, max: 50 }) ?? 1, ctx);
    } else {
      const name = str(raw.name, `${at}.name`, { required: true, max: 160 })!;
      const amount = str(raw.amount, `${at}.amount`, { max: 38 });
      const fromLabel = raw.from_label === true;
      values = [{
        name: (amount ? `${name} (${amount})` : name).slice(0, 200), brand: null, food_item_id: null, recipe_id: null,
        quantity: 1, unit: 'serving', base_quantity: 1, source: 'quick_add', is_verified: false, is_estimated: !fromLabel,
        calories: num(raw.calories, `${at}.calories`, { required: true, min: 0, max: 20000 }),
        protein_g: num(raw.protein_g, `${at}.protein_g`, { min: 0, max: 1000 }) ?? 0,
        carbs_g: num(raw.carbs_g, `${at}.carbs_g`, { min: 0, max: 2000 }) ?? 0,
        fat_g: num(raw.fat_g, `${at}.fat_g`, { min: 0, max: 1000 }) ?? 0,
        fiber_g: num(raw.fiber_g, `${at}.fiber_g`, { min: 0, max: 200 }),
        sugar_g: null, sat_fat_g: null, sodium_mg: null,
      }];
    }
    for (const v of values) {
      if (n0(v.calories) > 20000) throw new ToolInputError(`${at}: more than 20000 kcal in one entry`);
      rows.push(stamp(ctx, { date, meal, sort_order: order++, logged_at: loggedAt, ...v }));
    }
  }
  await ctx.store.insert('food_entries', rows);
  const day = await getDay({ date }, ctx);
  return {
    logged: rows.map((r) => ({ id: r.id, name: r.name, calories: Math.round(n0(r.calories)), protein_g: round1(n0(r.protein_g)), values: originLabel(r) })),
    meal, date,
    day_eaten: day.eaten, day_remaining: day.remaining,
  };
}

function parseSets(raw: unknown, at: string) {
  const sets = list(raw, `${at}.sets`, 50);
  return sets.map((s, i) => {
    if (!isObj(s)) throw new ToolInputError(`${at}.sets[${i}] must be an object`);
    const type = str(s.type, `${at}.sets[${i}].type`, { max: 10 }) ?? 'working';
    if (!SET_TYPES.includes(type)) throw new ToolInputError(`${at}.sets[${i}].type must be one of ${SET_TYPES.join(', ')}`);
    const set = {
      set_type: type,
      weight_kg: num(s.weight_kg, `${at}.sets[${i}].weight_kg`, { min: -500, max: 1500 }),
      reps: num(s.reps, `${at}.sets[${i}].reps`, { min: 0, max: 1000 }),
      duration_seconds: num(s.duration_seconds, `${at}.sets[${i}].duration_seconds`, { min: 0, max: 86400 }),
      distance_m: num(s.distance_m, `${at}.sets[${i}].distance_m`, { min: 0, max: 1000000 }),
    };
    if (set.reps != null) set.reps = Math.round(set.reps);
    if (set.duration_seconds != null) set.duration_seconds = Math.round(set.duration_seconds);
    if (set.weight_kg == null && set.reps == null && set.duration_seconds == null && set.distance_m == null) {
      throw new ToolInputError(`${at}.sets[${i}] needs reps, weight_kg, duration_seconds or distance_m`);
    }
    return set;
  });
}

function inferType(sets: ReturnType<typeof parseSets>, equipment: string | null): ExerciseType {
  if (sets.some((s) => s.distance_m != null)) return 'distance_duration';
  if (sets.every((s) => s.reps == null && s.duration_seconds != null)) return 'duration';
  if (sets.every((s) => s.weight_kg == null || s.weight_kg === 0)) return 'bodyweight_reps';
  return equipment === 'bodyweight' ? 'weighted_bodyweight' : 'weight_reps';
}

async function priorBests(ctx: ConnectorContext, exerciseId: string, beforeIso: string): Promise<{ bests: Bests; hasHistory: boolean }> {
  const wes = await ctx.store.select('workout_exercises', { eq: { exercise_id: exerciseId }, columns: 'id,session_id', limit: 1000 });
  if (!wes.length) return { bests: { maxWeight: 0, maxE1rm: 0, maxReps: 0 }, hasHistory: false };
  const sessions = await ctx.store.select('workout_sessions', {
    in: { id: [...new Set(wes.map((w) => String(w.session_id)))] }, eq: { status: 'completed' }, lt: { started_at: beforeIso }, columns: 'id',
  });
  const ok = new Set(sessions.map((s) => s.id));
  const weIds = wes.filter((w) => ok.has(String(w.session_id))).map((w) => w.id);
  if (!weIds.length) return { bests: { maxWeight: 0, maxE1rm: 0, maxReps: 0 }, hasHistory: false };
  const sets = await ctx.store.select('workout_sets', { in: { workout_exercise_id: weIds }, eq: { completed: true }, columns: 'id,weight_kg,reps,set_type' });
  return {
    bests: bestsOf(sets.map((s) => ({ weight_kg: s.weight_kg == null ? null : n0(s.weight_kg), reps: s.reps == null ? null : n0(s.reps), set_type: String(s.set_type) }))),
    hasHistory: true,
  };
}

async function logWorkout(args: Record<string, unknown>, ctx: ConnectorContext) {
  const date = dateArg(args.date, ctx);
  const name = str(args.name, 'name', { max: 120 }) ?? 'Workout';
  const notes = str(args.notes, 'notes', { max: 2000 });
  const minutes = num(args.duration_minutes, 'duration_minutes', { min: 0, max: 600 }) ?? 0;
  const time = str(args.start_time, 'start_time', { max: 5 });
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ToolInputError('start_time must be HH:MM (24-hour)');
  const exercises = list(args.exercises, 'exercises', 30).map((raw, i) => {
    if (!isObj(raw)) throw new ToolInputError(`exercises[${i}] must be an object`);
    const at = `exercises[${i}]`;
    const muscle = str(raw.muscle, `${at}.muscle`, { max: 20 });
    if (muscle && !MUSCLES.includes(muscle)) throw new ToolInputError(`${at}.muscle must be one of ${MUSCLES.join(', ')}`);
    const type = str(raw.exercise_type, `${at}.exercise_type`, { max: 30 }) as ExerciseType | null;
    if (type && !EXERCISE_TYPES.includes(type)) throw new ToolInputError(`${at}.exercise_type must be one of ${EXERCISE_TYPES.join(', ')}`);
    return {
      name: str(raw.name, `${at}.name`, { required: true, max: 160 })!,
      equipment: str(raw.equipment, `${at}.equipment`, { max: 40 }),
      muscle, type, sets: parseSets(raw.sets, at),
    };
  });

  const now = ctx.now();
  const today = localDate(now, ctx.timeZone);
  let start: Date;
  if (time) start = zonedTime(date, time, ctx.timeZone);
  else if (date === today) start = new Date(now.getTime() - minutes * 60_000);
  else start = zonedTime(date, '18:00', ctx.timeZone);
  if (start > now) start = new Date(now.getTime() - minutes * 60_000);
  const startedAt = start.toISOString();
  const endedAt = new Date(start.getTime() + minutes * 60_000).toISOString();

  const [library, history] = await Promise.all([
    ctx.store.exerciseLibrary(),
    ctx.store.select('workout_exercises', { columns: 'id,exercise_id', limit: 5000 }),
  ]);
  const done = new Set(history.map((w) => String(w.exercise_id)));
  const sessionId = ctx.uuid();
  const newExercises: Row[] = [];
  const workoutExercises: Row[] = [];
  const sets: Row[] = [];
  const created = new Map<string, Row>();
  const report: Record<string, unknown>[] = [];
  const prs: string[] = [];
  let volume = 0;
  let totalSets = 0;
  let totalReps = 0;

  for (const [order, ex] of exercises.entries()) {
    let exercise = matchExercise(ex.name, library, ex.equipment, done) ?? created.get(normalizeText(ex.name)) ?? null;
    const isNew = !exercise;
    if (!exercise) {
      exercise = stamp(ctx, {
        name: ex.name, name_ar: null, primary_muscle: ex.muscle ?? 'abs', secondary_muscles: [], equipment: ex.equipment ?? 'other',
        exercise_type: ex.type ?? inferType(ex.sets, ex.equipment), category: 'strength', level: null, mechanic: null,
        instructions: [], images: [], source: 'user', source_ref: null,
      });
      newExercises.push(exercise);
      created.set(normalizeText(ex.name), exercise);
    }
    const type = (exercise.exercise_type as ExerciseType) ?? 'weight_reps';
    const we = stamp(ctx, { session_id: sessionId, exercise_id: exercise.id, sort_order: order, superset_group: null, rest_seconds: null, notes: null });
    workoutExercises.push(we);
    const history = isNew ? { bests: { maxWeight: 0, maxE1rm: 0, maxReps: 0 }, hasHistory: false } : await priorBests(ctx, exercise.id, startedAt);
    let running = history.bests;
    let exercisePrs = 0;
    ex.sets.forEach((s, i) => {
      const pr = isPr(s, running, type, history.hasHistory);
      if (pr) exercisePrs++;
      const b = bestsOf([s]);
      running = { maxWeight: Math.max(running.maxWeight, b.maxWeight), maxE1rm: Math.max(running.maxE1rm, b.maxE1rm), maxReps: Math.max(running.maxReps, b.maxReps) };
      totalSets++;
      totalReps += s.reps ?? 0;
      if (type !== 'assisted_bodyweight') volume += Math.max(0, (s.weight_kg ?? 0) * (s.reps ?? 0));
      sets.push(stamp(ctx, {
        session_id: sessionId, workout_exercise_id: we.id, set_index: i, ...s, rpe: null, completed: true, completed_at: startedAt, is_pr: pr,
      }));
    });
    if (exercisePrs) prs.push(String(exercise.name));
    report.push({ said: ex.name, saved_as: exercise.name, new_custom_exercise: isNew || undefined, sets: ex.sets.length, personal_records: exercisePrs || undefined });
  }

  const session = stamp(ctx, {
    id: sessionId, template_id: null, name, status: 'completed', started_at: startedAt, ended_at: endedAt, duration_seconds: Math.round(minutes * 60),
    notes, total_volume_kg: Math.round(volume * 10) / 10, total_sets: totalSets, total_reps: totalReps, healthkit_uuid: null,
  });
  // Parents first: the database checks that every child row points at the user's own parent.
  if (newExercises.length) await ctx.store.insert('exercise_library', newExercises);
  await ctx.store.insert('workout_sessions', [session]);
  await ctx.store.insert('workout_exercises', workoutExercises);
  await ctx.store.insert('workout_sets', sets);
  return {
    workout_id: sessionId, date, name, exercises: report, total_sets: totalSets, total_reps: totalReps, volume_kg: session.total_volume_kg,
    personal_records: prs, note: newExercises.length ? 'Exercises not found in the library were added to My exercises.' : undefined,
  };
}

async function logWeight(args: Record<string, unknown>, ctx: ConnectorContext) {
  const date = dateArg(args.date, ctx);
  const values = {
    weight_kg: num(args.weight_kg, 'weight_kg', { min: 20, max: 400 }),
    body_fat_pct: num(args.body_fat_pct, 'body_fat_pct', { min: 2, max: 75 }),
    waist_cm: num(args.waist_cm, 'waist_cm', { min: 30, max: 250 }),
  };
  if (values.weight_kg == null && values.body_fat_pct == null && values.waist_cm == null) throw new ToolInputError('give weight_kg, body_fat_pct or waist_cm');
  const today = localDate(ctx.now(), ctx.timeZone);
  const row = stamp(ctx, {
    date, measured_at: date === today ? ctx.now().toISOString() : zonedTime(date, '08:00', ctx.timeZone).toISOString(),
    ...values, chest_cm: null, arms_cm: null, thighs_cm: null, hips_cm: null, neck_cm: null, source: 'manual', healthkit_uuid: null, notes: null,
  });
  await ctx.store.insert('body_measurements', [row]);
  const previous = (await ctx.store.select('body_measurements', { lt: { date }, order: { column: 'measured_at', ascending: false }, limit: 10, columns: 'id,date,weight_kg' }))
    .find((w) => w.weight_kg != null);
  return {
    id: row.id, date, ...values,
    change_since_last_kg: values.weight_kg != null && previous ? round1(values.weight_kg - n0(previous.weight_kg)) : undefined,
    last_weigh_in: previous ? { date: previous.date, weight_kg: n0(previous.weight_kg) } : undefined,
  };
}

async function logWater(args: Record<string, unknown>, ctx: ConnectorContext) {
  const date = dateArg(args.date, ctx);
  const amount = Math.round(num(args.amount_ml, 'amount_ml', { required: true, min: 1, max: 5000 })!);
  const row = stamp(ctx, { date, amount_ml: amount, logged_at: ctx.now().toISOString() });
  await ctx.store.insert('water_entries', [row]);
  const all = await ctx.store.select('water_entries', { eq: { date }, columns: 'id,amount_ml' });
  return { id: row.id, date, added_ml: amount, total_today_ml: all.reduce((s, w) => s + n0(w.amount_ml), 0) };
}

async function deleteEntry(args: Record<string, unknown>, ctx: ConnectorContext) {
  const kind = str(args.kind, 'kind', { required: true, max: 10 })!;
  const id = str(args.id, 'id', { required: true, max: 40 })!;
  const tables: Record<string, Table> = { food: 'food_entries', workout: 'workout_sessions', water: 'water_entries', weight: 'body_measurements' };
  const table = tables[kind];
  if (!table) throw new ToolInputError('kind must be food, workout, water or weight');
  const now = ctx.now().toISOString();
  const patch = { deleted_at: now, updated_at: now };
  if (!(await ctx.store.update(table, id, patch))) throw new ToolInputError(`No ${kind} entry with id ${id}`);
  if (table === 'workout_sessions') {
    for (const child of ['workout_exercises', 'workout_sets'] as const) {
      for (const r of await ctx.store.select(child, { eq: { session_id: id }, columns: 'id' })) await ctx.store.update(child, r.id, patch);
    }
  }
  return { deleted: kind, id };
}

// ---------------------------------------------------------------------------------------
// Tool catalogue
// ---------------------------------------------------------------------------------------
const DATE = { type: 'string', description: 'YYYY-MM-DD, "today" or "yesterday" in the user\'s time zone. Defaults to today.' };

export const TOOLS = [
  {
    name: 'get_day',
    title: 'Get a day in Forma',
    description: 'Read one day from the user\'s Forma app: calorie and macro target, what was eaten per meal (with entry ids and whether values are estimates), totals and what is left, water, workouts and the latest weight. Call this before answering questions like "how many calories do I have left?".',
    inputSchema: { type: 'object', properties: { date: DATE }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: getDay,
  },
  {
    name: 'get_summary',
    title: 'Get recent days',
    description: 'Per-day calories and macros, averages on logged days, workouts and weigh-ins for the last N days (default 7, max 31).',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 31 } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: getSummary,
  },
  {
    name: 'find_my_foods',
    title: 'Search my foods',
    description: 'Search the user\'s own saved foods, saved meals and past diary entries (English or Arabic). Use this BEFORE estimating: if the food is there, log it with copy_of so the user\'s exact values are reused instead of a guess.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Food name, e.g. "oats" or "شوفان"' } }, required: ['query'], additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: findMyFoods,
  },
  {
    name: 'log_food',
    title: 'Log food',
    description: 'Add foods to the user\'s Forma diary. For each item EITHER pass copy_of (from find_my_foods) with optional servings, OR pass name, amount and your best nutrition values. Values you provide are saved and shown as estimates unless from_label is true (copied from a nutrition label or official menu). Never invent precision: give realistic whole-portion estimates. Confirm what you logged to the user.',
    inputSchema: {
      type: 'object',
      properties: {
        date: DATE,
        meal: { type: 'string', enum: [...MEALS], description: 'Defaults to the meal for the current time.' },
        items: {
          type: 'array', minItems: 1, maxItems: 30,
          items: {
            type: 'object',
            properties: {
              copy_of: { type: 'string', description: 'food:…, entry:… or meal:… from find_my_foods' },
              servings: { type: 'number', description: 'Multiplier for copy_of (default 1)' },
              name: { type: 'string' },
              amount: { type: 'string', description: 'Portion as the user said it, e.g. "2 eggs", "1 cup", "250 g"' },
              calories: { type: 'number' },
              protein_g: { type: 'number' },
              carbs_g: { type: 'number' },
              fat_g: { type: 'number' },
              fiber_g: { type: 'number' },
              from_label: { type: 'boolean', description: 'true only when the values come from a label or official nutrition info' },
            },
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    },
    run: logFood,
  },
  {
    name: 'log_workout',
    title: 'Log a workout',
    description: 'Save a finished workout. Use standard English exercise names (e.g. "Barbell Bench Press - Medium Grip", "Barbell Squat", "Pullups", "Running, Treadmill"); they are matched to the app\'s exercise library, and unknown ones become custom exercises. Weights in kg (convert lb × 0.4536). Personal records are detected the same way the app does.',
    inputSchema: {
      type: 'object',
      properties: {
        date: DATE,
        start_time: { type: 'string', description: 'HH:MM, 24-hour local time (optional)' },
        name: { type: 'string', description: 'e.g. "Push day"' },
        duration_minutes: { type: 'number' },
        notes: { type: 'string' },
        exercises: {
          type: 'array', minItems: 1, maxItems: 30,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              equipment: { type: 'string', description: 'barbell, dumbbell, machine, cable, bodyweight, kettlebell, bands or other' },
              muscle: { type: 'string', enum: MUSCLES, description: 'Primary muscle, used only if a new custom exercise is created' },
              exercise_type: { type: 'string', enum: EXERCISE_TYPES },
              sets: {
                type: 'array', minItems: 1, maxItems: 50,
                items: {
                  type: 'object',
                  properties: {
                    weight_kg: { type: 'number' },
                    reps: { type: 'integer' },
                    duration_seconds: { type: 'integer' },
                    distance_m: { type: 'number' },
                    type: { type: 'string', enum: SET_TYPES },
                  },
                  additionalProperties: false,
                },
              },
            },
            required: ['name', 'sets'],
            additionalProperties: false,
          },
        },
      },
      required: ['exercises'],
      additionalProperties: false,
    },
    run: logWorkout,
  },
  {
    name: 'log_weight',
    title: 'Log weight',
    description: 'Save a weigh-in (kg) and optionally body fat % and waist (cm).',
    inputSchema: {
      type: 'object',
      properties: { date: DATE, weight_kg: { type: 'number' }, body_fat_pct: { type: 'number' }, waist_cm: { type: 'number' } },
      additionalProperties: false,
    },
    run: logWeight,
  },
  {
    name: 'log_water',
    title: 'Log water',
    description: 'Add water in millilitres (a glass is about 250 ml, a small bottle 330–500 ml).',
    inputSchema: { type: 'object', properties: { date: DATE, amount_ml: { type: 'integer', minimum: 1, maximum: 5000 } }, required: ['amount_ml'], additionalProperties: false },
    run: logWater,
  },
  {
    name: 'delete_entry',
    title: 'Delete an entry',
    description: 'Remove a food, workout, water or weight entry the user asks to undo. Get the id from get_day or from the log_* result. Only use when the user asks.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['food', 'workout', 'water', 'weight'] }, id: { type: 'string' } },
      required: ['kind', 'id'],
      additionalProperties: false,
    },
    annotations: { destructiveHint: true },
    run: deleteEntry,
  },
] as const;

export const INSTRUCTIONS = `Forma is the user's personal fitness and nutrition app. These tools read and write their own diary.
- Answer in the user's language (often Gulf Arabic). Keep confirmations short: what you logged, calories, and what is left today.
- Before estimating a food, call find_my_foods; reuse their values with copy_of when there is a match.
- Your own nutrition numbers are estimates: give realistic values for the portion described and never claim they are exact.
- Do not log anything the user did not ask you to log. If a portion is unclear, assume a typical one and say so.
- There is no tool to change the calorie target: suggest changes, and the user decides in the app.`;

// ---------------------------------------------------------------------------------------
// MCP (JSON-RPC 2.0 over Streamable HTTP, stateless)
// ---------------------------------------------------------------------------------------
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
export const SERVER_INFO = { name: 'forma', title: 'Forma', version: '1.0.0' };

type JsonRpcId = string | number | null;
interface JsonRpcRequest { jsonrpc?: string; id?: JsonRpcId; method?: string; params?: Record<string, unknown> }

const rpcError = (id: JsonRpcId, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
const rpcResult = (id: JsonRpcId, result: unknown) => ({ jsonrpc: '2.0', id, result });

async function handleOne(msg: unknown, ctx: ConnectorContext): Promise<unknown | null> {
  if (!isObj(msg)) return rpcError(null, -32600, 'Invalid request');
  const req = msg as JsonRpcRequest;
  const isNotification = !('id' in req) || req.id === undefined;
  const id = (req.id ?? null) as JsonRpcId;
  if (typeof req.method !== 'string') return isNotification ? null : rpcError(id, -32600, 'Invalid request');
  if (isNotification) return null; // notifications/initialized, notifications/cancelled, …

  switch (req.method) {
    case 'initialize': {
      const asked = String(req.params?.protocolVersion ?? '');
      return rpcResult(id, {
        protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case 'resources/list':
      return rpcResult(id, { resources: [] });
    case 'prompts/list':
      return rpcResult(id, { prompts: [] });
    case 'tools/call': {
      const name = req.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
      const args = isObj(req.params?.arguments) ? (req.params!.arguments as Record<string, unknown>) : {};
      try {
        const result = (await tool.run(args, ctx)) as Record<string, unknown>;
        const clean = JSON.parse(JSON.stringify(result)) as Record<string, unknown>;
        return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(clean) }], structuredContent: clean });
      } catch (e) {
        if (e instanceof ToolInputError) return rpcResult(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
        return rpcResult(id, { content: [{ type: 'text', text: 'Forma could not save this right now. Please try again.' }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${req.method}`);
  }
}

/**
 * Handles one POSTed JSON-RPC message (or a batch). Returns the response body, or null when
 * every message was a notification (the HTTP layer answers 202 Accepted).
 */
export async function handleMcp(body: unknown, ctx: ConnectorContext): Promise<unknown | null> {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleOne(m, ctx)))).filter((r) => r !== null);
    return out.length ? out : null;
  }
  return handleOne(body, ctx);
}

/** A connector key: "forma_" + 43 url-safe characters (32 random bytes). Only its SHA-256 is stored. */
export const TOKEN_PATTERN = /^forma_[A-Za-z0-9_-]{43}$/;
