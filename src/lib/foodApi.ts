import { normalizeUsdaFood, rankUsda, buildUsdaSearchBody, type NormalizedFood, type UsdaFood } from '../../supabase/functions/_shared/usda';
import { Platform } from 'react-native';

import { isArabic, translateArabicQuery } from './arabicFoods';
import { supabase } from './supabase';

export type { NormalizedFood } from '../../supabase/functions/_shared/usda';

const OFF_BASE = 'https://world.openfoodfacts.org';
const OFF_FIELDS = [
  'code', 'product_name', 'product_name_en', 'product_name_ar', 'generic_name', 'brands', 'nutriments', 'serving_size',
  'serving_quantity', 'serving_quantity_unit', 'product_quantity_unit', 'nutrition_data_per', 'categories_tags', 'completeness',
].join(',');
// Open Food Facts asks every app to identify itself. Browsers send their own User-Agent (and
// a custom one would add a CORS preflight), so the web app sends only Accept.
const OFF_HEADERS: Record<string, string> =
  Platform.OS === 'web' ? { Accept: 'application/json' } : { 'User-Agent': 'Forma/1.0 (iOS fitness app)', Accept: 'application/json' };

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  product_name_ar?: string;
  generic_name?: string;
  brands?: string;
  nutriments?: Record<string, number | string | undefined>;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
  product_quantity_unit?: string;
  nutrition_data_per?: string;
  categories_tags?: string[];
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Converts an Open Food Facts product to a food. Returns null if the label lacks energy or macros. */
export function normalizeOffProduct(p: OffProduct): NormalizedFood | null {
  const n = p.nutriments ?? {};
  const notes: string[] = [];
  let estimated = false;
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null) {
    const kj = num(n['energy-kj_100g']) ?? num(n['energy_100g']);
    if (kj != null) {
      kcal = kj / 4.184;
      estimated = true;
      notes.push('energy_from_kj');
    }
  }
  const protein = num(n['proteins_100g']);
  const carbs = num(n['carbohydrates_100g']);
  const fat = num(n['fat_100g']);
  if (kcal == null || (protein == null && carbs == null && fat == null)) return null;
  if (protein == null || carbs == null || fat == null) {
    estimated = true;
    notes.push('missing_macros');
  }
  let sodiumMg: number | null = null;
  const sodium = num(n['sodium_100g']);
  const salt = num(n['salt_100g']);
  if (sodium != null) sodiumMg = sodium * 1000;
  else if (salt != null) {
    sodiumMg = (salt / 2.5) * 1000; // salt = sodium × 2.5 (EU labelling convention)
    notes.push('sodium_from_salt');
  }
  const liquid = (p.product_quantity_unit ?? '').toLowerCase() === 'ml' || (p.serving_quantity_unit ?? '').toLowerCase() === 'ml';
  const servings: { label: string; amount: number }[] = [];
  const sq = num(p.serving_quantity);
  if (sq && sq > 0) servings.push({ label: p.serving_size?.trim() || 'serving', amount: r2(sq) });
  const name = (p.product_name || p.product_name_en || p.generic_name || '').trim();
  if (!name || !p.code) return null;
  return {
    source: 'open_food_facts',
    source_ref: p.code,
    name,
    name_ar: p.product_name_ar?.trim() || null,
    brand: p.brands?.split(',')[0]?.trim() || null,
    barcode: /^[0-9]{6,14}$/.test(p.code) ? p.code : null,
    category: p.categories_tags?.[0]?.replace(/^\w+:/, '') ?? null,
    base_amount: 100,
    base_unit: liquid ? 'ml' : 'g',
    calories: r2(kcal),
    protein_g: r2(protein ?? 0),
    carbs_g: r2(carbs ?? 0),
    fat_g: r2(fat ?? 0),
    fiber_g: num(n['fiber_100g']),
    sugar_g: num(n['sugars_100g']),
    sat_fat_g: num(n['saturated-fat_100g']),
    sodium_mg: sodiumMg == null ? null : r2(sodiumMg),
    servings,
    // Open Food Facts is crowd-sourced: shown as community data, not as verified.
    is_verified: false,
    is_estimated: estimated,
    notes,
  };
}

async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 12000);
  const outer = init.signal;
  outer?.addEventListener('abort', () => ctrl.abort());
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (res.status === 429) throw new FoodApiError('rate_limited');
    if (!res.ok) throw new FoodApiError('http_' + res.status);
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof FoodApiError) throw e;
    if (outer?.aborted) throw new FoodApiError('aborted');
    throw new FoodApiError('network');
  } finally {
    clearTimeout(timer);
  }
}

