import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    const { username, password } = await req.json();
    const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!/^[a-z0-9_]{3,24}$/.test(name) || typeof password !== 'string' || !password) {
      return reply({ error: 'Invalid login credentials' }, 401);
    }
    const url = Deno.env.get('SUPABASE_URL')!;
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: role, error: lookupError } = await admin.from('user_roles').select('user_id').ilike('username', name.replace(/[\%_]/g, '\$&')).maybeSingle();
    if (lookupError || !role) return reply({ error: 'Invalid login credentials' }, 401);
    const { data: user, error: userError } = await admin.auth.admin.getUserById(role.user_id);
    if (userError || !user.user?.email) return reply({ error: 'Invalid login credentials' }, 401);
    const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await auth.auth.signInWithPassword({ email: user.user.email, password });
    if (error || !data.session) return reply({ error: 'Invalid login credentials' }, 401);
    return reply({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  } catch { return reply({ error: 'Unable to sign in' }, 400); }
});
