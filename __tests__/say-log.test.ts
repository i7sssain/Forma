import { buildCandidates, parseFoodPart, parseSentence, parseWorkoutPart, portionFor, rankCandidates, readContext, matchWorkoutExercise, type SayItem } from '@/features/sayLog';
import { mealSuggestions } from '@/features/usual';
import { BUILTIN_EXERCISES } from '@/features/workouts';
import type { FoodEntry, FoodItem, SavedMeal } from '@/types/models';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => jest.fn()), fetch: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: null }));

const base = { user_id: 'u', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null };
const nutr = (calories: number, protein_g = 0, carbs_g = 0, fat_g = 0) => ({ calories, protein_g, carbs_g, fat_g, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null });

const egg: FoodItem = {
  ...base, id: 'egg', name: 'Egg, whole, hard-boiled', name_ar: null, brand: null, brand_id: null, barcode: null, source: 'usda', source_ref: '1',
  is_verified: true, is_estimated: false, category: null, base_amount: 100, base_unit: 'g', servings: [{ label: '1 large', amount: 50 }], notes: null,
  ...nutr(155, 12.6, 1.1, 10.6),
};
const rice: FoodItem = { ...egg, id: 'rice', name: 'Rice, white, cooked', source_ref: '2', servings: [], ...nutr(130, 2.7, 28, 0.3) };
const toast: FoodItem = { ...egg, id: 'toast', name: 'توست أسمر', source: 'user', source_ref: null, is_verified: false, base_amount: 1, base_unit: 'serving', servings: [], ...nutr(80, 3, 14, 1) };

let n = 0;
const entry = (over: Partial<FoodEntry>): FoodEntry => ({
  ...base, id: `e${++n}`, date: '2026-12-08', meal: 'breakfast', food_item_id: null, recipe_id: null, name: 'x', brand: null, quantity: 1, unit: 'serving',
  base_quantity: 1, source: 'quick_add', is_verified: false, is_estimated: true, sort_order: 0, logged_at: `2026-12-0${(n % 8) + 1}T08:00:00Z`, ...nutr(100), ...over,
});

const entries: FoodEntry[] = [
  entry({ food_item_id: 'egg', name: egg.name, quantity: 2, unit: 'srv:1 large', base_quantity: 100, source: 'usda', is_verified: true, is_estimated: false, ...nutr(155, 12.6, 1.1, 10.6) }),
  entry({ food_item_id: 'egg', name: egg.name, quantity: 2, unit: 'srv:1 large', base_quantity: 100, source: 'usda', ...nutr(155, 12.6, 1.1, 10.6) }),
  entry({ food_item_id: 'rice', name: rice.name, quantity: 200, unit: 'g', base_quantity: 200, source: 'usda', ...nutr(260, 5.4, 56, 0.6) }),
  entry({ name: 'قهوة بالحليب', ...nutr(60, 3, 5, 3) }),
  entry({ name: 'Chicken kabsa (1 plate, about 400 g)', ...nutr(650, 35, 80, 20) }),
  entry({ name: 'ورق عنب', quantity: 1, ...nutr(200, 4, 30, 8) }),
];
const meals: SavedMeal[] = [{ ...base, id: 'm1', name: 'فطوري المعتاد', default_meal: 'breakfast', items: [{ ...entries[0], food_item_id: 'egg' } as never] }];
const candidates = buildCandidates(entries, [egg, rice, toast], meals);

const foods = (items: SayItem[]) => items.filter((i) => i.kind === 'food') as Extract<SayItem, { kind: 'food' }>[];
const labelOf = (i: Extract<SayItem, { kind: 'food' }>) => i.matches[0]?.candidate.key ?? null;

