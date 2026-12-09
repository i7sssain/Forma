import { applyFoods, applyMealPlan, applyMeasurements, applyProgram, applyWorkout, CLAUDE_INSTRUCTIONS, planProgram, exerciseLibrary, extractJson, matchExercise, parseClaudeReply, planExercises, type ParsedImport } from '@/features/claudeImport';
import { BUILTIN_EXERCISES } from '@/features/workouts';
import { getRows, useDb } from '@/store/db';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: null }));
let mockSeq = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockSeq}` }));

const TODAY = '2026-12-09';
const NOON = new Date(2026, 11, 9, 13, 0);
const parse = (text: string) => parseClaudeReply(text, { today: TODAY, now: NOON });
const ok = (text: string) => {
  const r = parse(text);
  if ('error' in r) throw new Error(`unexpected ${r.error}`);
  return r as ParsedImport;
};

const reply = (json: object) => `Logged your lunch.\n\n\`\`\`forma\n${JSON.stringify(json, null, 2)}\n\`\`\`\nAnything else?`;

describe('reading Claude replies', () => {
  it('finds the forma block inside a normal chat reply', () => {
    expect(extractJson('Sure!\n```forma\n{"forma":1}\n```\nDone')).toBe('{"forma":1}');
    expect(extractJson('```json\n{"foods":[]}\n```')).toBe('{"foods":[]}');
    expect(extractJson('{"foods":[]}')).toBe('{"foods":[]}');
    expect(extractJson('I ate 2 eggs')).toBeNull();
  });

  it('reads foods, defaulting the date to today and the meal to the time of day', () => {
    const r = ok(reply({ forma: 1, foods: [{ name: 'Boiled eggs', amount: '2 large', calories: 155.6, protein_g: 12.6, carbs_g: '1.1', fat_g: 10.61 }] }));
    expect(r.foods).toEqual([
      { name: 'Boiled eggs', amount: '2 large', meal: 'lunch', date: TODAY, calories: 156, protein_g: 12.6, carbs_g: 1.1, fat_g: 10.6, fiber_g: null, fromLabel: false, save: false },
    ]);
    expect(r.problems).toEqual([]);
  });

  it('accepts meal aliases (snack, Arabic) and yesterday', () => {
    const r = ok(reply({ foods: [
      { name: 'Dates', calories: 120, meal: 'snack', date: 'yesterday' },
      { name: 'فول', calories: 300, meal: 'فطور' },
    ] }));
    expect(r.foods.map((f) => [f.meal, f.date])).toEqual([['snacks', '2026-12-08'], ['breakfast', TODAY]]);
  });

  it('skips items with missing calories, future dates or bad dates, and says why', () => {
    const r = ok(reply({ foods: [
      { name: 'Rice', calories: 200 },
      { name: 'Mystery', protein_g: 3 },
      { name: 'Tomorrow lunch', calories: 500, date: '2026-12-10' },
      { name: 'Typo', calories: 100, date: '2026-13-40' },
    ] }));
    expect(r.foods.map((f) => f.name)).toEqual(['Rice']);
    expect(r.problems).toHaveLength(3);
    expect(r.problems[0]).toContain('Mystery');
    expect(r.problems[1]).toContain('future');
  });

  it('reports broken or missing blocks', () => {
    expect(parse('')).toEqual({ error: 'empty' });
    expect(parse('You had a great day!')).toEqual({ error: 'no_block' });
    expect(parse('```forma\n{"foods": [ {"name": "Rice", \n```')).toEqual({ error: 'bad_json' });
    expect(parse('```forma\n{"forma": 1}\n```')).toEqual({ error: 'nothing' });
  });

  it('reads workouts with detailed sets, compact sets, pounds and timed sets', () => {
    const r = ok(reply({ workouts: [{
      name: 'Push day', start_time: '18:30', duration_min: 50,
      exercises: [
        { name: 'Barbell Bench Press', muscle: 'chest', sets: [{ reps: 10, weight_kg: 60 }, { reps: 8, weight_lb: 135 }] },
        { name: 'Dips', muscle: 'triceps', sets: 3, reps: 12 },
        { name: 'Plank', muscle: 'abs', sets: [{ duration_sec: 60 }] },
        { name: 'Nothing', sets: [{}] },
      ],
    }] }));
    const w = r.workouts[0];
    expect(w).toMatchObject({ name: 'Push day', date: TODAY, startTime: '18:30', durationMin: 50 });
    expect(w.exercises[0].sets.map((s) => s.weight_kg)).toEqual([60, 61.2]);
    expect(w.exercises[1].sets).toHaveLength(3);
    expect(w.exercises[2].sets[0]).toMatchObject({ reps: null, duration_seconds: 60 });
    expect(w.exercises).toHaveLength(3);
    expect(r.problems).toEqual(['Push day: Nothing: no sets with reps, time or distance']);
  });

  it('gives the same block the same fingerprint (duplicate warning)', () => {
    const text = reply({ foods: [{ name: 'Rice', calories: 200 }] });
    expect(ok(text).fingerprint).toBe(ok(`Again:\n${text}`).fingerprint);
    expect(ok(text).fingerprint).not.toBe(ok(reply({ foods: [{ name: 'Rice', calories: 210 }] })).fingerprint);
  });

  it('documents every field the parser reads in the instructions', () => {
    for (const field of ['"foods"', '"workouts"', '"meal"', '"from_label"', '"save"', '"weight_kg"', '"weight_lb"', '"duration_sec"', '"start_time"', '"duration_min"', '"muscle"', '"equipment"']) {
      expect(CLAUDE_INSTRUCTIONS).toContain(field);
    }
  });
});

