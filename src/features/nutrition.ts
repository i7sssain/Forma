import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo } from 'react';

import { addDays, nowIso, today } from '@/lib/dates';
import { idFromName, newId } from '@/lib/ids';
import { findUnit, scaleNutrients, sumNutrients, toBaseQuantity, divideNutrients, type FoodLike, type UnitOption } from '@/lib/nutrition';
import type { NormalizedFood } from '@/lib/foodApi';
import { buildInsert, buildUpdate, commit, deleteRow, getRows, insertRow, updateRow, upsertRow, useDb, useRows, type Change } from '@/store/db';
import type { FoodEntry, FoodItem, ISODate, MealType, Nutrients, NutritionGoal, Recipe, RecipeIngredient, SavedMeal, SavedMealItem } from '@/types/models';
import { MEALS } from '@/types/models';

// ---------------------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------------------
export function goalForDate(goals: NutritionGoal[], date: ISODate): NutritionGoal | null {
  const sorted = goals.filter((g) => !g.deleted_at).sort((a, b) => (a.effective_date < b.effective_date ? -1 : 1));
  let hit: NutritionGoal | null = null;
  for (const g of sorted) if (g.effective_date <= date) hit = g;
  return hit ?? sorted[0] ?? null;
}

export function useGoalForDate(date: ISODate) {
  const goals = useRows('nutrition_goals');
  return useMemo(() => goalForDate(goals, date), [goals, date]);
}

export type GoalValues = Pick<NutritionGoal, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'> &
  Partial<Pick<NutritionGoal, 'fiber_g' | 'method' | 'bmr' | 'tdee' | 'calorie_adjustment'>>;

/** Saves targets effective from today. Past days keep the targets that applied to them. */
export function setNutritionGoal(values: GoalValues) {
  const d = today();
  const existing = getRows('nutrition_goals').find((g) => g.effective_date === d);
  const row = {
    effective_date: d,
    calories: Math.round(values.calories),
    protein_g: values.protein_g,
    carbs_g: values.carbs_g,
    fat_g: values.fat_g,
    fiber_g: values.fiber_g ?? null,
    method: values.method ?? 'custom',
    bmr: values.bmr ?? null,
    tdee: values.tdee ?? null,
    calorie_adjustment: values.calorie_adjustment ?? null,
  };
  if (existing) updateRow('nutrition_goals', existing.id, row);
  else insertRow('nutrition_goals', row);
}

// ---------------------------------------------------------------------------------------
// Foods
// ---------------------------------------------------------------------------------------
export function normalizedToFoodFields(f: NormalizedFood) {
  return {
    name: f.name,
    name_ar: f.name_ar ?? null,
    brand: f.brand,
    brand_id: null,
    barcode: f.barcode,
    source: f.source,
    source_ref: f.source_ref,
    is_verified: f.is_verified,
    is_estimated: f.is_estimated,
    category: f.category,
    base_amount: f.base_amount,
    base_unit: f.base_unit,
    calories: f.calories,
    protein_g: f.protein_g,
    carbs_g: f.carbs_g,
    fat_g: f.fat_g,
    fiber_g: f.fiber_g,
    sugar_g: f.sugar_g,
    sat_fat_g: f.sat_fat_g,
    sodium_mg: f.sodium_mg,
    servings: f.servings,
    notes: f.notes.length ? f.notes.join(',') : null,
  } satisfies Omit<FoodItem, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'>;
}

/** Stores (or refreshes) the user's copy of a database food so entries can reference it. */
export function ensureFoodSaved(f: NormalizedFood): { food: FoodItem; change: Change | null } {
  const existing = getRows('food_items').find((x) => x.source === f.source && x.source_ref === f.source_ref);
  if (existing) return { food: existing, change: null };
  const row = buildInsert('food_items', normalizedToFoodFields(f));
  return { food: row, change: { table: 'food_items', row } };
}

export function createCustomFood(data: Omit<FoodItem, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at' | 'source' | 'source_ref' | 'is_verified'>): FoodItem {
  return insertRow('food_items', { ...data, source: 'user', source_ref: null, is_verified: false });
}

export function useFood(id: string | undefined) {
  return useDb((s) => (id ? s.food_items[id] : undefined));
}

// ---------------------------------------------------------------------------------------
// Diary entries
// ---------------------------------------------------------------------------------------
export interface DayNutrition {
  entries: FoodEntry[];
  byMeal: Record<MealType, FoodEntry[]>;
  mealTotals: Record<MealType, Nutrients>;
  totals: Nutrients;
}

