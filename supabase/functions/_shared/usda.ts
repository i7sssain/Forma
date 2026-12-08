/**
 * USDA FoodData Central → Forma food normalisation.
 * Pure TypeScript (no Deno/React Native APIs) so it is shared by the Edge Function,
 * the app's local-mode fallback and the unit tests.
 * Values are passed through exactly as USDA reports them; nothing is invented.
 */

export type NormalizedServing = { label: string; amount: number };

export type NormalizedFood = {
  source: 'usda' | 'open_food_facts';
  source_ref: string;
  name: string;
  name_ar?: string | null;
  brand: string | null;
  barcode: string | null;
  category: string | null;
  base_amount: number;
  base_unit: 'g' | 'ml' | 'serving';
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sat_fat_g: number | null;
  sodium_mg: number | null;
  servings: NormalizedServing[];
  is_verified: boolean;
  is_estimated: boolean;
  /** Human-readable data-quality notes, e.g. "Energy converted from kJ". */
  notes: string[];
};

type UsdaNutrient = { nutrientId?: number; nutrientNumber?: string; nutrientName?: string; unitName?: string; value?: number; amount?: number; nutrient?: { number?: string; unitName?: string } };
type UsdaMeasure = { disseminationText?: string; gramWeight?: number };
type UsdaPortion = { portionDescription?: string; modifier?: string; gramWeight?: number; amount?: number; measureUnit?: { name?: string } };

export type UsdaFood = {
  fdcId: number;
  description: string;
  dataType?: string;
  brandOwner?: string;
  brandName?: string;
  gtinUpc?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodCategory?: string | { description?: string };
  foodNutrients?: UsdaNutrient[];
  foodMeasures?: UsdaMeasure[];
  foodPortions?: UsdaPortion[];
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function nutrientValue(list: UsdaNutrient[], numbers: string[]): number | null {
  for (const num of numbers) {
    const hit = list.find((n) => (n.nutrientNumber ?? n.nutrient?.number) === num);
    const v = hit?.value ?? hit?.amount;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

function titleCase(s: string): string {
  // USDA branded names are often ALL CAPS; make them readable without changing meaning.
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[\s,(/-])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

export function normalizeUsdaFood(f: UsdaFood): NormalizedFood | null {
  const list = f.foodNutrients ?? [];
  const notes: string[] = [];
  let estimated = false;
  // 208 = Energy (kcal); 957/958 = Atwater general/specific factors (Foundation foods)
  let kcal = nutrientValue(list, ['208', '958', '957']);
  if (kcal == null) {
    const kj = nutrientValue(list, ['268']);
    if (kj != null) {
      kcal = kj / 4.184;
      estimated = true;
      notes.push('energy_from_kj');
    }
  }
  const protein = nutrientValue(list, ['203']);
  const fat = nutrientValue(list, ['204']);
  const carbs = nutrientValue(list, ['205']);
  if (kcal == null || (protein == null && fat == null && carbs == null)) return null;
  if (protein == null || fat == null || carbs == null) {
    estimated = true;
    notes.push('missing_macros');
  }

  const isBranded = f.dataType === 'Branded';
  const unit = (f.servingSizeUnit ?? '').toLowerCase();
  const liquid = isBranded && (unit === 'ml' || unit === 'mlt');
  const servings: NormalizedServing[] = [];
  if (isBranded && f.servingSize && f.servingSize > 0 && ['g', 'grm', 'ml', 'mlt'].includes(unit)) {
    servings.push({ label: f.householdServingFullText?.trim() || 'serving', amount: round(f.servingSize, 1) });
  }
  for (const m of f.foodMeasures ?? []) {
    if (m.gramWeight && m.gramWeight > 0 && m.disseminationText && m.disseminationText !== 'Quantity not specified') {
      servings.push({ label: m.disseminationText, amount: round(m.gramWeight, 1) });
    }
  }
  for (const p of f.foodPortions ?? []) {
    if (!p.gramWeight || p.gramWeight <= 0) continue;
    const label = p.portionDescription && p.portionDescription !== 'Quantity not specified'
      ? p.portionDescription
      : [p.amount, p.measureUnit?.name !== 'undetermined' ? p.measureUnit?.name : null, p.modifier].filter(Boolean).join(' ');
    if (label) servings.push({ label, amount: round(p.gramWeight, 1) });
  }
  const seen = new Set<string>();
  const uniqueServings = servings.filter((s) => (seen.has(s.label) ? false : (seen.add(s.label), true))).slice(0, 12);

  const category = typeof f.foodCategory === 'string' ? f.foodCategory : f.foodCategory?.description ?? null;
  return {
    source: 'usda',
    source_ref: String(f.fdcId),
    name: titleCase(f.description.trim()),
    brand: f.brandName?.trim() || f.brandOwner?.trim() || null,
    barcode: f.gtinUpc && /^[0-9]{6,14}$/.test(f.gtinUpc) ? f.gtinUpc : null,
    category,
    base_amount: 100,
    base_unit: liquid ? 'ml' : 'g',
    calories: round(kcal, 1),
    protein_g: round(protein ?? 0),
    carbs_g: round(carbs ?? 0),
    fat_g: round(fat ?? 0),
    fiber_g: nutrientValue(list, ['291']),
    sugar_g: nutrientValue(list, ['269', '539']),
    sat_fat_g: nutrientValue(list, ['606']),
    sodium_mg: nutrientValue(list, ['307']),
    servings: uniqueServings,
    // Government-curated datasets are treated as verified; branded data is manufacturer-submitted label data.
    is_verified: true,
    is_estimated: estimated,
    notes,
  };
}

export const USDA_DATA_TYPES = ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded'];

/** Sort generic (non-branded) foods first: they are usually what people mean by "chicken breast". */
export function rankUsda(foods: NormalizedFood[], query: string): NormalizedFood[] {
  const q = query.trim().toLowerCase();
  const score = (f: NormalizedFood) => {
    let s = 0;
    const n = f.name.toLowerCase();
    if (!f.brand) s += 4;
    if (n.startsWith(q)) s += 3;
    if (n.includes(q)) s += 2;
    s -= Math.min(n.length, 120) / 60;
    return s;
  };
  return [...foods].sort((a, b) => score(b) - score(a));
}

export function buildUsdaSearchBody(query: string, page: number, pageSize: number, barcode?: string) {
  return {
    query: barcode ? barcode : query,
    dataType: barcode ? ['Branded'] : USDA_DATA_TYPES,
    pageSize,
    pageNumber: page,
  };
}