describe('matching exercise names to the library', () => {
  const name = (n: string, eq?: string) => matchExercise(n, BUILTIN_EXERCISES, eq)?.name ?? null;

  it('matches exact names and close names', () => {
    expect(name('barbell squat')).toBe('Barbell Squat');
    expect(name('Pullups')).toBe('Pullups');
    expect(name('Bench Press', 'barbell')).toMatch(/Bench Press/);
    expect(name('Dumbbell Bicep Curl')).toBe('Dumbbell Bicep Curl');
  });

  it('returns null for something the library does not have', () => {
    expect(name('Underwater basket weaving')).toBeNull();
  });
});

describe('adding to the diary', () => {
  beforeEach(() => {
    useDb.setState({ userId: 'u1', hydrated: true, food_entries: {}, food_items: {}, workout_sessions: {}, workout_exercises: {}, workout_sets: {}, exercise_library: {}, outbox: {} });
  });

  it('logs foods as estimates, with labels kept as user values and optional saving to My foods', () => {
    const r = ok(reply({ foods: [
      { name: 'Chicken kabsa', amount: '1 plate', calories: 650, protein_g: 35, carbs_g: 80, fat_g: 20, meal: 'lunch' },
      { name: 'Protein bar', calories: 210, protein_g: 20, from_label: true, save: true, meal: 'snacks' },
    ] }));
    applyFoods(r.foods);
    const entries = getRows('food_entries').sort((a, b) => a.calories - b.calories);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ name: 'Chicken kabsa (1 plate)', calories: 650, is_estimated: true, is_verified: false, source: 'quick_add', meal: 'lunch', date: TODAY });
    expect(entries[0]).toMatchObject({ name: 'Protein bar', is_estimated: false, is_verified: false, source: 'user' });
    const saved = getRows('food_items');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: 'Protein bar', source: 'user', is_verified: false, is_estimated: false, base_unit: 'serving' });
    expect(entries[0].food_item_id).toBe(saved[0].id);
    // Queued for sync like any other write.
    expect(Object.keys(useDb.getState().outbox)).toHaveLength(3);
  });

  it('logs a completed workout at its own time, with totals, and creates unknown exercises once', () => {
    const r = ok(reply({ workouts: [{
      name: 'Evening', date: '2026-12-08', start_time: '18:00', duration_min: 45,
      exercises: [
        { name: 'Barbell Squat', muscle: 'quadriceps', equipment: 'barbell', sets: [{ reps: 5, weight_kg: 100 }, { reps: 5, weight_kg: 100 }] },
        { name: 'Zercher carry walk', muscle: 'back', equipment: 'barbell', sets: [{ duration_sec: 40 }] },
        { name: 'Zercher carry walk', muscle: 'back', equipment: 'barbell', sets: [{ duration_sec: 30 }] },
      ],
    }] }));
    const w = r.workouts[0];
    const id = applyWorkout(w, planExercises(w, exerciseLibrary()), NOON);
    const s = useDb.getState().workout_sessions[id];
    expect(s.status).toBe('completed');
    expect(new Date(s.started_at).getHours()).toBe(18);
    expect(s.duration_seconds).toBe(45 * 60);
    expect(s.total_volume_kg).toBe(1000);
    expect(s.total_sets).toBe(4);
    const custom = getRows('exercise_library');
    expect(custom).toHaveLength(1);
    expect(custom[0]).toMatchObject({ name: 'Zercher carry walk', primary_muscle: 'back', exercise_type: 'duration', source: 'user' });
    expect(getRows('workout_sets').every((x) => x.completed)).toBe(true);
    expect(getRows('workout_exercises')).toHaveLength(3);
  });
});