export function summarizeDay(all: FoodEntry[]): DayNutrition {
  const entries = all.filter((e) => !e.deleted_at).sort((a, b) => a.sort_order - b.sort_order || (a.logged_at < b.logged_at ? -1 : 1));
  const byMeal = Object.fromEntries(MEALS.map((m) => [m, entries.filter((e) => e.meal === m)])) as Record<MealType, FoodEntry[]>;
  const mealTotals = Object.fromEntries(MEALS.map((m) => [m, sumNutrients(byMeal[m])])) as Record<MealType, Nutrients>;
  return { entries, byMeal, mealTotals, totals: sumNutrients(entries) };
}

export function useDayNutrition(date: ISODate): DayNutrition {
  const entries = useRows('food_entries', (e) => e.date === date, [date]);
  return useMemo(() => summarizeDay(entries), [entries]);
}

function nextSortOrder(date: ISODate, meal: MealType): number {
  const existing = getRows('food_entries').filter((e) => e.date === date && e.meal === meal);
  return existing.reduce((m, e) => Math.max(m, e.sort_order), -1) + 1;
}

export function entryFieldsForFood(food: FoodItem, quantity: number, unit: UnitOption) {
  const base = toBaseQuantity(quantity, unit);
  return {
    food_item_id: food.id,
    recipe_id: null,
    name: food.name,
    brand: food.brand,
    quantity,
    unit: unit.key,
    base_quantity: base,
    source: food.source,
    is_verified: food.is_verified,
    is_estimated: food.is_estimated,
    ...scaleNutrients(food, base),
  };
}

export function logFood(args: { food: FoodItem | NormalizedFood; foodId?: string; quantity: number; unitKey: string; meal: MealType; date: ISODate }): FoodEntry {
  const changes: Change[] = [];
  let food: FoodItem;
  if ('id' in args.food && (args.food as FoodItem).id) food = args.food as FoodItem;
  else {
    const saved = ensureFoodSaved(args.food as NormalizedFood);
    food = saved.food;
    if (saved.change) changes.push(saved.change);
  }
  const unit = findUnit(food, args.unitKey);
  const entry = buildInsert('food_entries', {
    date: args.date,
    meal: args.meal,
    sort_order: nextSortOrder(args.date, args.meal),
    logged_at: nowIso(),
    ...entryFieldsForFood(food, args.quantity, unit),
  });
  changes.push({ table: 'food_entries', row: entry });
  commit(changes);
  return entry;
}

export function logRecipe(recipe: Recipe, servings: number, meal: MealType, date: ISODate): FoodEntry {
  const perServing = divideNutrients(recipe, recipe.servings);
  const n = scaleNutrients({ ...perServing, base_amount: 1, base_unit: 'serving', servings: [] }, servings);
  return insertRow('food_entries', {
    date, meal, sort_order: nextSortOrder(date, meal), logged_at: nowIso(),
    food_item_id: null, recipe_id: recipe.id, name: recipe.name, brand: null,
    quantity: servings, unit: 'serving', base_quantity: servings, source: 'recipe', is_verified: false, is_estimated: false,
    ...n,
  });
}

export function quickAdd(args: { meal: MealType; date: ISODate; name?: string; calories: number; protein_g?: number | null; carbs_g?: number | null; fat_g?: number | null }) {
  return insertRow('food_entries', {
    date: args.date, meal: args.meal, sort_order: nextSortOrder(args.date, args.meal), logged_at: nowIso(),
    food_item_id: null, recipe_id: null, name: args.name?.trim() || 'Quick add', brand: null,
    quantity: 1, unit: 'serving', base_quantity: 1, source: 'quick_add', is_verified: false, is_estimated: true,
    calories: args.calories, protein_g: args.protein_g ?? 0, carbs_g: args.carbs_g ?? 0, fat_g: args.fat_g ?? 0,
    fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null,
  });
}

/** Changes the amount of an entry, recalculating nutrients from its food (or proportionally). */
export function updateEntryQuantity(entry: FoodEntry, quantity: number, unitKey: string, meal?: MealType) {
  const food = entry.food_item_id ? useDb.getState().food_items[entry.food_item_id] : undefined;
  if (food) {
    const unit = findUnit(food, unitKey);
    updateRow('food_entries', entry.id, { ...entryFieldsForFood(food, quantity, unit), meal: meal ?? entry.meal });
    return;
  }
  // Recipe / quick add / deleted food: scale the stored snapshot proportionally.
  const ratio = quantity / entry.quantity;
  const scaled = scaleNutrients({ ...entry, base_amount: 1, base_unit: 'serving', servings: [] }, ratio);
  updateRow('food_entries', entry.id, { ...scaled, quantity, base_quantity: (entry.base_quantity ?? entry.quantity) * ratio, meal: meal ?? entry.meal });
}

export function moveEntry(entry: FoodEntry, meal: MealType) {
  updateRow('food_entries', entry.id, { meal, sort_order: nextSortOrder(entry.date, meal) });
}

