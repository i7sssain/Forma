import type { FoodItem, Nutrients, ServingOption } from '@/types/models';

export const NUTRIENT_KEYS = ['calories', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

export const ZERO_NUTRIENTS: Nutrients = {
  calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sat_fat_g: 0, sodium_mg: 0,
};

/** A food as needed for portion maths (works for saved foods and live search results). */
export type FoodLike = Pick<FoodItem, 'base_amount' | 'base_unit' | 'servings'> & Nutrients;

export interface UnitOption {
  /** stable key, also stored in entries as `unit` */
  key: string;
  /** how many base units (g / ml / serving) one of this unit equals */
  factor: number;
  kind: 'mass' | 'volume' | 'serving';
  /** label for food-specific servings; standard units are translated by key */
  label?: string;
}

// US customary volumes as used on nutrition labels (21 CFR 101.9: 1 cup = 240 ml, 1 tbsp = 15 ml, 1 tsp = 5 ml)
const VOLUME_UNITS: UnitOption[] = [
  { key: 'ml', factor: 1, kind: 'volume' },
  { key: 'tsp', factor: 5, kind: 'volume' },
  { key: 'tbsp', factor: 15, kind: 'volume' },
  { key: 'cup', factor: 240, kind: 'volume' },
  { key: 'fl_oz', factor: 30, kind: 'volume' },
];
const MASS_UNITS: UnitOption[] = [
  { key: 'g', factor: 1, kind: 'mass' },
  { key: 'oz', factor: 28.349523125, kind: 'mass' },
];

/**
 * Units a food can be logged in. Grams/ml are always available for gram/ml based foods.
 * Household units (tbsp, cup, piece…) for a gram-based food are only offered when the
 * data source provides their gram weight, so nothing is guessed.
 */
export function unitOptionsForFood(food: Pick<FoodLike, 'base_unit' | 'servings'>): UnitOption[] {
  const servings: UnitOption[] = (food.servings ?? [])
    .filter((s) => s.amount > 0 && s.label)
    .map((s: ServingOption) => ({ key: `srv:${s.label}`, factor: s.amount, kind: 'serving' as const, label: s.label }));
  if (food.base_unit === 'serving') return [{ key: 'serving', factor: 1, kind: 'serving' }, ...servings];
  if (food.base_unit === 'ml') return [...VOLUME_UNITS, ...servings];
  return [...MASS_UNITS, ...servings];
}

export function findUnit(food: Pick<FoodLike, 'base_unit' | 'servings'>, key: string): UnitOption {
  const opts = unitOptionsForFood(food);
  return opts.find((o) => o.key === key) ?? opts[0];
}

/** The unit to preselect: the first labelled serving if there is one, otherwise the base unit. */
export function defaultUnit(food: Pick<FoodLike, 'base_unit' | 'servings'>): { unit: UnitOption; quantity: number } {
  const opts = unitOptionsForFood(food);
  const srv = opts.find((o) => o.kind === 'serving');
  if (srv) return { unit: srv, quantity: 1 };
  return { unit: opts[0], quantity: food.base_unit === 'serving' ? 1 : 100 };
}

export function toBaseQuantity(quantity: number, unit: UnitOption): number {
  return quantity * unit.factor;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Nutrients for `baseQuantity` base units of a food. Linear scaling of the reference values. */
export function scaleNutrients(food: FoodLike, baseQuantity: number): Nutrients {
  const f = baseQuantity / food.base_amount;
  const opt = (v: number | null) => (v == null ? null : r2(v * f));
  return {
    calories: r2(food.calories * f),
    protein_g: r2(food.protein_g * f),
    carbs_g: r2(food.carbs_g * f),
    fat_g: r2(food.fat_g * f),
    fiber_g: opt(food.fiber_g),
    sugar_g: opt(food.sugar_g),
    sat_fat_g: opt(food.sat_fat_g),
    sodium_mg: opt(food.sodium_mg),
  };
}

export function sumNutrients(list: Partial<Nutrients>[]): Nutrients {
  const out: Nutrients = { ...ZERO_NUTRIENTS };
  for (const n of list) {
    for (const k of NUTRIENT_KEYS) (out as unknown as Record<string, number>)[k] = r2((out[k] ?? 0) + (n[k] ?? 0));
  }
  return out;
}

export function divideNutrients(n: Nutrients, by: number): Nutrients {
  const opt = (v: number | null) => (v == null ? null : r2(v / by));
  return {
    calories: r2(n.calories / by),
    protein_g: r2(n.protein_g / by),
    carbs_g: r2(n.carbs_g / by),
    fat_g: r2(n.fat_g / by),
    fiber_g: opt(n.fiber_g),
    sugar_g: opt(n.sugar_g),
    sat_fat_g: opt(n.sat_fat_g),
    sodium_mg: opt(n.sodium_mg),
  };
}

/** kcal contributed by each macro (Atwater 4/4/9) and share of macro calories. */
export function macroSplit(n: Pick<Nutrients, 'protein_g' | 'carbs_g' | 'fat_g'>) {
  const p = n.protein_g * 4;
  const c = n.carbs_g * 4;
  const f = n.fat_g * 9;
  const total = p + c + f;
  return {
    proteinKcal: p,
    carbsKcal: c,
    fatKcal: f,
    totalKcal: total,
    proteinPct: total ? (p / total) * 100 : 0,
    carbsPct: total ? (c / total) * 100 : 0,
    fatPct: total ? (f / total) * 100 : 0,
  };
}

/** Validates a nutrient label: returns problems as translation keys (empty = OK). */
export function validateFoodNutrients(n: Nutrients): string[] {
  const problems: string[] = [];
  if (!(n.calories >= 0)) problems.push('errors.caloriesInvalid');
  for (const k of ['protein_g', 'carbs_g', 'fat_g'] as const) if (!(n[k] >= 0)) problems.push('errors.macroInvalid');
  if (n.sugar_g != null && n.sugar_g > n.carbs_g + 0.5) problems.push('errors.sugarExceedsCarbs');
  if (n.sat_fat_g != null && n.sat_fat_g > n.fat_g + 0.5) problems.push('errors.satFatExceedsFat');
  if (n.fiber_g != null && n.fiber_g > n.carbs_g + 0.5 && n.carbs_g > 0) problems.push('errors.fiberExceedsCarbs');
  return [...new Set(problems)];
}

/** Flags labels whose calories disagree strongly with 4/4/9 macro energy (common typo signal). */
export function caloriesMismatch(n: Pick<Nutrients, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>): boolean {
  const fromMacros = n.protein_g * 4 + n.carbs_g * 4 + n.fat_g * 9;
  if (n.calories < 20 && fromMacros < 20) return false;
  return Math.abs(fromMacros - n.calories) > Math.max(25, n.calories * 0.25);
}
