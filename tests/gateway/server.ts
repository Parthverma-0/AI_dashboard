// LOCAL TESTING ONLY. A small stand-in for the parts of Supabase the app calls,
// backed by PGlite with the real migrations, RLS and seed data. It has no real
// authentication security and no websocket Realtime (the app falls back to polling).
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { handleAdminRequest, RequestError, type AdminBackend } from '../../supabase/functions/_shared/adminUsers.ts';
import { seededDb } from '../db/harness.ts';

const PORT = Number(process.env.GATEWAY_PORT ?? 54321);
export const LOCAL_PASSWORD = 'local-demo-password';

const { db } = await seededDb();
const passwords = new Map<string, string>(
  (await db.sql<{ id: string }>('select id from auth.users')).map((r) => [r.id, LOCAL_PASSWORD]));
const tokens = new Map<string, string>();
const banned = new Set<string>();

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function sessionFor(userId: string) {
  const [user] = await db.sql<{ email: string }>('select email from auth.users where id = $1', [userId]);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: userId, exp, role: 'authenticated', jti: randomUUID() })}.local`;
  const refresh = randomUUID();
  tokens.set(access, userId);
  tokens.set(refresh, userId);
  return { access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: userJson(userId, user!.email) };
}
const userJson = (id: string, email: string) => ({ id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });

const adminBackend: AdminBackend = {
  async isActiveAdmin(id) {
    return (await db.sql('select 1 from profiles where id = $1 and role = \'admin\' and is_active', [id])).length > 0;
  },
  async createAuthUser(email, password) {
    const id = randomUUID();
    await db.sql('insert into auth.users (id, email) values ($1, $2)', [id, email]);
    passwords.set(id, password);
    return id;
  },
  async deleteAuthUser(id) { await db.sql('delete from auth.users where id = $1', [id]); passwords.delete(id); },
  async setPassword(id, password) { passwords.set(id, password); },
  async setBanned(id, value) { if (value) banned.add(id); else banned.delete(id); },
  async rpc(fn, args) {
    const names = Object.keys(args);
    await db.sql(`select public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(', ')})`, Object.values(args));
  },
  async updateProfile(id, patch) {
    const names = Object.keys(patch);
    await db.sql(`update profiles set ${names.map((n, i) => `${ident(n)} = $${i + 2}`).join(', ')} where id = $1`, [id, ...Object.values(patch)]);
  },
};

function ident(name: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new RequestError('Bad identifier');
  return name;
}

function filtersFrom(url: URL, params: unknown[]) {
  const clauses: string[] = [];
  for (const [key, value] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(key)) continue;
    const [op, ...rest] = value.split('.');
    const raw = rest.join('.');
    if (op === 'eq') clauses.push(`${ident(key)} = $${params.push(raw)}`);
    else if (op === 'in') clauses.push(`${ident(key)} in (${raw.slice(1, -1).split(',').map((v) => `$${params.push(v.replace(/"/g, ''))}`).join(',')})`);
    else throw new RequestError('Unsupported filter');
  }
  return clauses.length ? `where ${clauses.join(' and ')}` : '';
}

async function rest(userId: string | null, method: string, url: URL, body: any) {
  const table = ident(url.pathname.split('/')[3]!);
  const params: unknown[] = [];
  let sql: string;
  if (method === 'GET') {
    const where = filtersFrom(url, params);
    const [column, direction] = (url.searchParams.get('order') ?? '').split('.');
    const order = column ? `order by ${ident(column)} ${direction === 'desc' ? 'desc' : 'asc'}` : '';
    const limit = Number(url.searchParams.get('limit') ?? 1000);
    sql = `select coalesce(json_agg(t), '[]') as r from (select * from public.${table} ${where} ${order} limit ${limit}) t`;
  } else if (method === 'POST') {
    const rows = Array.isArray(body) ? body : [body];
    const cols = Object.keys(rows[0]).map(ident);
    const values = rows.map((row) => `(${cols.map((c) => `$${params.push(row[c])}`).join(', ')})`).join(', ');
    sql = `with t as (insert into public.${table} (${cols.join(', ')}) values ${values} returning *) select coalesce(json_agg(t), '[]') as r from t`;
  } else if (method === 'PATCH') {
    const set = Object.keys(body).map((c) => `${ident(c)} = $${params.push(body[c])}`).join(', ');
    sql = `with t as (update public.${table} set ${set} ${filtersFrom(url, params)} returning *) select coalesce(json_agg(t), '[]') as r from t`;
    // Column-level grants (notifications.read_at) forbid RETURNING * only when nothing may be read.
  } else if (method === 'DELETE') {
    sql = `with t as (delete from public.${table} ${filtersFrom(url, params)} returning *) select coalesce(json_agg(t), '[]') as r from t`;
  } else throw new RequestError('Method not allowed', 405);
  const [row] = await db.as<{ r: unknown[] }>(userId, sql, params);
  return row!.r;
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  return text ? JSON.parse(text) : null;
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url!, `http://localhost:${PORT}`);
  const method = req.method!;
  const send = (status: number, body?: unknown) => {
    res.writeHead(status, {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*',
      'Content-Type': 'application/json',
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (method === 'OPTIONS') return send(204);

  const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
  const userId = tokens.get(token) ?? null;
  const body = method === 'GET' ? null : await readBody(req);
  const path = url.pathname;

  if (path === '/health') return send(200, { ok: true });
  if (path === '/auth/v1/token') {
    let id: string | undefined;
    if (url.searchParams.get('grant_type') === 'refresh_token') id = tokens.get(body.refresh_token);
    else {
      const [row] = await db.sql<{ id: string }>('select id from auth.users where email = $1', [String(body.email).toLowerCase()]);
      if (row && passwords.get(row.id) === body.password && !banned.has(row.id)) id = row.id;
    }
    return id ? send(200, await sessionFor(id)) : send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
  }
  if (path === '/auth/v1/logout') return send(204);
  if (path === '/auth/v1/recover') return send(200, {});
  if (path === '/auth/v1/user') {
    if (!userId) return send(401, { msg: 'Not signed in' });
    if (method === 'PUT' && body.password) passwords.set(userId, body.password);
    const [user] = await db.sql<{ email: string }>('select email from auth.users where id = $1', [userId]);
    return send(200, userJson(userId, user!.email));
  }
  if (path === '/functions/v1/admin-users') return send(200, await handleAdminRequest(adminBackend, userId, body));
  if (path.startsWith('/rest/v1/rpc/')) {
    const result = await db.rpc(userId, ident(path.split('/')[4]!), body ?? {});
    return send(200, result === '' ? null : result);
  }
  if (path.startsWith('/rest/v1/')) {
    // Notifications allow updating read_at only, without returning the row.
    if (method === 'PATCH' && path === '/rest/v1/notifications') {
      const params: unknown[] = [body.read_at];
      await db.as(userId, `update public.notifications set read_at = $1 ${filtersFrom(url, params)}`, params);
      return send(204);
    }
    const rows = await rest(userId, method, url, body);
    const single = req.headers.accept?.includes('vnd.pgrst.object');
    return send(method === 'POST' ? 201 : 200, single ? rows[0] : rows);
  }
  return send(404, { message: 'Not found' });
}

createServer((req, res) => {
  route(req, res).catch((error: Error & { status?: number; code?: string }) => {
    res.writeHead(error.status ?? 400, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: error.message, error: error.message, code: error.code }));
  });
}).listen(PORT, () => console.log(`Local test gateway on http://localhost:${PORT} (password for every seeded account: ${LOCAL_PASSWORD})`));