describe('reading amounts', () => {
  it('reads numbers, number words, Arabic digits, duals and grams', () => {
    expect(parseFoodPart('2 بيض')).toMatchObject({ query: 'بيض', count: 2 });
    expect(parseFoodPart('٣ تمرات')).toMatchObject({ count: 3 });
    expect(parseFoodPart('نص صحن رز')).toMatchObject({ query: 'رز', count: 0.5, portion: 'صحن' });
    expect(parseFoodPart('كوبين حليب')).toMatchObject({ query: 'حليب', count: 2, portion: 'كوب' });
    expect(parseFoodPart('200g rice')).toMatchObject({ query: 'rice', amount: { value: 200, unit: 'g' } });
    expect(parseFoodPart('رز 150 غرام')).toMatchObject({ query: 'رز', amount: { value: 150, unit: 'g' } });
    expect(parseFoodPart('بيضتين', true)).toMatchObject({ query: 'بيض', count: 2 });
    expect(parseFoodPart('a cup of coffee')).toMatchObject({ query: 'coffee', count: 1, portion: 'cup' });
  });

  it('reads the meal and the day', () => {
    expect(readContext('تغديت كبسة').context).toEqual({ meal: 'lunch', dayOffset: 0 });
    expect(readContext('امس العشا شاورما').context).toEqual({ meal: 'dinner', dayOffset: -1 });
    expect(readContext('2 eggs').context).toEqual({ meal: null, dayOffset: 0 });
  });
});

describe('matching what the user logged before', () => {
  it('finds foods in Arabic even when they were saved in English', () => {
    expect(rankCandidates('بيض', candidates)[0].candidate.key).toBe('f:egg');
    expect(rankCandidates('رز', candidates)[0].candidate.key).toBe('f:rice');
    expect(rankCandidates('كبسه دجاج', candidates)[0].candidate.label).toContain('kabsa');
  });

  it('splits a sentence joined with "و" and keeps known phrases together', () => {
    const r = parseSentence('فطور: بيضتين وتوست وقهوة بالحليب', candidates);
    expect(r.context.meal).toBe('breakfast');
    expect(foods(r.items).map(labelOf)).toEqual(['f:egg', 'f:toast', expect.stringMatching(/^n:/)]);
    expect(foods(r.items)[0].query.count).toBe(2);
    const grape = parseSentence('اكلت ورق عنب', candidates);
    expect(foods(grape.items)).toHaveLength(1);
    expect(foods(grape.items)[0].matches[0].candidate.label).toBe('ورق عنب');
  });

  it('reports unknown foods instead of guessing', () => {
    const r = parseSentence('بيض و بيتزا خضار', candidates);
    expect(foods(r.items).map((i) => i.matches.length > 0)).toEqual([true, false]);
  });

  it('uses the usual portion, counts portions and takes grams as given', () => {
    const eggC = candidates.find((c) => c.key === 'f:egg')!;
    expect(portionFor(eggC, { count: null, amount: null })[0]).toMatchObject({ quantity: 2, unit: 'srv:1 large', calories: 155 });
    expect(portionFor(eggC, { count: 3, amount: null })[0]).toMatchObject({ quantity: 3, calories: 232.5 });
    const riceC = candidates.find((c) => c.key === 'f:rice')!;
    expect(portionFor(riceC, { count: null, amount: { value: 150, unit: 'g' } })[0]).toMatchObject({ quantity: 150, unit: 'g', calories: 195 });
    expect(portionFor(riceC, { count: 0.5, amount: null })[0]).toMatchObject({ quantity: 100, calories: 130 });
    const kabsa = candidates.find((c) => c.label.includes('kabsa'))!;
    expect(portionFor(kabsa, { count: 2, amount: null })[0]).toMatchObject({ calories: 1300, is_estimated: true, source: 'quick_add' });
    const meal = candidates.find((c) => c.kind === 'meal')!;
    expect(portionFor(meal, { count: null, amount: null })).toHaveLength(1);
  });
});