export class FoodApiError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export async function searchOpenFoodFacts(query: string, signal?: AbortSignal): Promise<NormalizedFood[]> {
  const params = new URLSearchParams({
    search_terms: query, search_simple: '1', action: 'process', json: '1', page_size: '24', fields: OFF_FIELDS,
  });
  if (isArabic(query)) params.set('lc', 'ar');
  const data = await fetchJson<{ products?: OffProduct[] }>(`${OFF_BASE}/cgi/search.pl?${params}`, { headers: OFF_HEADERS, signal });
  return (data.products ?? []).map(normalizeOffProduct).filter((f): f is NormalizedFood => f !== null);
}

export async function lookupOpenFoodFacts(barcode: string, signal?: AbortSignal): Promise<NormalizedFood | null> {
  const data = await fetchJson<{ status?: number; product?: OffProduct }>(
    `${OFF_BASE}/api/v2/product/${encodeURIComponent(barcode)}?fields=${OFF_FIELDS}`,
    { headers: OFF_HEADERS, signal },
  );
  if (data.status !== 1 || !data.product) return null;
  return normalizeOffProduct({ ...data.product, code: data.product.code ?? barcode });
}

/** USDA via the `food-search` Edge Function (API key stays on the server). */
async function searchUsdaViaBackend(body: { query?: string; barcode?: string; page?: number }): Promise<NormalizedFood[]> {
  if (!supabase) throw new FoodApiError('backend_unavailable');
  const { data, error } = await supabase.functions.invoke<{ foods: NormalizedFood[] }>('food-search', { body });
  if (error) throw new FoodApiError('backend_error');
  return data?.foods ?? [];
}

/**
 * Without a backend (local-only mode) the app falls back to api.data.gov's public DEMO_KEY,
 * which is published by USDA for exactly this purpose (rate-limited, not a secret).
 */
async function searchUsdaDemo(query: string, signal?: AbortSignal, barcode?: string): Promise<NormalizedFood[]> {
  const data = await fetchJson<{ foods?: UsdaFood[] }>('https://api.nal.usda.gov/fdc/v1/foods/search?api_key=DEMO_KEY', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildUsdaSearchBody(query, 1, 25, barcode)),
    signal,
  });
  const foods = (data.foods ?? []).map(normalizeUsdaFood).filter((f): f is NormalizedFood => f !== null);
  return barcode ? foods.filter((f) => f.barcode?.replace(/^0+/, '') === barcode.replace(/^0+/, '')) : rankUsda(foods, query);
}

async function searchUsda(query: string, signal?: AbortSignal): Promise<NormalizedFood[]> {
  if (supabase) {
    const session = (await supabase.auth.getSession()).data.session;
    if (session) return searchUsdaViaBackend({ query });
  }
  return searchUsdaDemo(query, signal);
}

export interface SearchOutcome {
  results: NormalizedFood[];
  failed: ('usda' | 'open_food_facts')[];
  translatedQuery: string | null;
}

/** Searches USDA and Open Food Facts in parallel. Partial failures still return the other source. */
export async function searchFoodDatabases(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
  const translated = translateArabicQuery(query);
  const usdaQuery = translated ?? query;
  const [usda, off] = await Promise.allSettled([
    isArabic(usdaQuery) ? Promise.resolve([]) : searchUsda(usdaQuery, signal),
    searchOpenFoodFacts(query, signal),
  ]);
  if (signal?.aborted) throw new FoodApiError('aborted');
  const failed: SearchOutcome['failed'] = [];
  const results: NormalizedFood[] = [];
  if (usda.status === 'fulfilled') results.push(...usda.value);
  else failed.push('usda');
  if (off.status === 'fulfilled') results.push(...off.value);
  else failed.push('open_food_facts');
  return { results, failed, translatedQuery: translated };
}

/** Barcode lookup: Open Food Facts first (best global coverage), then USDA branded foods. */
export async function lookupBarcode(barcode: string, signal?: AbortSignal): Promise<{ food: NormalizedFood | null; failed: string[] }> {
  const failed: string[] = [];
  try {
    const off = await lookupOpenFoodFacts(barcode, signal);
    if (off) return { food: off, failed };
  } catch {
    failed.push('open_food_facts');
  }
  try {
    let usda: NormalizedFood[];
    if (supabase && (await supabase.auth.getSession()).data.session) usda = await searchUsdaViaBackend({ barcode });
    else usda = await searchUsdaDemo('', signal, barcode);
    if (usda[0]) return { food: usda[0], failed };
  } catch {
    failed.push('usda');
  }
  return { food: null, failed };
}
