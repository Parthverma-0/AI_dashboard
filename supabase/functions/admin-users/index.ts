// Deno entry point. SUPABASE_SERVICE_ROLE_KEY is injected by the platform and never reaches the browser.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleAdminRequest, RequestError, type AdminBackend } from '../_shared/adminUsers.ts';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
  return data;
};

const backend: AdminBackend = {
  async isActiveAdmin(id) {
    const row = check(await service.from('profiles').select('role,is_active').eq('id', id).maybeSingle());
    return row?.role === 'admin' && row.is_active === true;
  },
  async createAuthUser(email, password) {
    return check(await service.auth.admin.createUser({ email, password, email_confirm: true })).user!.id;
  },
  async deleteAuthUser(id) { check(await service.auth.admin.deleteUser(id)); },
  async setPassword(id, password) { check(await service.auth.admin.updateUserById(id, { password })); },
  async setBanned(id, banned) { check(await service.auth.admin.updateUserById(id, { ban_duration: banned ? '876000h' : 'none' })); },
  async rpc(fn, args) { check(await service.rpc(fn, args)); },
  async updateProfile(id, patch) { check(await service.from('profiles').update(patch).eq('id', id)); },
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
    const { data } = await service.auth.getUser(token);
    return json(await handleAdminRequest(backend, data.user?.id ?? null, await request.json()));
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'The request could not be completed' }, 500);
  }
});
