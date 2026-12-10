import { addDays } from '@/lib/dates';
import { isArabic, normalizeArabic, translateArabicQuery } from '@/lib/arabicFoods';
import { defaultUnit, findUnit, scaleNutrients, toBaseQuantity } from '@/lib/nutrition';
import { KG_PER_LB } from '@/lib/units';
import type { Exercise, FoodEntry, FoodItem, ISODate, MealType, Nutrients, SavedMeal } from '@/types/models';

import { matchExercise, type ImportedExercise, type ImportedSet } from './claudeImport';

/**
 * "Log by sentence": the user types or dictates something like "بيضتين وتوست وقهوة" or
 * "bench 3x10 at 60" and Forma turns it into diary entries / a workout, entirely on the
 * phone. Foods are matched against what the user has logged or saved before, so the
 * nutrition values are the user's own records (never invented). Anything Forma doesn't
 * know yet is shown as "not found" and the user enters its calories once.
 *
 * Everything in this file is pure (no store access) so it can be unit-tested.
 */

// ---------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Lower-case, Arabic spelling variants unified, Arabic/Persian digits → 0-9, punctuation → spaces. */
export function normText(s: string): string {
  let out = s.toLowerCase();
  out = out.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)));
  out = out.replace(/٫/g, '.').replace(/[½]/g, ' 0.5 ').replace(/[¼]/g, ' 0.25 ');
  out = normalizeArabic(out);
  return out
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(\d)([^\d\s.,/×x*])/g, '$1 $2') // "200g" → "200 g", "60كيلو" → "60 كيلو"
    .replace(/([^\d\s.,/×x*])(\d)/g, '$1 $2')
    .replace(/[^\p{L}\p{N}.\s/×*|]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Token form used for matching: Arabic article/prefix and English plural "s" removed. */
export function matchToken(t: string): string {
  let w = t;
  if (isArabic(w)) {
    for (const p of ['وال', 'بال', 'فال', 'كال', 'لل']) if (w.startsWith(p) && w.length > p.length + 2) return w.slice(p.length);
    if (w.startsWith('ال') && w.length > 4) w = w.slice(2);
    return w;
  }
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

const tokensOf = (s: string) => normText(s).split(' ').filter((w) => w && !/^[\d.]+$/.test(w) && !FILLERS.has(w)).map(matchToken);

function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  const short = a.length < b.length ? a : b;
  const long = a.length < b.length ? b : a;
  return short.length >= 3 && long.startsWith(short) && long.length - short.length <= 2;
}

// ---------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------
const NUMBER_WORDS: Record<string, number> = {
  واحد: 1, وحده: 1, وحدة: 1, حبه: 1, اثنين: 2, اثنتين: 2, ثنتين: 2, اتنين: 2, ثلاث: 3, ثلاثه: 3, تلات: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5,
  ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثمانيه: 8, ثمانية: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10, نص: 0.5, نصف: 0.5, ربع: 0.25,
  one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, quarter: 0.25,
};
const GRAM_WORDS = new Set(['g', 'gm', 'gr', 'gram', 'grams', 'غ', 'غم', 'غرام', 'غرامات', 'جرام', 'جرامات', 'جم', 'كرام']);
const KILO_FOOD_WORDS = new Set(['kg', 'كيلو', 'كغ', 'كجم']);
const ML_WORDS = new Set(['ml', 'مل', 'ملل', 'ملي', 'مليلتر', 'ملليلتر']);
const LITRE_WORDS = new Set(['l', 'لتر', 'litre', 'liter']);
/** Portion words: they count portions ("2 cups") but carry no gram weight of their own. */
const PORTION_WORDS = new Set([
  'حبه', 'حبات', 'قطعه', 'قطع', 'كوب', 'اكواب', 'كاس', 'كاسات', 'كاسه', 'فنجان', 'فناجين', 'صحن', 'صحون', 'طبق', 'زبديه', 'ملعقه', 'ملاعق',
  'شريحه', 'شرائح', 'حصه', 'حصص', 'علبه', 'علب', 'قاروره', 'رغيف', 'ارغفه', 'سندويش', 'سندويشه', 'لقمه', 'كف', 'حفنه', 'مغرفه',
  'piece', 'pieces', 'pc', 'pcs', 'cup', 'cups', 'glass', 'glasses', 'mug', 'plate', 'plates', 'bowl', 'bowls', 'spoon', 'spoons', 'tbsp', 'tsp',
  'slice', 'slices', 'serving', 'servings', 'portion', 'can', 'cans', 'bottle', 'bottles', 'scoop', 'scoops', 'handful',
]);
/** Dual forms of portion words ("كوبين" = two cups). */
const DUAL_PORTIONS: Record<string, string> = {
  حبتين: 'حبه', قطعتين: 'قطعه', كوبين: 'كوب', كاسين: 'كاس', فنجانين: 'فنجان', صحنين: 'صحن', طبقين: 'طبق', ملعقتين: 'ملعقه',
  شريحتين: 'شريحه', حصتين: 'حصه', علبتين: 'علبه', رغيفين: 'رغيف', سندويشتين: 'سندويشه', لقمتين: 'لقمه', مغرفتين: 'مغرفه',
};
const SIZE_WORDS = new Set(['صغير', 'صغيره', 'وسط', 'متوسط', 'متوسطه', 'كبير', 'كبيره', 'small', 'medium', 'large', 'big', 'regular']);
const FILLERS = new Set([
  'اكلت', 'كلت', 'شربت', 'تغديت', 'تعشيت', 'فطرت', 'تفطرت', 'تريقت', 'تسحرت', 'اخذت', 'عندي', 'كان', 'وجبه', 'اليوم', 'الصبح', 'الصباح',
  'الظهر', 'العصر', 'الليل', 'المسا', 'المساء', 'في', 'على', 'من', 'تقريبا', 'حوالي', 'بس', 'فقط', 'لي', 'كمان', 'برضو', 'زياده',
  'i', 'had', 'have', 'ate', 'eaten', 'drank', 'drink', 'for', 'of', 'some', 'about', 'around', 'just', 'today', 'this', 'morning', 'my', 'the',
  'then', 'also', 'plus', 'مع', 'with',
]);
/** Words starting with "و" that are not "and …". */
const WAW_WORDS = new Set(['ورق', 'وافل', 'ويفر', 'ورد', 'وجبه', 'وايت', 'ويه']);
const MEAL_WORDS: Record<string, MealType> = {
  فطور: 'breakfast', الفطور: 'breakfast', افطار: 'breakfast', الافطار: 'breakfast', فطوري: 'breakfast', ريوق: 'breakfast', الريوق: 'breakfast', فطرت: 'breakfast', تفطرت: 'breakfast', تريقت: 'breakfast', breakfast: 'breakfast',
  غدا: 'lunch', غداء: 'lunch', الغدا: 'lunch', الغداء: 'lunch', غدائي: 'lunch', تغديت: 'lunch', lunch: 'lunch',
  عشا: 'dinner', عشاء: 'dinner', العشا: 'dinner', العشاء: 'dinner', عشائي: 'dinner', تعشيت: 'dinner', dinner: 'dinner', supper: 'dinner',
  سناك: 'snacks', تصبيره: 'snacks', snack: 'snacks', snacks: 'snacks',
};
const YESTERDAY_WORDS = new Set(['امس', 'البارحه', 'yesterday']);

/** Arabic (and Gulf gym slang) exercise names → a name in the exercise library. */
const EXERCISE_ALIASES: [string, string][] = ([
  ['بنش برس مائل', 'Barbell Incline Bench Press - Medium Grip'], ['بنش مائل', 'Barbell Incline Bench Press - Medium Grip'], ['انكلاين', 'Barbell Incline Bench Press - Medium Grip'],
  ['بنش دمبل', 'Dumbbell Bench Press'], ['بنش دامبل', 'Dumbbell Bench Press'], ['بنش برس', 'Barbell Bench Press - Medium Grip'], ['بنش', 'Barbell Bench Press - Medium Grip'], ['بنج', 'Barbell Bench Press - Medium Grip'],
  ['سكوات', 'Barbell Squat'], ['سكوت', 'Barbell Squat'], ['قرفصاء', 'Barbell Squat'], ['هاك سكوات', 'Hack Squat'],
  ['رومانيان', 'Romanian Deadlift'], ['ديدلفت', 'Barbell Deadlift'], ['ديد لفت', 'Barbell Deadlift'], ['رفعه ميته', 'Barbell Deadlift'],
  ['هامر', 'Hammer Curls'], ['بايسبس دمبل', 'Dumbbell Bicep Curl'], ['بايسبس', 'Barbell Curl'], ['باي', 'Barbell Curl'],
  ['ترايسبس حبل', 'Triceps Pushdown - Rope Attachment'], ['ترايسبس', 'Triceps Pushdown'], ['تراي', 'Triceps Pushdown'],
  ['شولدر برس', 'Dumbbell Shoulder Press'], ['ضغط كتف', 'Dumbbell Shoulder Press'], ['كتف امامي', 'Dumbbell Shoulder Press'], ['ارنولد', 'Arnold Dumbbell Press'],
  ['رفرفه جانبي', 'Side Lateral Raise'], ['جانبي', 'Side Lateral Raise'], ['رفرفه', 'Side Lateral Raise'],
  ['سحب امامي', 'Wide-Grip Lat Pulldown'], ['سحب علوي', 'Wide-Grip Lat Pulldown'], ['لات', 'Wide-Grip Lat Pulldown'],
  ['سحب ارضي', 'Seated Cable Rows'], ['تجديف', 'Bent Over Barbell Row'], ['عقله', 'Pullups'], ['ضغط', 'Pushups'], ['بوش اب', 'Pushups'],
  ['ليق برس', 'Leg Press'], ['دفع رجل', 'Leg Press'], ['رجل امامي', 'Leg Extensions'], ['اكستنشن', 'Leg Extensions'],
  ['رجل خلفي', 'Lying Leg Curls'], ['ليق كيرل', 'Lying Leg Curls'], ['تفتيح', 'Dumbbell Flyes'], ['فلاي', 'Dumbbell Flyes'], ['بك دك', 'Butterfly'], ['كروس', 'Cable Crossover'],
  ['كرنش', 'Crunches'], ['بطن', 'Crunches'], ['بلانك', 'Plank'], ['سمانه', 'Standing Calf Raises'], ['هيب ثرست', 'Barbell Hip Thrust'],
  ['طعنات', 'Dumbbell Lunges'], ['لنجز', 'Dumbbell Lunges'], ['متوازي', 'Dips - Triceps Version'], ['ديبس', 'Dips - Triceps Version'], ['شرق', 'Barbell Shrug'],
  ['فيس بول', 'Face Pull'], ['جري', 'Running, Treadmill'], ['ركض', 'Running, Treadmill'], ['مشي', 'Walking, Treadmill'], ['سيكل', 'Bicycling, Stationary'],
  ['دراجه', 'Bicycling, Stationary'], ['نط حبل', 'Rope Jumping'], ['حبل', 'Rope Jumping'], ['اوربت', 'Elliptical Trainer'], ['تجديف جهاز', 'Rowing, Stationary'],
] as [string, string][]).map(([ar, en]) => [normText(ar), en] as [string, string]).sort((a, b) => b[0].length - a[0].length);

const WEIGHT_KG_WORDS = new Set(['kg', 'kgs', 'kilo', 'kilos', 'كيلو', 'كغ', 'كجم', 'كيلوات']);
const WEIGHT_LB_WORDS = new Set(['lb', 'lbs', 'pound', 'pounds', 'باوند', 'رطل']);
const SET_WORDS = /\b(sets?|reps?)\b|جولات|جوله|مجموعات|مجموعه|سيت|سيتات|عدات|عده|تكرار|تكرارات/;
const MIN_WORDS = new Set(['min', 'mins', 'minute', 'minutes', 'دقيقه', 'دقايق', 'دقائق', 'د']);
const SEC_WORDS = new Set(['s', 'sec', 'secs', 'second', 'seconds', 'ثانيه', 'ثواني', 'ث']);
const KM_WORDS = new Set(['km', 'كم', 'كيلومتر']);
const M_WORDS = new Set(['m', 'متر']);

// ---------------------------------------------------------------------------------------
// Sentence → parts
// ---------------------------------------------------------------------------------------
export interface SayContext {
  meal: MealType | null;
  dayOffset: 0 | -1;
}

/** Strips words that only say which meal/day it was, and reports them. */
export function readContext(text: string): { rest: string; context: SayContext } {
  let meal: MealType | null = null;
  let dayOffset: 0 | -1 = 0;
  const words = normText(text.replace(/[,،؛;+&\n:]/g, ' | ')).split(' ');
  const kept: string[] = [];
  for (const w of words) {
    const bare = w.replace(/^و(?=\S{3})/, '');
    if (MEAL_WORDS[w] || MEAL_WORDS[bare]) {
      meal = meal ?? MEAL_WORDS[w] ?? MEAL_WORDS[bare];
      kept.push('|');
      continue;
    }
    if (YESTERDAY_WORDS.has(w) || YESTERDAY_WORDS.has(bare)) {
      dayOffset = -1;
      continue;
    }
    kept.push(w);
  }
  return { rest: kept.join(' '), context: { meal, dayOffset } };
}

/** Splits on commas, "and", "with"… Words glued to "و" ("وتوست") are split later, only if that helps. */
export function splitParts(text: string): string[] {
  return text
    .replace(/[,،؛;+&\n]|\s(?:and|w\/|then|ثم|بعدين)(?=\s)|\sو(?=\s)/gi, '|')
    .split('|')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && /[\p{L}]/u.test(s));
}