export function duplicateEntry(entry: FoodEntry, target?: { date?: ISODate; meal?: MealType }) {
  const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, ...rest } = entry;
  const date = target?.date ?? entry.date;
  const meal = target?.meal ?? entry.meal;
  return insertRow('food_entries', { ...rest, date, meal, sort_order: nextSortOrder(date, meal), logged_at: nowIso() });
}

export function deleteEntry(entry: FoodEntry) {
  deleteRow('food_entries', entry.id);
}

/** Copies a day's entries (optionally one meal) to another day. Returns the number copied. */
export function copyEntries(fromDate: ISODate, toDate: ISODate, meal?: MealType): number {
  const source = getRows('food_entries').filter((e) => e.date === fromDate && (!meal || e.meal === meal));
  const changes: Change[] = source.map((e, i) => {
    const { id: _i, user_id: _u, created_at: _c, updated_at: _up, deleted_at: _d, ...rest } = e;
    return { table: 'food_entries', row: buildInsert('food_entries', { ...rest, date: toDate, sort_order: nextSortOrder(toDate, e.meal) + i, logged_at: nowIso() }) };
  });
  commit(changes);
  return changes.length;
}

export const copyYesterday = (date: ISODate, meal?: MealType) => copyEntries(addDays(date, -1), date, meal);

// ---------------------------------------------------------------------------------------
// Saved meals
// ---------------------------------------------------------------------------------------
const toMealItem = (e: FoodEntry): SavedMealItem => ({
  food_item_id: e.food_item_id, recipe_id: e.recipe_id, name: e.name, brand: e.brand, quantity: e.quantity, unit: e.unit,
  base_quantity: e.base_quantity, source: e.source, is_verified: e.is_verified, is_estimated: e.is_estimated,
  calories: e.calories, protein_g: e.protein_g, carbs_g: e.carbs_g, fat_g: e.fat_g, fiber_g: e.fiber_g, sugar_g: e.sugar_g,
  sat_fat_g: e.sat_fat_g, sodium_mg: e.sodium_mg,
});

export function saveMealFromEntries(name: string, entries: FoodEntry[], meal: MealType): SavedMeal {
  return insertRow('meals', { name: name.trim(), default_meal: meal, items: entries.map(toMealItem) });
}

export function logSavedMeal(saved: SavedMeal, meal: MealType, date: ISODate): number {
  const start = nextSortOrder(date, meal);
  const changes: Change[] = saved.items.map((it, i) => ({
    table: 'food_entries',
    row: buildInsert('food_entries', { ...it, date, meal, sort_order: start + i, logged_at: nowIso() }),
  }));
  commit(changes);
  return changes.length;
}

export const mealTotals = (m: SavedMeal) => sumNutrients(m.items);

// ---------------------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------------------
export interface DraftIngredient {
  id?: string;
  food: FoodItem;
  quantity: number;
  unitKey: string;
}

export function ingredientNutrients(i: DraftIngredient): Nutrients {
  return scaleNutrients(i.food, toBaseQuantity(i.quantity, findUnit(i.food, i.unitKey)));
}

export function recipeTotals(ingredients: DraftIngredient[], servings: number) {
  const total = sumNutrients(ingredients.map(ingredientNutrients));
  return { total, perServing: divideNutrients(total, Math.max(servings, 0.01)) };
}

export function saveRecipe(args: { id?: string; name: string; servings: number; notes?: string | null; ingredients: DraftIngredient[] }): Recipe {
  const { total } = recipeTotals(args.ingredients, args.servings);
  const header = {
    name: args.name.trim(), servings: args.servings, notes: args.notes ?? null,
    ...total, fiber_g: total.fiber_g ?? 0, sugar_g: total.sugar_g ?? 0, sat_fat_g: total.sat_fat_g ?? 0, sodium_mg: total.sodium_mg ?? 0,
  };
  const changes: Change[] = [];
  let recipe: Recipe;
  if (args.id && useDb.getState().recipes[args.id]) {
    recipe = buildUpdate('recipes', args.id, header)!;
  } else {
    recipe = buildInsert('recipes', { ...header, id: args.id ?? newId() });
  }
  changes.push({ table: 'recipes', row: recipe });
  const existing = getRows('recipe_ingredients').filter((r) => r.recipe_id === recipe.id);
  const keep = new Set<string>();
  args.ingredients.forEach((ing, i) => {
    const unit = findUnit(ing.food, ing.unitKey);
    const fields = {
      recipe_id: recipe.id, food_item_id: ing.food.id, name: ing.food.name, quantity: ing.quantity, unit: unit.key,
      base_quantity: toBaseQuantity(ing.quantity, unit), sort_order: i, ...ingredientNutrients(ing),
    };
    if (ing.id && existing.some((e) => e.id === ing.id)) {
      keep.add(ing.id);
      changes.push({ table: 'recipe_ingredients', row: buildUpdate('recipe_ingredients', ing.id, fields)! });
    } else {
      changes.push({ table: 'recipe_ingredients', row: buildInsert('recipe_ingredients', fields) });
    }
  });
  for (const e of existing) {
    if (!keep.has(e.id)) changes.push({ table: 'recipe_ingredients', row: buildUpdate('recipe_ingredients', e.id, { deleted_at: nowIso() })! });
  }
  commit(changes);
  return recipe;
}