describe('workouts', () => {
  it('reads sets × reps and the weight', () => {
    const w = parseWorkoutPart('بنش 3×10 على 60');
    expect(w.libraryName).toBe('Barbell Bench Press - Medium Grip');
    expect(w.sets).toHaveLength(3);
    expect(w.sets[0]).toMatchObject({ reps: 10, weight_kg: 60 });
    expect(parseWorkoutPart('squat 4 sets of 8 at 100kg').sets).toEqual(Array(4).fill({ type: 'working', reps: 8, weight_kg: 100, duration_seconds: null, distance_m: null }));
    expect(parseWorkoutPart('سكوات 10-8-6 على 80').sets.map((s) => s.reps)).toEqual([10, 8, 6]);
    expect(parseWorkoutPart('deadlift 5x5 225 lb').sets[0].weight_kg).toBe(102.1);
    expect(parseWorkoutPart('عقلة 3×8')).toMatchObject({ weightMissing: true });
    expect(parseWorkoutPart('بلانك 3 جولات 60 ثانية').sets).toEqual(Array(3).fill({ type: 'working', reps: null, weight_kg: null, duration_seconds: 60, distance_m: null }));
    expect(parseWorkoutPart('جري 5 كم 30 دقيقة').sets).toEqual([{ type: 'working', reps: null, weight_kg: null, duration_seconds: 1800, distance_m: 5000 }]);
  });

  it('tells training from food and splits several exercises', () => {
    const r = parseSentence('بنش 3×10 على 60 وسكوات 4×8 على 80, وبيضتين', candidates);
    expect(r.items.map((i) => i.kind)).toEqual(['workout', 'workout', 'food']);
  });

  it('matches exercises to the library, preferring ones the user has done', () => {
    const bench = BUILTIN_EXERCISES.find((e) => e.name === 'Dumbbell Bench Press')!;
    expect(matchWorkoutExercise(parseWorkoutPart('بنش 3×10'), [bench], BUILTIN_EXERCISES)?.name).toBe('Barbell Bench Press - Medium Grip');
    expect(matchWorkoutExercise(parseWorkoutPart('bench press 3x10'), [bench], BUILTIN_EXERCISES)?.name).toBe('Dumbbell Bench Press');
    expect(matchWorkoutExercise(parseWorkoutPart('lat pulldown 3x12'), [], BUILTIN_EXERCISES)?.name).toContain('Pulldown');
  });
});

describe('one-tap suggestions', () => {
  const day = (date: string, names: string[], meal: FoodEntry['meal'] = 'breakfast') =>
    names.map((name, i) => entry({ date, meal, name, sort_order: i, logged_at: `${date}T07:00:0${i}Z`, ...nutr(100) }));

  it('suggests the foods eaten on most recent days, and yesterday when it differs', () => {
    const all = [
      ...day('2026-12-01', ['Eggs', 'Toast', 'Coffee']),
      ...day('2026-12-03', ['Eggs', 'Coffee']),
      ...day('2026-12-05', ['Eggs', 'Toast', 'Coffee']),
      ...day('2026-12-08', ['Oats', 'Coffee']),
      ...day('2026-12-08', ['Kabsa'], 'lunch'),
    ];
    const s = mealSuggestions(all, 'breakfast', '2026-12-09');
    expect(s.map((x) => x.kind)).toEqual(['usual', 'last']);
    expect(s[0].items.map((i) => i.name)).toEqual(['Eggs', 'Toast', 'Coffee']);
    expect(s[0].calories).toBe(300);
    expect(s[1]).toMatchObject({ fromDate: '2026-12-08' });
    expect(s[1].items.map((i) => i.name)).toEqual(['Oats', 'Coffee']);
  });

  it('offers only "same as last time" with little history, and nothing without any', () => {
    const all = day('2026-12-07', ['Kabsa'], 'lunch');
    expect(mealSuggestions(all, 'lunch', '2026-12-09').map((x) => x.kind)).toEqual(['last']);
    expect(mealSuggestions(all, 'dinner', '2026-12-09')).toEqual([]);
    expect(mealSuggestions(all, 'lunch', '2026-12-07')).toEqual([]); // nothing before that day
  });
});

describe('separators', () => {
  it('keeps commas, "and" and meal words as item boundaries', () => {
    const r = parseSentence('yesterday dinner: chicken kabsa, 2 eggs and rice', candidates);
    expect(r.context).toEqual({ meal: 'dinner', dayOffset: -1 });
    expect(r.items.map((i) => i.query.raw)).toEqual(['chicken kabsa', '2 eggs', 'rice']);
    expect(parseSentence('غدا رز و بيض', candidates).items.map((i) => i.query.raw)).toEqual(['رز', 'بيض']);
  });
});

it('does not let an untranslated Arabic word hide inside a known food', () => {
  const noEggs = buildCandidates(entries.filter((e) => e.food_item_id !== 'egg'), [rice], []);
  const r = parseSentence('تغديت كبسة دجاج وبيضتين', noEggs);
  expect(r.items.map((i) => i.query.raw)).toEqual(['كبسه دجاج', 'بيضتين']);
  expect(foods(r.items)[1].query).toMatchObject({ query: 'بيض', count: 2 }); // a new food: entered once as 2 × بيض
});