// ---------------------------------------------------------------------------------------
// Food parts
// ---------------------------------------------------------------------------------------
export interface FoodQuery {
  raw: string;
  /** words left after removing amounts and filler, for matching */
  query: string;
  /** a number of portions ("2", "حبتين", "نص") */
  count: number | null;
  /** an absolute amount in grams or millilitres */
  amount: { value: number; unit: 'g' | 'ml' } | null;
  /** the portion word that was used ("cup", "صحن"), if any */
  portion: string | null;
}

function parseNumber(w: string): number | null {
  if (/^\d+(\.\d+)?$/.test(w)) return Number(w);
  const frac = w.match(/^(\d+)\/(\d+)$/);
  if (frac && Number(frac[2])) return Number(frac[1]) / Number(frac[2]);
  return NUMBER_WORDS[w] ?? null;
}

/** Reads the amount in one food part. `dual` also reads "بيضتين" as 2 × بيض. */
export function parseFoodPart(raw: string, dual = false): FoodQuery {
  const words = normText(raw).split(' ').filter(Boolean);
  let count: number | null = null;
  let amount: FoodQuery['amount'] = null;
  let portion: string | null = null;
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'حبه') {
      count = count ?? 1;
      portion = 'حبه';
      continue;
    }
    const n = parseNumber(w);
    if (n != null && !((w === 'a' || w === 'an') && count != null)) {
      const next = words[i + 1];
      if (next && (GRAM_WORDS.has(next) || KILO_FOOD_WORDS.has(next))) {
        amount = { value: n * (KILO_FOOD_WORDS.has(next) ? 1000 : 1), unit: 'g' };
        i++;
      } else if (next && (ML_WORDS.has(next) || LITRE_WORDS.has(next))) {
        amount = { value: n * (LITRE_WORDS.has(next) ? 1000 : 1), unit: 'ml' };
        i++;
      } else {
        count = (count ?? 1) * n;
      }
      continue;
    }
    if (w === '×' || w === 'x' || w === '*') continue;
    if (DUAL_PORTIONS[w]) {
      count = (count ?? 1) * 2;
      portion = DUAL_PORTIONS[w];
      continue;
    }
    if (PORTION_WORDS.has(w)) {
      portion = portion ?? w;
      continue;
    }
    if (SIZE_WORDS.has(w) || FILLERS.has(w)) continue;
    if (dual && count == null && isArabic(w) && w.length >= 5 && /(تين|ين)$/.test(w)) {
      count = 2;
      rest.push(w.endsWith('تين') ? w.slice(0, -3) : w.slice(0, -2));
      continue;
    }
    rest.push(w);
  }
  return { raw: raw.trim(), query: rest.join(' '), count, amount, portion };
}

