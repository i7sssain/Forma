import { parseBackup, restoreBackup, type ParsedBackup } from '@/features/backup';
import { buildDaySummary } from '@/features/daySummary';
import { addDays, dateRange } from '@/lib/dates';
import { setsPerMuscle } from '@/lib/training';
import { calorieCheckIn, isCountedDay, macrosForNewTarget, summarizeWeek, targetRateFor, type DayTotals } from '@/lib/weekly';
import { getRows, useDb } from '@/store/db';
import type { FoodEntry, NutritionGoal } from '@/types/models';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: null }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: {} }));

const row = (id: string, updated_at: string, extra: object = {}) => ({ id, user_id: 'old-user', created_at: updated_at, updated_at, deleted_at: null, ...extra });

describe('backup files', () => {
  const file = (tables: object, extra: object = {}) => JSON.stringify({ app: 'Forma', version: 1, exported_at: '2026-12-01T10:00:00.000Z', tables, ...extra });

  it('reads a backup and counts what is in it, ignoring malformed rows', () => {
    const b = parseBackup(file({ food_entries: [row('a', '2026-12-01T00:00:00.000Z'), { nope: true }], workout_sessions: [], unknown_table: [row('x', '2026-12-01T00:00:00.000Z')] })) as ParsedBackup;
    expect(b.total).toBe(1);
    expect(b.counts).toEqual({ food_entries: 1 });
    expect(b.exportedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('rejects files that are not Forma backups', () => {
    expect(parseBackup('not json')).toEqual({ error: 'bad_json' });
    expect(parseBackup(JSON.stringify({ hello: 1 }))).toEqual({ error: 'not_forma' });
    expect(parseBackup(file({}, { version: 2 }))).toEqual({ error: 'newer_version' });
    expect(parseBackup(file({ food_entries: [] }))).toEqual({ error: 'empty' });
  });

  it('merges without deleting: newer edits win either way, and rows move to this account', () => {
    useDb.setState({
      userId: 'me', hydrated: true, outbox: {},
      food_entries: {
        keepMine: { ...row('keepMine', '2026-12-05T00:00:00.000Z', { name: 'mine newer' }), user_id: 'me' },
        takeTheirs: { ...row('takeTheirs', '2026-12-01T00:00:00.000Z', { name: 'mine older' }), user_id: 'me' },
        onlyMine: { ...row('onlyMine', '2026-12-01T00:00:00.000Z'), user_id: 'me' },
      } as never,
      user_profiles: {},
    });
    const b = parseBackup(file({
      food_entries: [row('keepMine', '2026-12-02T00:00:00.000Z', { name: 'backup older' }), row('takeTheirs', '2026-12-03T00:00:00.000Z', { name: 'backup newer' }), row('new', '2026-12-01T00:00:00.000Z')],
      user_profiles: [row('old-user', '2026-12-01T00:00:00.000Z', { display_name: 'Sam' })],
    })) as ParsedBackup;
    expect(restoreBackup(b)).toEqual({ added: 2, updated: 1, unchanged: 1 });
    const s = useDb.getState();
    expect((s.food_entries.keepMine as unknown as { name: string }).name).toBe('mine newer');
    expect((s.food_entries.takeTheirs as unknown as { name: string }).name).toBe('backup newer');
    expect(s.food_entries.onlyMine).toBeDefined();
    expect(s.food_entries.new.user_id).toBe('me');
    expect(s.user_profiles.me.display_name).toBe('Sam');
    expect(getRows('food_entries')).toHaveLength(4);
  });
});

describe('weekly report and calorie check-in', () => {
  const goal = { calories: 2000, protein_g: 150 };
  const days = (from: string, n: number, kcal: number, protein = 140): DayTotals[] =>
    dateRange(from, addDays(from, n - 1)).map((date) => ({ date, totals: { calories: kcal, protein_g: protein }, goal }));

  it('counts a day only when at least half the target was logged', () => {
    expect(isCountedDay({ date: 'x', totals: { calories: 999, protein_g: 0 }, goal })).toBe(false);
    expect(isCountedDay({ date: 'x', totals: { calories: 1000, protein_g: 0 }, goal })).toBe(true);
  });

  it('summarizes the last 7 days', () => {
    const list = [...days('2026-12-01', 5, 2100, 150), { date: '2026-12-06', totals: { calories: 400, protein_g: 20 }, goal }];
    const w = summarizeWeek(list, [], [{ date: '2026-12-03', sets: 16 }, { date: '2026-11-20', sets: 10 }], '2026-12-07');
    expect(w).toMatchObject({ from: '2026-12-01', loggedDays: 6, countedDays: 5, avgCalories: 2100, avgProtein: 150, daysOnCalorieTarget: 5, daysOnProteinTarget: 5, workouts: 1, workingSets: 16, weightRatePerWeek: null });
  });

  it('asks for more data before suggesting anything', () => {
    const r = calorieCheckIn({ days: days('2026-11-20', 8, 2000), weights: [], asOf: '2026-12-08', goal: 'fat_loss', pace: 0.5, sex: 'male', currentTarget: 2000 });
    expect(r).toMatchObject({ status: 'not_enough', countedDays: 8, weighIns: 0 });
  });

  it('estimates maintenance from intake and weight change, then the target for the goal', () => {
    // 21 days at 2,300 kcal while gaining 0.35 kg/week (0.05 kg/day): maintenance = 2300 − 0.05 × 7700 = 1,915.
    const asOf = '2026-12-08';
    const from = addDays(asOf, -20);
    const weights = dateRange(from, asOf).filter((_, i) => i % 3 === 0).map((date, i) => ({ date, value: 80 + i * 0.15 }));
    const r = calorieCheckIn({ days: days(from, 21, 2300), weights, asOf, goal: 'fat_loss', pace: 0.5, sex: 'male', currentTarget: 2300 });
    if (r.status !== 'ok') throw new Error('expected a result');
    expect(r.avgIntake).toBe(2300);
    expect(r.ratePerWeek).toBeCloseTo(0.35, 5);
    expect(r.maintenance).toBe(1915);
    expect(r.suggested).toBe(1500); // 1915 − 550 = 1365 → raised to the 1,500 minimum
    expect(r.floorApplied).toBe(true);
    expect(r.onTrack).toBe(false);
  });

  it('says "on track" when the target already fits', () => {
    const asOf = '2026-12-08';
    const from = addDays(asOf, -20);
    const weights = dateRange(from, asOf).filter((_, i) => i % 4 === 0).map((date) => ({ date, value: 80 }));
    const r = calorieCheckIn({ days: days(from, 21, 2400), weights, asOf, goal: 'maintenance', pace: null, sex: 'female', currentTarget: 2450 });
    expect(r).toMatchObject({ status: 'ok', maintenance: 2400, suggested: 2400, onTrack: true });
  });

  it('keeps protein and moves the difference into carbs', () => {
    expect(macrosForNewTarget({ protein_g: 150, carbs_g: 200, fat_g: 67 }, -200)).toEqual({ protein_g: 150, carbs_g: 150, fat_g: 67 });
    expect(macrosForNewTarget({ protein_g: 150, carbs_g: 80, fat_g: 67 }, -200)).toEqual({ protein_g: 150, carbs_g: 50, fat_g: 58 });
    expect(targetRateFor('muscle_gain', null)).toBe(0.25);
  });
});

describe('sets per muscle', () => {
  it('counts working sets: primary 1, secondary 0.5, warm-ups ignored', () => {
    const lookup = (id: string) => ({ bench: { primary_muscle: 'chest', secondary_muscles: ['triceps', 'shoulders'] }, curl: { primary_muscle: 'biceps', secondary_muscles: [] } })[id];
    const sets = [
      { exerciseId: 'bench', setType: 'warmup' },
      { exerciseId: 'bench', setType: 'working' },
      { exerciseId: 'bench', setType: 'working' },
      { exerciseId: 'curl', setType: 'drop' },
      { exerciseId: 'gone', setType: 'working' },
    ];
    expect(setsPerMuscle(sets, lookup)).toEqual({ chest: 2, triceps: 1, shoulders: 1, biceps: 1 });
  });
});

describe('day summary for Claude', () => {
  const entry = (name: string, meal: FoodEntry['meal'], calories: number, protein_g: number, extra: Partial<FoodEntry> = {}) =>
    ({ name, meal, calories, protein_g, carbs_g: 10, fat_g: 5, quantity: 1, unit: 'serving', sort_order: 0, is_estimated: false, ...extra }) as FoodEntry;

  it('lists targets, what was eaten, what is left, training and water, from logged data only', () => {
    const text = buildDaySummary({
      date: '2026-12-09',
      today: '2026-12-09',
      profile: { goal: 'fat_loss', goal_pace_kg_per_week: 0.5, water_target_ml: 2500 },
      entries: [entry('Chicken breast', 'lunch', 248, 46.5, { quantity: 150, unit: 'g' }), entry('Kabsa (1 plate)', 'dinner', 650, 35, { is_estimated: true })],
      goal: { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 67 } as NutritionGoal,
      workouts: [{ name: 'Leg day', durationSeconds: 2700, volumeKg: 1000, exercises: ['Barbell Squat'] }],
      waterMl: 1500,
      weights: [{ date: '2026-12-08', value: 80.1 }],
    });
    expect(text).toMatch(/Wednesday,? 9 December 2026 \(today, so far\)/);
    expect(text).toContain('Targets: 2,000 kcal · protein 150 g');
    expect(text).toContain('Eaten: 898 kcal · protein 81.5 g');
    expect(text).toContain('Left: 1,102 kcal · protein 68.5 g');
    expect(text).toContain('- lunch: Chicken breast, 150 g: 248 kcal (P 46.5');
    expect(text).toContain('- dinner: Kabsa (1 plate): 650 kcal (P 35, C 10, F 5) [estimate]');
    expect(text).toContain('Training: Leg day (45 min, 1,000 kg volume): Barbell Squat');
    expect(text).toContain('Water: 1,500 of 2,500 ml');
    expect(text).toContain('Weight: 80.1 kg on 2026-12-08');
    expect(text).toContain('My goal: fat loss, 0.5 kg per week');
  });
});
