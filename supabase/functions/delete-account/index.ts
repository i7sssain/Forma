// Supabase Edge Function: permanently deletes the calling user's account, their private
// progress photos and (via ON DELETE CASCADE) every row they own.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: cors });
  const uid = userData.user.id;

  // Remove photo files first (storage objects are not covered by the database cascade).
  for (;;) {
    const { data: files } = await admin.storage.from('progress-photos').list(uid, { limit: 100 });
    if (!files || files.length === 0) break;
    await admin.storage.from('progress-photos').remove(files.map((f) => `${uid}/${f.name}`));
    if (files.length < 100) break;
  }
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: cors });
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
});