// ---------------------------------------------------------------------------------------
// Candidates: what the user has logged or saved before
// ---------------------------------------------------------------------------------------
export interface FoodCandidate {
  key: string;
  kind: 'food' | 'entry' | 'meal';
  label: string;
  tokens: string[];
  uses: number;
  /** most recent entry: the user's usual portion */
  last: FoodEntry | null;
  food: FoodItem | null;
  meal: SavedMeal | null;
}

const entryKey = (e: FoodEntry) => (e.food_item_id ? `f:${e.food_item_id}` : e.recipe_id ? `r:${e.recipe_id}` : `n:${normText(e.name)}`);

/** Every food, recipe, quick-add and saved meal the user has, with how often each was logged. */
export function buildCandidates(entries: FoodEntry[], foods: FoodItem[], meals: SavedMeal[]): FoodCandidate[] {
  const foodsById = new Map(foods.filter((f) => !f.deleted_at).map((f) => [f.id, f]));
  const byKey = new Map<string, FoodCandidate>();
  const sorted = entries.filter((e) => !e.deleted_at).sort((a, b) => (a.logged_at < b.logged_at ? 1 : -1));
  for (const e of sorted) {
    const key = entryKey(e);
    const existing = byKey.get(key);
    if (existing) {
      existing.uses++;
      continue;
    }
    const food = e.food_item_id ? foodsById.get(e.food_item_id) ?? null : null;
    if (e.food_item_id && !food) continue; // the food was deleted
    const names = [e.name, food?.name, food?.name_ar].filter(Boolean) as string[];
    byKey.set(key, {
      key, kind: food ? 'food' : 'entry', label: food?.name_ar && isArabic(e.name) ? food.name_ar : e.name,
      tokens: [...new Set(names.flatMap(tokensOf))], uses: 1, last: e, food, meal: null,
    });
  }
  for (const f of foodsById.values()) {
    const key = `f:${f.id}`;
    if (byKey.has(key)) continue;
    byKey.set(key, {
      key, kind: 'food', label: f.name_ar || f.name, tokens: [...new Set([f.name, f.name_ar ?? ''].flatMap(tokensOf))], uses: 0, last: null, food: f, meal: null,
    });
  }
  for (const m of meals) {
    if (m.deleted_at || !m.items.length) continue;
    byKey.set(`m:${m.id}`, { key: `m:${m.id}`, kind: 'meal', label: m.name, tokens: tokensOf(m.name), uses: 0, last: null, food: null, meal: m });
  }
  return [...byKey.values()];
}

