import {
  addDays, handleMcp, isPr, localDate, matchExercise, mealForHour, TOKEN_PATTERN, TOOLS, zonedTime,
  type ConnectorContext, type ConnectorStore, type Query, type Row, type Table,
} from '../supabase/functions/_shared/connector';
import { base64Url } from '@/features/connector';
import { estimateOneRepMax, isPersonalRecord } from '@/lib/training';

jest.mock('@/lib/supabase', () => ({ supabase: null }));

/** In-memory store with the same contract as the Edge Function's: one user, no deleted rows. */
function memoryStore(userId: string, seed: Partial<Record<Table, Row[]>>) {
  const db: Record<string, Row[]> = {};
  for (const [t, rows] of Object.entries(seed)) db[t] = rows!.map((r) => ({ deleted_at: null, ...r }));
  const rowsOf = (t: string) => (db[t] ??= []);
  const matches = (r: Row, q: Query) =>
    r.user_id === userId && !r.deleted_at
    && Object.entries(q.eq ?? {}).every(([k, v]) => r[k] === v)
    && Object.entries(q.gte ?? {}).every(([k, v]) => (r[k] as string | number) >= v)
    && Object.entries(q.lte ?? {}).every(([k, v]) => (r[k] as string | number) <= v)
    && Object.entries(q.lt ?? {}).every(([k, v]) => (r[k] as string | number) < v)
    && Object.entries(q.in ?? {}).every(([k, v]) => v.includes(r[k] as string));
  const store: ConnectorStore = {
    async select(table, q = {}) {
      let out = rowsOf(table).filter((r) => matches(r, q));
      if (q.order) {
        const { column, ascending } = q.order;
        out = [...out].sort((a, b) => ((a[column] as string) < (b[column] as string) ? -1 : (a[column] as string) > (b[column] as string) ? 1 : 0) * (ascending ? 1 : -1));
      }
      return out.slice(0, q.limit ?? 1000).map((r) => ({ ...r }));
    },
    async exerciseLibrary() {
      return rowsOf('exercise_library').filter((r) => (r.user_id == null || r.user_id === userId) && !r.deleted_at);
    },
    async insert(table, rows) {
      rowsOf(table).push(...rows.map((r) => ({ ...r, user_id: userId })));
    },
    async update(table, id, patch) {
      const r = rowsOf(table).find((x) => x.id === id && x.user_id === userId && !x.deleted_at);
      if (!r) return false;
      Object.assign(r, patch);
      return true;
    },
  };
  return { store, db };
}

const ME = 'user-me';
const OTHER = 'user-other';
// 2026-12-10 09:30 in Riyadh (UTC+3)
const NOW = new Date('2026-12-10T06:30:00Z');