export function deleteRecipe(id: string) {
  const changes: Change[] = [{ table: 'recipes', row: buildUpdate('recipes', id, { deleted_at: nowIso() })! }];
  for (const r of getRows('recipe_ingredients').filter((x) => x.recipe_id === id)) {
    changes.push({ table: 'recipe_ingredients', row: buildUpdate('recipe_ingredients', r.id, { deleted_at: nowIso() })! });
  }
  commit(changes);
}

export function recipeIngredients(recipeId: string): RecipeIngredient[] {
  return getRows('recipe_ingredients').filter((r) => r.recipe_id === recipeId).sort((a, b) => a.sort_order - b.sort_order);
}

// ---------------------------------------------------------------------------------------
// Favourites, recents, history
// ---------------------------------------------------------------------------------------
export function favoriteId(kind: string, refId: string) {
  return idFromName(`${useDb.getState().userId}:${kind}:${refId}`);
}

export function useIsFavorite(kind: 'food' | 'meal' | 'recipe' | 'exercise', refId: string | undefined) {
  return useDb((s) => {
    if (!refId) return false;
    const f = s.user_favorites[favoriteId(kind, refId)];
    return !!f && !f.deleted_at;
  });
}

export function toggleFavorite(kind: 'food' | 'meal' | 'recipe' | 'exercise', refId: string) {
  const id = favoriteId(kind, refId);
  const existing = useDb.getState().user_favorites[id];
  if (existing && !existing.deleted_at) deleteRow('user_favorites', id);
  else upsertRow('user_favorites', id, { kind, ref_id: refId });
}

export function useFavoriteFoods(): FoodItem[] {
  const favs = useRows('user_favorites', (f) => f.kind === 'food');
  const foods = useDb((s) => s.food_items);
  return useMemo(() => favs.map((f) => foods[f.ref_id]).filter((f): f is FoodItem => !!f && !f.deleted_at), [favs, foods]);
}

/** Recently logged foods (unique, most recent first). */
export function useRecentFoods(limit = 25): FoodItem[] {
  const entries = useDb((s) => s.food_entries);
  const foods = useDb((s) => s.food_items);
  return useMemo(() => {
    const sorted = Object.values(entries).filter((e) => !e.deleted_at && e.food_item_id).sort((a, b) => (a.logged_at > b.logged_at ? -1 : 1));
    const seen = new Set<string>();
    const out: FoodItem[] = [];
    for (const e of sorted) {
      const f = foods[e.food_item_id!];
      if (!f || f.deleted_at || seen.has(f.id)) continue;
      seen.add(f.id);
      out.push(f);
      if (out.length >= limit) break;
    }
    return out;
  }, [entries, foods, limit]);
}

/** Most frequently logged foods of the last 90 days: the user's "popular" foods. */
export function useFrequentFoods(limit = 12): { food: FoodItem; count: number }[] {
  const entries = useDb((s) => s.food_entries);
  const foods = useDb((s) => s.food_items);
  return useMemo(() => {
    const since = addDays(today(), -90);
    const counts = new Map<string, number>();
    for (const e of Object.values(entries)) {
      if (e.deleted_at || !e.food_item_id || e.date < since) continue;
      counts.set(e.food_item_id, (counts.get(e.food_item_id) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({ food: foods[id], count }))
      .filter((x) => x.food && !x.food.deleted_at)
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }, [entries, foods, limit]);
}

/** Searches the user's own foods (custom + previously logged) locally; works offline. */
export function searchLocalFoods(query: string, foods: FoodItem[]): FoodItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return foods
    .filter((f) => !f.deleted_at && [f.name, f.name_ar, f.brand, f.barcode].some((v) => v?.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
    .slice(0, 30);
}

const historyKey = () => `forma:v1:${useDb.getState().userId}:search-history`;
export async function loadSearchHistory(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(historyKey())) ?? '[]');
  } catch {
    return [];
  }
}
export async function pushSearchHistory(q: string): Promise<string[]> {
  const query = q.trim();
  if (query.length < 2) return loadSearchHistory();
  const next = [query, ...(await loadSearchHistory()).filter((x) => x.toLowerCase() !== query.toLowerCase())].slice(0, 15);
  await AsyncStorage.setItem(historyKey(), JSON.stringify(next));
  return next;
}
export async function clearSearchHistory() {
  await AsyncStorage.removeItem(historyKey());
}

export type { FoodLike };