describe('weight, programs and meal plans from Claude', () => {
  beforeEach(() => {
    useDb.setState({ userId: 'u1', hydrated: true, meals: {}, body_measurements: {}, workout_templates: {}, workout_template_exercises: {}, exercise_library: {}, outbox: {} });
  });

  it('still reads version-1 blocks the same way (same fingerprint)', () => {
    const r = ok(reply({ forma: 1, foods: [{ name: 'Rice', calories: 200 }] }));
    expect(r.measurements).toEqual([]);
    expect(r.programs).toEqual([]);
    expect(r.mealPlan).toBeNull();
  });

  it('reads and logs weigh-ins, converting pounds and inches, and rejects impossible values', () => {
    const r = ok(reply({ measurements: [
      { weight_kg: 81.24, waist_cm: 86 },
      { date: 'yesterday', weight_lb: 180, waist_in: 34 },
      { weight_kg: 900 },
    ] }));
    expect(r.measurements).toEqual([
      { date: TODAY, values: { weight_kg: 81.2, waist_cm: 86 } },
      { date: '2026-12-08', values: { weight_kg: 81.6, waist_cm: 86.4 } },
    ]);
    expect(r.problems[0]).toContain('weight_kg out of range');
    expect(applyMeasurements(r.measurements)).toBe(2);
    expect(getRows('body_measurements').map((m) => m.weight_kg).sort()).toEqual([81.2, 81.6]);
  });

  it('saves a program as one routine per day, with rep ranges kept as notes', () => {
    const r = ok(reply({ programs: [{ name: 'Upper/Lower', days: [
      { name: 'Upper A', exercises: [
        { name: 'Barbell Bench Press', muscle: 'chest', equipment: 'barbell', sets: 4, reps: '6-8', rest_sec: 120 },
        { name: 'Cable face pull variation X', muscle: 'shoulders', equipment: 'cable', sets: 3, reps: 15 },
      ] },
      { name: 'Lower A', exercises: [{ name: 'Barbell Squat', muscle: 'quadriceps', sets: 3, reps: '5' }] },
    ] }] }));
    const p = r.programs[0];
    expect(p.days[0].exercises[0]).toMatchObject({ repRange: '6–8', restSeconds: 120, notes: '6–8 reps' });
    expect(p.days[0].exercises[0].sets).toEqual(Array(4).fill({ type: 'working', weight_kg: null, reps: 6 }));
    const templates = applyProgram(planProgram(p, exerciseLibrary()));
    expect(templates.map((t) => t.name)).toEqual(['Upper/Lower: Upper A', 'Upper/Lower: Lower A']);
    expect(getRows('workout_template_exercises')).toHaveLength(3);
    expect(getRows('exercise_library').map((e) => e.name)).toEqual(['Cable face pull variation X']);
  });

  it('saves a meal plan as saved meals marked as estimates, and can replace the previous plan', () => {
    const plan = {
      name: 'Week 1',
      meals: [
        { day: 'Sunday', meal: 'breakfast', name: 'Oats', foods: [{ name: 'Rolled oats', amount: '60 g', calories: 228, protein_g: 8, carbs_g: 40, fat_g: 4 }, { name: 'Banana', calories: 105 }] },
        { day: 'Sunday', meal: 'lunch', name: 'Chicken rice', foods: [{ name: 'Chicken', calories: 250 }] },
        { day: 'Monday', meal: 'dinner', name: 'Mystery', foods: [{ name: 'No calories' }] },
      ],
      shopping_list: ['Rolled oats, 500 g', { name: 'Bananas', amount: '6' }],
    };
    const r = ok(reply({ meal_plan: plan }));
    expect(r.mealPlan!.meals).toHaveLength(2);
    expect(r.mealPlan!.shopping).toEqual(['Rolled oats, 500 g', 'Bananas, 6']);
    expect(r.problems.some((x) => x.includes('Mystery'))).toBe(true);
    const first = applyMealPlan(r.mealPlan!);
    expect(first.map((m) => m.name)).toEqual(['Sunday: Oats', 'Sunday: Chicken rice']);
    expect(first[0].items[0]).toMatchObject({ name: 'Rolled oats (60 g)', calories: 228, is_estimated: true, source: 'quick_add' });
    const second = applyMealPlan(r.mealPlan!, first.map((m) => m.id));
    expect(getRows('meals').map((m) => m.id).sort()).toEqual(second.map((m) => m.id).sort());
  });

  it('documents the new kinds in the instructions', () => {
    for (const field of ['"measurements"', '"programs"', '"meal_plan"', '"shopping_list"', '"rest_sec"', '"weight_lb"']) expect(CLAUDE_INSTRUCTIONS).toContain(field);
  });
});