function setup(extra: Partial<Record<Table, Row[]>> = {}) {
  let i = 0;
  const seed: Partial<Record<Table, Row[]>> = {
    nutrition_goals: [
      { id: 'g1', user_id: ME, effective_date: '2026-11-01', calories: 2200, protein_g: 160, carbs_g: 220, fat_g: 70 },
      { id: 'g-other', user_id: OTHER, effective_date: '2026-12-01', calories: 1500, protein_g: 100, carbs_g: 150, fat_g: 50 },
    ],
    user_profiles: [{ id: ME, user_id: ME, water_target_ml: 3000, unit_weight: 'kg' }],
    food_items: [
      { id: 'oats', user_id: ME, name: 'Oats', name_ar: 'شوفان', brand: null, source: 'user', is_verified: false, is_estimated: false, base_amount: 40, base_unit: 'g', calories: 150, protein_g: 5, carbs_g: 27, fat_g: 3, servings: [] },
      { id: 'secret', user_id: OTHER, name: 'Other person oats', source: 'user', base_amount: 1, base_unit: 'serving', calories: 999, protein_g: 0, carbs_g: 0, fat_g: 0, servings: [] },
    ],
    food_entries: [
      { id: 'e1', user_id: ME, date: '2026-12-09', meal: 'breakfast', name: 'Egg, whole, boiled', quantity: 2, unit: 'srv:1 large', base_quantity: 100, calories: 155, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6, fiber_g: null, source: 'usda', is_verified: true, is_estimated: false, food_item_id: null, recipe_id: null, sort_order: 0, logged_at: '2026-12-09T05:00:00Z' },
      { id: 'e-other', user_id: OTHER, date: '2026-12-10', meal: 'breakfast', name: 'Not mine', quantity: 1, unit: 'serving', calories: 500, protein_g: 0, carbs_g: 0, fat_g: 0, source: 'quick_add', is_verified: false, is_estimated: true, sort_order: 0, logged_at: '2026-12-10T05:00:00Z' },
    ],
    exercise_library: [
      { id: 'bench', user_id: null, name: 'Barbell Bench Press - Medium Grip', name_ar: null, equipment: 'barbell', exercise_type: 'weight_reps', primary_muscle: 'chest' },
      { id: 'bench-close', user_id: null, name: 'Close-Grip Barbell Bench Press', name_ar: null, equipment: 'barbell', exercise_type: 'weight_reps', primary_muscle: 'triceps' },
      { id: 'pullups', user_id: null, name: 'Pullups', name_ar: null, equipment: 'bodyweight', exercise_type: 'bodyweight_reps', primary_muscle: 'back' },
      { id: 'their-custom', user_id: OTHER, name: 'Secret Move', name_ar: null, equipment: 'other', exercise_type: 'weight_reps', primary_muscle: 'abs' },
    ],
    workout_sessions: [{ id: 's-old', user_id: ME, name: 'Push', status: 'completed', started_at: '2026-12-03T15:00:00Z', duration_seconds: 3600, total_sets: 2, total_reps: 16, total_volume_kg: 1280 }],
    workout_exercises: [{ id: 'we-old', user_id: ME, session_id: 's-old', exercise_id: 'bench', sort_order: 0 }],
    workout_sets: [
      { id: 'set-1', user_id: ME, session_id: 's-old', workout_exercise_id: 'we-old', set_index: 0, set_type: 'working', weight_kg: 80, reps: 8, completed: true },
      { id: 'set-2', user_id: ME, session_id: 's-old', workout_exercise_id: 'we-old', set_index: 1, set_type: 'working', weight_kg: 80, reps: 8, completed: true },
    ],
    body_measurements: [{ id: 'w1', user_id: ME, date: '2026-12-03', measured_at: '2026-12-03T05:00:00Z', weight_kg: 82.4 }],
    ...extra,
  };
  const { store, db } = memoryStore(ME, seed);
  const ctx: ConnectorContext = { store, timeZone: 'Asia/Riyadh', now: () => NOW, uuid: () => `id-${++i}` };
  let rpcId = 0;
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await handleMcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }, ctx)) as {
      result: { isError?: boolean; content: { text: string }[]; structuredContent?: Record<string, any> };
    };
    return res.result;
  };
  return { ctx, db, call };
}

