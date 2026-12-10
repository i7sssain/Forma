// Supabase Edge Function: Forma's Claude connector (MCP over Streamable HTTP).
// Add it in Claude as a custom connector with the URL
//   https://<project-ref>.supabase.co/functions/v1/claude-mcp
// and the connector key made in Forma (Profile › Claude connector) as the API key.
//
// Deployed with verify_jwt = false (supabase/config.toml): Claude sends a Forma connector key, not a
// Supabase session. The key is checked here: only its SHA-256 is stored, revoked keys are refused, and
// every query below is filtered to the key owner's user_id.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { handleMcp, TOKEN_PATTERN, type ConnectorStore, type Query, type Row, type Table } from '../_shared/connector.ts';

const headers = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, ...extra } });

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Tables the connector may touch. Anything else is refused even if asked.
const TABLES = new Set<Table>([
  'food_entries', 'food_items', 'meals', 'nutrition_goals', 'user_profiles', 'water_entries',
  'body_measurements', 'workout_sessions', 'workout_exercises', 'workout_sets', 'exercise_library',
]);

function check(table: Table) {
  if (!TABLES.has(table)) throw new Error(`table not allowed: ${table}`);
}

/** A store that can only ever see or change one user's rows. */
function storeFor(admin: SupabaseClient, userId: string): ConnectorStore {
  return {
    async select(table: Table, q: Query = {}) {
      check(table);
      let query = admin.from(table).select(q.columns ?? '*').eq('user_id', userId).is('deleted_at', null);
      for (const [k, v] of Object.entries(q.eq ?? {})) query = v === null ? query.is(k, null) : query.eq(k, v);
      for (const [k, v] of Object.entries(q.gte ?? {})) query = query.gte(k, v);
      for (const [k, v] of Object.entries(q.lte ?? {})) query = query.lte(k, v);
      for (const [k, v] of Object.entries(q.lt ?? {})) query = query.lt(k, v);
      for (const [k, v] of Object.entries(q.in ?? {})) query = query.in(k, v);
      if (q.order) query = query.order(q.order.column, { ascending: q.order.ascending });
      query = query.limit(q.limit ?? 1000);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as Row[];
    },
    async exerciseLibrary() {
      const { data, error } = await admin
        .from('exercise_library')
        .select('id,user_id,name,name_ar,equipment,exercise_type,primary_muscle')
        .or(`user_id.is.null,user_id.eq.${userId}`)
        .is('deleted_at', null)
        .limit(5000);
      if (error) throw new Error(error.message);
      return (data ?? []) as Row[];
    },
    async insert(table: Table, rows: Row[]) {
      check(table);
      if (!rows.length) return;
      const { error } = await admin.from(table).insert(rows.map((r) => ({ ...r, user_id: userId })));
      if (error) throw new Error(error.message);
    },
    async update(table: Table, id: string, patch: Record<string, unknown>) {
      check(table);
      const { user_id: _ignored, ...safe } = patch;
      const { data, error } = await admin.from(table).update(safe).eq('id', id).eq('user_id', userId).is('deleted_at', null).select('id');
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
  };
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  // Stateless server: no server-to-client stream and no sessions to end.
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });

  const key = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  const unauthorized = () => json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Forma connector key missing, wrong or revoked. Make a new one in Forma › Profile › Claude connector.' } }, 401);
  if (!TOKEN_PATTERN.test(key)) return unauthorized();
  const { data: token } = await admin
    .from('connector_tokens')
    .select('id,user_id,timezone,last_used_at')
    .eq('token_hash', await sha256Hex(key))
    .is('revoked_at', null)
    .maybeSingle();
  if (!token) return unauthorized();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  if (!token.last_used_at || Date.now() - Date.parse(token.last_used_at) > 60_000) {
    await admin.from('connector_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', token.id);
  }

  let timeZone = 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: token.timezone || 'UTC' });
    timeZone = token.timezone || 'UTC';
  } catch {
    // unknown zone name: fall back to UTC
  }

  try {
    const result = await handleMcp(body, { store: storeFor(admin, token.user_id), timeZone, now: () => new Date(), uuid: () => crypto.randomUUID() });
    return result === null ? new Response(null, { status: 202, headers }) : json(result);
  } catch (e) {
    console.error('claude-mcp', e);
    return json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } }, 500);
  }
});
