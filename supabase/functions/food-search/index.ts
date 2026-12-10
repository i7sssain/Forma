// Supabase Edge Function: proxies USDA FoodData Central so the API key never ships in the app.
// Deploy:  supabase secrets set USDA_API_KEY=your-key && supabase functions deploy food-search
// Request: POST { "query": "chicken breast", "page": 1 }  or  { "barcode": "012345678905" }
import { buildUsdaSearchBody, normalizeUsdaFood, rankUsda, type UsdaFood } from '../_shared/usda.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // USDA's shared DEMO_KEY works without sign-up but is rate limited (about 30 searches an hour);
  // set a free personal key for normal use.
  const apiKey = Deno.env.get('USDA_API_KEY') || 'DEMO_KEY';

  let payload: { query?: string; page?: number; barcode?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  const query = (payload.query ?? '').toString().trim().slice(0, 120);
  const barcode = payload.barcode && /^[0-9]{6,14}$/.test(payload.barcode) ? payload.barcode : undefined;
  const page = Math.min(Math.max(Number(payload.page) || 1, 1), 20);
  if (!query && !barcode) return json({ error: 'query_required' }, 400);

  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildUsdaSearchBody(query, page, 25, barcode)),
  });
  if (res.status === 429) return json({ error: 'rate_limited' }, 429);
  if (!res.ok) return json({ error: 'upstream_error', status: res.status }, 502);
  const data = (await res.json()) as { foods?: UsdaFood[]; totalHits?: number };
  let foods = (data.foods ?? []).map(normalizeUsdaFood).filter((f) => f !== null);
  if (barcode) foods = foods.filter((f) => f.barcode && f.barcode.replace(/^0+/, '') === barcode.replace(/^0+/, ''));
  else foods = rankUsda(foods, query);
  return json({ foods, totalHits: data.totalHits ?? foods.length });
});