describe('MCP protocol', () => {
  it('initializes, lists tools and ignores notifications', async () => {
    const { ctx } = setup();
    const init = (await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } }, ctx)) as any;
    expect(init.result.protocolVersion).toBe('2025-06-18');
    expect(init.result.capabilities.tools).toBeDefined();
    expect(init.result.serverInfo.name).toBe('forma');
    const unknownVersion = (await handleMcp({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2099-01-01' } }, ctx)) as any;
    expect(unknownVersion.result.protocolVersion).toBe('2025-06-18');

    expect(await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx)).toBeNull();
    const list = (await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, ctx)) as any;
    const names = list.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(['get_day', 'get_summary', 'find_my_foods', 'log_food', 'log_workout', 'log_weight', 'log_water', 'delete_entry']);
    expect(list.result.tools.every((t: Record<string, unknown>) => t.inputSchema && !('run' in t))).toBe(true);
    // No tool may change the calorie target.
    expect(JSON.stringify(TOOLS.map((t) => t.name))).not.toMatch(/goal|target/);

    const batch = (await handleMcp([{ jsonrpc: '2.0', id: 4, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/cancelled' }], ctx)) as any[];
    expect(batch).toEqual([{ jsonrpc: '2.0', id: 4, result: {} }]);
    const missing = (await handleMcp({ jsonrpc: '2.0', id: 5, method: 'sampling/createMessage' }, ctx)) as any;
    expect(missing.error.code).toBe(-32601);
  });

  it('accepts only well-formed connector keys', () => {
    expect(base64Url(new TextEncoder().encode('hello'))).toBe('aGVsbG8');
    expect(base64Url(new Uint8Array([251, 255]))).toBe('-_8');
    const bytes = new Uint8Array(32).map((_, i) => (i * 37 + 11) % 256);
    expect(TOKEN_PATTERN.test(`forma_${base64Url(bytes)}`)).toBe(true); // what the app makes
    expect(TOKEN_PATTERN.test(`forma_${'A'.repeat(43)}`)).toBe(true);
    expect(TOKEN_PATTERN.test('forma_short')).toBe(false);
    expect(TOKEN_PATTERN.test(`Bearer forma_${'A'.repeat(43)}`)).toBe(false);
  });
});

describe('time zone helpers', () => {
  it('uses the owner\'s local day and meal', () => {
    expect(localDate(new Date('2026-12-09T22:30:00Z'), 'Asia/Riyadh')).toBe('2026-12-10');
    expect(localDate(new Date('2026-12-09T22:30:00Z'), 'UTC')).toBe('2026-12-09');
    expect(zonedTime('2026-12-10', '18:00', 'Asia/Riyadh').toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(zonedTime('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(mealForHour(9)).toBe('breakfast');
    expect(mealForHour(13)).toBe('lunch');
    expect(mealForHour(22)).toBe('snacks');
  });
});

describe('reading', () => {
  it('get_day shows only the owner\'s data with target and remaining', async () => {
    const { call } = setup();
    const day = (await call('get_day', { date: 'yesterday' })).structuredContent!;
    expect(day.date).toBe('2026-12-09');
    expect(day.calorie_target.calories).toBe(2200); // not the other user's 1500
    expect(day.eaten.calories).toBe(155);
    expect(day.remaining.calories).toBe(2045);
    expect(day.meals.breakfast[0]).toMatchObject({ id: 'e1', values: 'verified database' });
    expect(day.water_ml.target).toBe(3000);
    expect(day.latest_weight.weight_kg).toBe(82.4);

    const today = (await call('get_day')).structuredContent!;
    expect(today.date).toBe('2026-12-10');
    expect(today.eaten.calories).toBe(0); // the other user's 500 kcal is invisible
  });

  it('find_my_foods searches own foods and past entries in Arabic and English', async () => {
    const { call } = setup();
    const ar = (await call('find_my_foods', { query: 'شوفان' })).structuredContent!;
    expect(ar.results).toHaveLength(1);
    expect(ar.results[0]).toMatchObject({ copy_of: 'food:oats', calories: 150 });
    const oats = (await call('find_my_foods', { query: 'oats' })).structuredContent!;
    expect(oats.results.map((r: { name: string }) => r.name)).toEqual(['Oats']); // never "Other person oats"
    const egg = (await call('find_my_foods', { query: 'egg' })).structuredContent!;
    expect(egg.results[0]).toMatchObject({ copy_of: 'entry:e1', kind: 'logged before', values: 'verified database' });
  });

  it('get_summary averages logged days only', async () => {
    const { call } = setup();
    const s = (await call('get_summary', { days: 7 })).structuredContent!;
    expect(s.from).toBe('2026-12-04');
    expect(s.days).toHaveLength(7);
    expect(s.days_logged).toBe(1);
    expect(s.average_calories_on_logged_days).toBe(155);
    expect(s.workouts).toEqual([]); // the Push workout was on 12-03, outside the window
  });
});

describe('logging food', () => {
  it('saves Claude\'s numbers as labelled estimates and reuses the user\'s own values with copy_of', async () => {
    const { call, db } = setup();
    const res = await call('log_food', {
      meal: 'lunch',
      items: [
        { name: 'Chicken kabsa', amount: '1 plate', calories: 650, protein_g: 40, carbs_g: 80, fat_g: 18 },
        { name: 'Laban', calories: 120, protein_g: 8, carbs_g: 10, fat_g: 5, from_label: true },
        { copy_of: 'food:oats', servings: 2 },
        { copy_of: 'entry:e1' },
      ],
    });
    expect(res.isError).toBeUndefined();
    const mine = db.food_entries.filter((e) => e.date === '2026-12-10' && e.user_id === ME);
    expect(mine).toHaveLength(4);
    const [kabsa, laban, oats, egg] = mine;
    expect(kabsa).toMatchObject({ name: 'Chicken kabsa (1 plate)', meal: 'lunch', source: 'quick_add', is_estimated: true, calories: 650, sort_order: 0 });
    expect(laban).toMatchObject({ source: 'quick_add', is_estimated: false, sort_order: 1 });
    expect(oats).toMatchObject({ name: 'Oats', food_item_id: 'oats', quantity: 80, unit: 'g', calories: 300, protein_g: 10, source: 'user', is_estimated: false });
    expect(egg).toMatchObject({ name: 'Egg, whole, boiled', source: 'usda', is_verified: true, calories: 155, quantity: 2, unit: 'srv:1 large' });
    const out = res.structuredContent!;
    expect(out.day_eaten.calories).toBe(650 + 120 + 300 + 155);
    expect(out.logged[0].values).toBe('estimate');
  });

  it('defaults the meal to the owner\'s local time and refuses bad input without saving', async () => {
    const { call, db } = setup();
    await call('log_food', { items: [{ name: 'Dates', amount: '3', calories: 70 }] });
    expect(db.food_entries.at(-1)).toMatchObject({ meal: 'breakfast', date: '2026-12-10' });

    const before = db.food_entries.length;
    for (const items of [
      [{ name: 'No calories' }],
      [{ name: 'Huge', calories: 50000 }],
      [{ name: 'Negative', calories: -5 }],
      [{ copy_of: 'food:secret' }], // another user's food
      [{ copy_of: 'oats' }],
    ]) {
      const r = await call('log_food', { items });
      expect(r.isError).toBe(true);
    }
    expect((await call('log_food', { date: '2027-05-01', items: [{ name: 'x', calories: 1 }] })).isError).toBe(true);
    expect((await call('log_food', { meal: 'brunch', items: [{ name: 'x', calories: 1 }] })).isError).toBe(true);
    expect(db.food_entries.length).toBe(before);
  });
});

describe('logging workouts', () => {
  it('matches library exercises, creates custom ones and flags PRs like the app', async () => {
    const { call, db } = setup();
    const res = await call('log_workout', {
      name: 'Push day', duration_minutes: 50, start_time: '07:00',
      exercises: [
        { name: 'bench press', equipment: 'barbell', sets: [{ weight_kg: 85, reps: 6 }, { weight_kg: 80, reps: 8 }] },
        { name: 'Pullups', sets: [{ reps: 10 }, { reps: 8 }] },
        { name: 'Landmine press', muscle: 'shoulders', sets: [{ weight_kg: 20, reps: 12 }] },
      ],
    });
    expect(res.isError).toBeUndefined();
    const out = res.structuredContent!;
    expect(out.exercises.map((e: { saved_as: string }) => e.saved_as)).toEqual(['Barbell Bench Press - Medium Grip', 'Pullups', 'Landmine press']);
    expect(out.exercises[2].new_custom_exercise).toBe(true);
    expect(out.personal_records).toEqual(['Barbell Bench Press - Medium Grip']); // 85 kg beats 80 kg; first-ever pullups are not PRs
    expect(out).toMatchObject({ total_sets: 5, total_reps: 44, volume_kg: 85 * 6 + 80 * 8 + 20 * 12 });

    const session = db.workout_sessions.find((s) => s.id === out.workout_id)!;
    expect(session).toMatchObject({ status: 'completed', started_at: '2026-12-10T04:00:00.000Z', ended_at: '2026-12-10T04:50:00.000Z', duration_seconds: 3000, user_id: ME });
    const sets = db.workout_sets.filter((s) => s.session_id === session.id);
    expect(sets.map((s) => s.is_pr)).toEqual([true, false, false, false, false]);
    expect(sets.every((s) => s.completed && s.user_id === ME)).toBe(true);
    const custom = db.exercise_library.find((e) => e.name === 'Landmine press')!;
    expect(custom).toMatchObject({ user_id: ME, primary_muscle: 'shoulders', exercise_type: 'weight_reps', source: 'user' });
    expect(db.workout_exercises.filter((w) => w.session_id === session.id).map((w) => w.exercise_id)).toEqual(['bench', 'pullups', custom.id]);
  });

  it('never matches another user\'s custom exercise', () => {
    const { db } = setup();
    const library = db.exercise_library.filter((e) => e.user_id == null);
    expect(matchExercise('Secret Move', library)).toBeNull();
    expect(matchExercise('close grip bench', library)!.id).toBe('bench-close');
    expect(matchExercise('bench press', library)!.id).toBe('bench'); // everyday name, no history needed
    expect(matchExercise('Barbell bench press', library, 'barbell', new Set(['bench-close']))!.id).toBe('bench-close'); // what they usually do
    expect(matchExercise('pull-ups', library)!.id).toBe('pullups');
  });

  it('uses the same personal-record rule as the app', () => {
    const prior = { maxWeight: 80, maxE1rm: estimateOneRepMax(80, 8), maxReps: 8 };
    const cases: [number, number, 'weight_reps' | 'bodyweight_reps'][] = [[85, 3, 'weight_reps'], [75, 12, 'weight_reps'], [70, 8, 'weight_reps'], [0, 9, 'bodyweight_reps'], [0, 8, 'bodyweight_reps']];
    for (const [w, r, type] of cases) {
      const set = { weight_kg: w, reps: r, set_type: 'working' };
      expect(isPr(set, prior, type, true)).toBe(isPersonalRecord({ ...set, set_type: 'working', completed: true, deleted_at: null }, { ...prior, maxSetVolume: 640 }, type, true));
    }
  });
});

describe('weight, water and undo', () => {
  it('logs weight with the change since last time, water totals, and deletes only own entries', async () => {
    const { call, db } = setup();
    const w = (await call('log_weight', { weight_kg: 81.6 })).structuredContent!;
    expect(w).toMatchObject({ date: '2026-12-10', weight_kg: 81.6, change_since_last_kg: -0.8 });
    expect((await call('log_weight', {})).isError).toBe(true);

    await call('log_water', { amount_ml: 500 });
    const water = (await call('log_water', { amount_ml: 250 })).structuredContent!;
    expect(water.total_today_ml).toBe(750);

    const logged = (await call('log_food', { items: [{ name: 'Mistake', calories: 300 }] })).structuredContent!;
    const id = logged.logged[0].id;
    expect((await call('delete_entry', { kind: 'food', id })).isError).toBeUndefined();
    expect(db.food_entries.find((e) => e.id === id)!.deleted_at).toBeTruthy();
    expect((await call('delete_entry', { kind: 'food', id })).isError).toBe(true); // already gone
    expect((await call('delete_entry', { kind: 'food', id: 'e-other' })).isError).toBe(true);
    expect(db.food_entries.find((e) => e.id === 'e-other')!.deleted_at).toBeNull();

    expect((await call('delete_entry', { kind: 'workout', id: 's-old' })).isError).toBeUndefined();
    expect(db.workout_sets.filter((s) => s.session_id === 's-old').every((s) => s.deleted_at)).toBe(true);
  });
});
