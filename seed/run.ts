// Seeds a hosted Supabase project. Usage: npm run seed   (reads .env.seed)
import { createClient } from '@supabase/supabase-js';
import { seed, type SeedTarget } from './seed.ts';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEED_PASSWORD, SEED_EMAIL_DOMAIN } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SEED_PASSWORD || SEED_PASSWORD.length < 10) {
  console.error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and SEED_PASSWORD (10+ characters) in .env.seed');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
  return data;
};

const existing = check(await db.from('departments').select('id').limit(1));
if (existing?.length) {
  console.error('This database already has data. Reset it first (npx supabase db reset --linked) to seed again.');
  process.exit(1);
}

const target: SeedTarget = {
  async createUser(u) {
    const created = await db.auth.admin.createUser({ email: u.email, password: SEED_PASSWORD, email_confirm: true });
    if (created.error) throw new Error(created.error.message);
    const { user } = created.data;
    check(await db.rpc('admin_provision_user', {
      p_actor: null, p_user: user.id, p_role: u.role, p_full_name: u.fullName, p_email: u.email,
      p_identifier: u.identifier, p_department: u.department, p_section: u.section, p_must_change: false,
    }));
    return user.id;
  },
  async insert(table, rows) {
    check(await db.from(table).insert(rows));
  },
};

console.log('Seeding demo data (this creates about 80 accounts)…');
const { users } = await seed(target, SEED_EMAIL_DOMAIN, { full: process.env.SEED_FULL === '1' });
console.log(`Done: ${users.length} accounts. All use the password in SEED_PASSWORD.`);
console.log(`Administrator: ${users[0]!.email}`);
console.log(`Teachers:      ${users.filter((u) => u.role === 'teacher').map((u) => u.email).join(', ')}`);
console.log('Students:      cse-a-01 … cse-a-30, cse-b-01 … cse-b-24, aiml-a-01 … aiml-a-20 (same domain)');
