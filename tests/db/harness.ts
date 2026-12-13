// Runs the real migrations in PGlite with the minimum of Supabase's surface stubbed
// (auth, realtime, storage, roles), so RLS and functions behave as they do hosted.
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { seed, type SeedTarget, type SeedUser } from '../../seed/seed.ts';

const STUBS = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text unique);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema realtime;
create table realtime.messages (id bigint generated always as identity, topic text, event text, payload jsonb, private boolean);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
  language sql security definer as $$ insert into realtime.messages (topic, event, payload, private) values (topic, event, payload, private) $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema public, auth, realtime, storage to anon, authenticated, service_role;
grant select on realtime.messages to authenticated;
`;

const migrationsDir = new URL('../../supabase/migrations/', import.meta.url);

export class TestDb {
  private queue: Promise<unknown> = Promise.resolve();
  private constructor(readonly pg: PGlite) {}

  static async create(): Promise<TestDb> {
    const pg = new PGlite();
    await pg.exec(STUBS);
    for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
      try {
        await pg.exec(readFileSync(new URL(file, migrationsDir), 'utf8'));
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      }
    }
    return new TestDb(pg);
  }

  /** PGlite has one connection, so role switches must not interleave. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Superuser query, for setup and assertions. */
  sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
    return this.exclusive(async () => (await this.pg.query<T>(query, params)).rows);
  }

  /** Query as a signed-in user (or anonymous when userId is null). */
  as<T = Record<string, unknown>>(userId: string | null, query: string, params: unknown[] = [], topic = ''): Promise<T[]> {
    return this.exclusive(async () => {
      await this.pg.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('realtime.topic', $2, false)`, [userId ?? '', topic]);
      await this.pg.exec(`set role ${userId ? 'authenticated' : 'anon'}`);
      try {
        return (await this.pg.query<T>(query, params)).rows;
      } finally {
        await this.pg.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`);
      }
    });
  }

  /** Calls a public function with named arguments, as PostgREST does. */
  async rpc<T = any>(userId: string | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!/^[a-z_]+$/.test(fn)) throw new Error('bad function name');
    const names = Object.keys(args);
    const list = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
    const values = names.map((n) => {
      const v = args[n];
      // Arrays of objects are JSON documents; arrays of numbers are SQL arrays.
      return Array.isArray(v) && v.some((x) => typeof x === 'object') ? JSON.stringify(v) : v;
    });
    const rows = await this.as<{ r: T }>(userId, `select public.${fn}(${list}) as r`, values);
    return rows[0]?.r as T;
  }

  async createUser(user: SeedUser, mustChange = false): Promise<string> {
    const id = randomUUID();
    await this.sql('insert into auth.users (id, email) values ($1, $2)', [id, user.email]);
    await this.sql('select public.admin_provision_user(null, $1, $2, $3, $4, $5, $6, $7, $8)',
      [id, user.role, user.fullName, user.email, user.identifier, user.department, user.section, mustChange]);
    return id;
  }

  async insert(table: string, rows: Record<string, unknown>[]): Promise<void> {
    for (const row of rows) {
      const cols = Object.keys(row);
      await this.sql(`insert into public.${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
    }
  }

  seedTarget(): SeedTarget {
    return { createUser: (u) => this.createUser(u), insert: (t, r) => this.insert(t, r) };
  }
}

export async function seededDb(options: { full?: boolean } = {}) {
  const db = await TestDb.create();
  const info = await seed(db.seedTarget(), undefined, options);
  const id = async (email: string) => (await db.sql<{ id: string }>('select id from profiles where email = $1', [email]))[0]!.id;
  const students = async (label: string) =>
    (await db.sql<{ id: string }>(
      `select id from profiles where role = 'student' and email like $1 order by email`, [`${label.toLowerCase()}-%`])).map((r) => r.id);
  const assignment = async (teacherId: string, label: string) =>
    (await db.sql<{ id: string }>('select id from teacher_assignments where teacher_id = $1 and section_id = $2',
      [teacherId, info.sections[label as keyof typeof info.sections]]))[0]!.id;
  const moduleId = async (title: string) => (await db.sql<{ id: string }>('select id from modules where title = $1', [title]))[0]!.id;
  return { db, info, id, students, assignment, moduleId };
}