export interface CandidateMatch {
  candidate: FoodCandidate;
  score: number;
  /** every word the user said was found */
  complete: boolean;
}

function scoreTokens(query: string[], cand: string[]): { coverage: number; precision: number } {
  if (!query.length || !cand.length) return { coverage: 0, precision: 0 };
  const hit = query.filter((q) => cand.some((c) => tokenEq(q, c))).length;
  const used = cand.filter((c) => query.some((q) => tokenEq(q, c))).length;
  return { coverage: hit / query.length, precision: used / cand.length };
}

/** Best candidates for the words of a food part (also tried in English for Arabic words). */
export function rankCandidates(query: string, candidates: FoodCandidate[], limit = 4): CandidateMatch[] {
  const original = tokensOf(query);
  if (!original.length) return [];
  const alternatives: { tokens: string[]; bonus: number }[] = [{ tokens: original, bonus: 0.05 }];
  if (isArabic(query)) {
    const english = translateArabicQuery(original.join(' '));
    // Words without a translation stay in, so they still have to match something.
    const untranslated = original.filter((w) => isArabic(w) && !translateArabicQuery(w) && !translateArabicQuery(`ال${w}`));
    if (english) alternatives.push({ tokens: [...tokensOf(english), ...untranslated], bonus: 0 });
  }
  const out: CandidateMatch[] = [];
  for (const candidate of candidates) {
    let best: CandidateMatch | null = null;
    for (const alt of alternatives) {
      const { coverage, precision } = scoreTokens(alt.tokens, candidate.tokens);
      if (coverage < 0.5 || (alt.tokens.length === 1 && coverage < 1)) continue;
      const score = coverage * 0.7 + precision * 0.2 + (Math.min(candidate.uses, 20) / 20) * 0.1 + alt.bonus;
      if (!best || score > best.score) best = { candidate, score, complete: coverage === 1 };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.score - a.score || b.candidate.uses - a.candidate.uses).slice(0, limit);
}

// ---------------------------------------------------------------------------------------
// Portions
// ---------------------------------------------------------------------------------------
export type EntryFields = Omit<FoodEntry, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at' | 'date' | 'meal' | 'sort_order' | 'logged_at'>;

const isPortionUnit = (unit: string) => unit === 'serving' || unit.startsWith('srv:');
const round2 = (n: number) => Math.round(n * 100) / 100;

function fromFood(food: FoodItem, quantity: number, unitKey: string): EntryFields {
  const unit = findUnit(food, unitKey);
  const base = toBaseQuantity(quantity, unit);
  return {
    food_item_id: food.id, recipe_id: null, name: food.name, brand: food.brand,
    quantity: round2(quantity), unit: unit.key, base_quantity: base, source: food.source, is_verified: food.is_verified, is_estimated: food.is_estimated,
    ...scaleNutrients(food, base),
  };
}

function scaleEntry(e: FoodEntry, factor: number, quantity: number): EntryFields {
  const n = (v: number | null) => (v == null ? null : round2(v * factor));
  return {
    food_item_id: e.food_item_id, recipe_id: e.recipe_id, name: e.name, brand: e.brand, quantity: round2(quantity), unit: e.unit,
    base_quantity: e.base_quantity == null ? null : round2(e.base_quantity * factor), source: e.source, is_verified: e.is_verified, is_estimated: e.is_estimated,
    calories: round2(e.calories * factor), protein_g: round2(e.protein_g * factor), carbs_g: round2(e.carbs_g * factor), fat_g: round2(e.fat_g * factor),
    fiber_g: n(e.fiber_g), sugar_g: n(e.sugar_g), sat_fat_g: n(e.sat_fat_g), sodium_mg: n(e.sodium_mg),
  };
}

/**
 * The entries a matched candidate produces for the amount the user said. With no amount the
 * user's usual portion (their last entry) is used; "2" means two of that portion; grams and
 * millilitres are used as given when the food is weighed that way.
 */
export function portionFor(c: FoodCandidate, q: Pick<FoodQuery, 'count' | 'amount'>): EntryFields[] {
  if (c.kind === 'meal' && c.meal) {
    const factor = q.count ?? 1;
    return c.meal.items.map((it) => scaleEntry(it as unknown as FoodEntry, factor, it.quantity * factor));
  }
  if (c.food) {
    const food = c.food;
    if (q.amount && food.base_unit === q.amount.unit) return [fromFood(food, q.amount.value, q.amount.unit)];
    const last = c.last && c.last.food_item_id === food.id ? c.last : null;
    if (last) {
      const unitKey = findUnit(food, last.unit).key;
      const quantity = q.count == null ? last.quantity : isPortionUnit(unitKey) ? q.count : last.quantity * q.count;
      return [fromFood(food, quantity, unitKey)];
    }
    const def = defaultUnit(food);
    const quantity = q.count == null ? def.quantity : def.unit.kind === 'serving' ? q.count : def.quantity * q.count;
    return [fromFood(food, quantity, def.unit.key)];
  }
  const last = c.last!;
  if (q.amount && last.unit === q.amount.unit && last.quantity > 0) return [scaleEntry(last, q.amount.value / last.quantity, q.amount.value)];
  if (q.count == null) return [scaleEntry(last, 1, last.quantity)];
  if (isPortionUnit(last.unit) && last.quantity > 0) return [scaleEntry(last, q.count / last.quantity, q.count)];
  return [scaleEntry(last, q.count, last.quantity * q.count)];
}

export const sumFields = (list: Pick<Nutrients, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>[]) =>
  list.reduce((s, f) => ({ calories: s.calories + f.calories, protein_g: s.protein_g + f.protein_g, carbs_g: s.carbs_g + f.carbs_g, fat_g: s.fat_g + f.fat_g }), { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });

// ---------------------------------------------------------------------------------------
// Workout parts
// ---------------------------------------------------------------------------------------
export interface WorkoutQuery {
  raw: string;
  /** the exercise as said, and the library name it was translated to (if any) */
  query: string;
  libraryName: string | null;
  sets: ImportedSet[];
  /** true when no weight was said (Forma then offers the last weight used) */
  weightMissing: boolean;
}

/** True when the part reads like training ("3x10", "4 sets", "plank 60 sec", a known exercise with kg). */
export function looksLikeWorkout(part: string): boolean {
  const t = normText(part);
  if (/\d+\s*[x×*]\s*\d+/.test(t) || SET_WORDS.test(t)) return true;
  const words = t.split(' ');
  const hasAlias = EXERCISE_ALIASES.some(([ar]) => ` ${t} `.includes(` ${ar} `));
  const hasUnit = words.some((w) => WEIGHT_KG_WORDS.has(w) || WEIGHT_LB_WORDS.has(w) || MIN_WORDS.has(w) || SEC_WORDS.has(w) || KM_WORDS.has(w));
  return hasAlias && hasUnit;
}

/** Reads "بنش 3×10 على 60", "squat 4 sets of 8 at 100kg", "بلانك 3 جولات 60 ثانية", "جري 5 كم 30 دقيقة". */
export function parseWorkoutPart(raw: string): WorkoutQuery {
  let t = ` ${normText(raw.replace(/(\d)\s*-\s*(?=\d)/g, '$1/'))} `;
  let setsCount: number | null = null;
  let reps: number[] = [];
  let weight: number | null = null;
  let durationSec: number | null = null;
  let distanceM: number | null = null;

  const sxr = t.match(/(\d+)\s*[x×*]\s*(\d+)/);
  if (sxr) {
    setsCount = Number(sxr[1]);
    reps = [Number(sxr[2])];
    t = t.replace(sxr[0], ' ');
  }
  const repList = t.match(/(\d+(?:\s*\/\s*\d+){1,9})/) ?? t.match(/\s(\d+(?:\s+\d+){2,9})\s/);
  if (!reps.length && repList) {
    reps = repList[1].split(/[\s/]+/).map(Number);
    t = t.replace(repList[0], ' ');
  }
  const unitNumber = (set: Set<string>) => {
    const words = t.trim().split(' ');
    for (let i = 1; i < words.length; i++) {
      if (set.has(words[i]) && /^\d+(\.\d+)?$/.test(words[i - 1])) {
        const value = Number(words[i - 1]);
        words.splice(i - 1, 2);
        t = ` ${words.join(' ')} `;
        return value;
      }
    }
    return null;
  };
  const kg = unitNumber(WEIGHT_KG_WORDS);
  const lb = kg == null ? unitNumber(WEIGHT_LB_WORDS) : null;
  if (kg != null) weight = kg;
  else if (lb != null) weight = Math.round(lb * KG_PER_LB * 10) / 10;
  const min = unitNumber(MIN_WORDS);
  const sec = unitNumber(SEC_WORDS);
  if (min != null || sec != null) durationSec = (min ?? 0) * 60 + (sec ?? 0);
  const km = unitNumber(KM_WORDS);
  const m = km == null ? unitNumber(M_WORDS) : null;
  if (km != null) distanceM = km * 1000;
  else if (m != null) distanceM = m;

  // "3 sets of 10", "3 جولات 10 عدات", "4 مجموعات"
  const setsWord = t.match(/(\d+)\s*(sets?|جولات|جوله|مجموعات|مجموعه|سيت|سيتات)/);
  if (setsWord) {
    setsCount = setsCount ?? Number(setsWord[1]);
    t = t.replace(setsWord[0], ' ');
  }
  const repsWord = t.match(/(\d+)\s*(reps?|عدات|عده|تكرار|تكرارات)/) ?? t.match(/(?:of|من)\s+(\d+)/);
  if (repsWord && !reps.length) {
    reps = [Number(repsWord[1])];
    t = t.replace(repsWord[0], ' ');
  }
  // "على 60" / "at 60" / "@60" / "بوزن 60": a bare weight
  const at = t.match(/(?:على|at|@|بوزن|وزن)\s*(\d+(?:\.\d+)?)/);
  if (weight == null && at) {
    weight = Number(at[1]);
    t = t.replace(at[0], ' ');
  }
  // A lone number left after an exercise is a weight when reps are known, otherwise reps.
  const lone = t.match(/\s(\d+(?:\.\d+)?)\s/);
  if (lone) {
    if (reps.length && weight == null) weight = Number(lone[1]);
    else if (!reps.length && durationSec == null) reps = [Number(lone[1])];
    t = t.replace(lone[0], ' ');
  }

  const name = t.replace(/\b(sets?|reps?|of|at|with|kg)\b|جولات|جوله|مجموعات|مجموعه|عدات|تكرار|على|وزن|بوزن/g, ' ').split(' ').filter((w) => w && !FILLERS.has(w)).join(' ');
  const alias = EXERCISE_ALIASES.find(([ar]) => ` ${name} `.includes(` ${ar} `));
  const cardio = distanceM != null || (durationSec != null && !reps.length && (setsCount ?? 1) === 1);

  const count = Math.min(20, Math.max(1, setsCount ?? (reps.length > 1 ? reps.length : 1)));
  const sets: ImportedSet[] = Array.from({ length: count }, (_, i) => ({
    type: 'working',
    reps: cardio || !reps.length ? null : reps[Math.min(i, reps.length - 1)],
    weight_kg: weight,
    duration_seconds: durationSec,
    distance_m: distanceM,
  }));
  const weightMissing = weight == null && durationSec == null && distanceM == null;
  return { raw: raw.trim(), query: name, libraryName: alias?.[1] ?? null, sets, weightMissing };
}

/** The library exercise for a workout part, preferring exercises the user has done before. */
export function matchWorkoutExercise(w: WorkoutQuery, done: Exercise[], library: Exercise[]): Exercise | null {
  const names = [w.libraryName, isArabic(w.query) ? null : w.query].filter((n): n is string => !!n);
  for (const n of names) {
    const mine = matchExercise(n, done);
    if (mine) return mine;
  }
  // Arabic name of a custom exercise the user made
  if (isArabic(w.query)) {
    const q = tokensOf(w.query);
    const own = done.find((e) => scoreTokens(q, tokensOf(`${e.name} ${e.name_ar ?? ''}`)).coverage === 1);
    if (own) return own;
  }
  for (const n of names) {
    const any = matchExercise(n, library);
    if (any) return any;
  }
  return null;
}

export const toImportedExercise = (w: WorkoutQuery, ex: Exercise | null): ImportedExercise => ({
  name: ex?.name ?? w.query,
  muscle: ex?.primary_muscle ?? null,
  equipment: ex?.equipment ?? null,
  exerciseType: ex?.exercise_type ?? null,
  sets: w.sets,
});

// ---------------------------------------------------------------------------------------
// Whole sentence
// ---------------------------------------------------------------------------------------
export type SayItem =
  | { kind: 'food'; query: FoodQuery; matches: CandidateMatch[] }
  | { kind: 'workout'; query: WorkoutQuery };

export interface SayResult {
  context: SayContext;
  items: SayItem[];
}

/**
 * Turns a sentence into items. Words glued to "و" ("بيضتين وتوست") are split off when the
 * whole phrase isn't a known food but the pieces are (so "ورق عنب" stays one food).
 */
export function parseSentence(text: string, candidates: FoodCandidate[]): SayResult {
  const { rest, context } = readContext(text);
  const items: SayItem[] = [];
  for (const part of splitParts(rest)) {
    for (const piece of splitGlued(part, candidates)) {
      if (looksLikeWorkout(piece)) {
        items.push({ kind: 'workout', query: parseWorkoutPart(piece) });
        continue;
      }
      const plain = parseFoodPart(piece);
      if (!plain.query) continue;
      let matches = rankCandidates(plain.query, candidates);
      let query = plain;
      if (!matches[0]?.complete) {
        const dual = parseFoodPart(piece, true);
        const dualMatches = dual.query !== plain.query ? rankCandidates(dual.query, candidates) : [];
        // Use the dual reading when it matches better, or when nothing matches either way
        // (a new "بيضتين" is entered as 2 × بيض).
        if ((dualMatches[0] && (!matches[0] || dualMatches[0].score > matches[0].score)) || (!matches.length && dual.query !== plain.query)) {
          matches = dualMatches;
          query = dual;
        }
      }
      items.push({ kind: 'food', query, matches });
    }
  }
  return { context, items };
}

function splitGlued(part: string, candidates: FoodCandidate[]): string[] {
  const words = part.split(' ');
  const cuts = words.map((w, i) => (i > 0 && /^و\S{2,}/.test(w) && !WAW_WORDS.has(w) ? i : -1)).filter((i) => i > 0);
  const firstGlued = /^و\S{3,}/.test(words[0]) && !WAW_WORDS.has(words[0]) ? words[0].slice(1) : null;
  if (!cuts.length && !firstGlued) return [part];
  const pieces: string[] = [];
  let start = 0;
  for (const c of [...cuts, words.length]) {
    pieces.push(words.slice(start, c).join(' ').replace(/^و(?=\S{2,})/, start > 0 ? '' : 'و'));
    start = c;
  }
  if (firstGlued) {
    const withWaw = rankCandidates(parseFoodPart(pieces[0]).query, candidates)[0];
    const without = rankCandidates(parseFoodPart(pieces[0].slice(1)).query, candidates)[0];
    if (without && (!withWaw || without.score > withWaw.score)) pieces[0] = pieces[0].slice(1);
  }
  if (!cuts.length) return pieces;
  const workout = pieces.some(looksLikeWorkout);
  if (workout) return pieces;
  const whole = rankCandidates(parseFoodPart(part).query, candidates)[0];
  const each = pieces.map((p) => rankCandidates(parseFoodPart(p, true).query, candidates)[0]);
  // Keep the phrase together when it is a known food and splitting would lose that.
  if (whole?.complete && !each.every((m) => m?.complete)) return [part];
  return pieces;
}

export const dateFor = (context: SayContext, selected: ISODate) => (context.dayOffset === -1 ? addDays(selected, -1) : selected);
