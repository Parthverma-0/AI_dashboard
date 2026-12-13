// Classroom load test against a seeded project (hosted or the local gateway).
// It starts a real session for CSE-A, so run it on a demo or staging project only.
//   LOAD_USERS=30 npm run load        (reads .env.seed)
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_ANON_KEY, SEED_PASSWORD, SEED_EMAIL_DOMAIN = 'demo.example.com' } = process.env;
const USERS = Math.min(Number(process.env.LOAD_USERS ?? 10), 30);
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SEED_PASSWORD) {
  console.error('Set SUPABASE_URL, SUPABASE_ANON_KEY and SEED_PASSWORD');
  process.exit(1);
}

const timings = new Map<string, number[]>();
let failures = 0;

async function call<T = any>(client: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const start = performance.now();
  const { data, error } = await client.rpc(fn, args);
  timings.set(fn, [...(timings.get(fn) ?? []), performance.now() - start]);
  if (error) { failures++; throw new Error(`${fn}: ${error.message}`); }
  return data as T;
}

async function signIn(email: string) {
  const client = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: `${email}@${SEED_EMAIL_DOMAIN}`, password: SEED_PASSWORD! });
  if (error) throw new Error(`${email}: ${error.message}`);
  return client;
}

const teacher = await signIn('teacher1');
const classes = await call<any[]>(teacher, 'teacher_classes');
const csa = classes.find((c) => c.section === 'CSE-A');
const detail = await call(teacher, 'assignment_detail', { p_assignment: csa.assignment_id });
const first = detail.units[0].modules[0];
if (csa.live_session_id) await call(teacher, 'end_session', { p_session: csa.live_session_id });
const session = await call<string>(teacher, 'start_session', { p_assignment: csa.assignment_id, p_module: first.id });

console.log(`Signing in ${USERS} students…`);
const students: SupabaseClient[] = [];
// Staggered: hosted auth rate-limits bursts from one IP address.
for (let i = 1; i <= USERS; i++) {
  students.push(await signIn(`cse-a-${String(i).padStart(2, '0')}`));
  await new Promise((r) => setTimeout(r, 250));
}

await Promise.all(students.map((s) => call(s, 'join_session', { p_session: session })));
const { activity_id } = await call(teacher, 'launch_quiz', { p_session: session, p_title: 'Load test', p_easy: 2, p_medium: 2, p_hard: 1 });

const results = await Promise.allSettled(students.map(async (s) => {
  const paper = await call(s, 'open_activity', { p_activity: activity_id });
  for (const q of paper.questions) {
    await call(s, 'save_answer', { p_session_question: q.id, p_selected: q.options.length ? [q.options[0].key] : [], p_text: q.options.length ? '' : '1' });
    await call(s, 'heartbeat', { p_session: session });
  }
  await call(s, 'submit_activity', { p_activity: activity_id });
}));

const monitor = await call(teacher, 'live_monitor', { p_session: session });
await call(teacher, 'end_session', { p_session: session });

const pct = (list: number[], p: number) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))]!.toFixed(0);
console.table([...timings].map(([fn, list]) => ({ function: fn, calls: list.length, p50_ms: pct(list, 0.5), p95_ms: pct(list, 0.95), max_ms: pct(list, 1) })));
for (const r of results) if (r.status === 'rejected') console.error(r.reason.message);
console.log(`Submitted: ${monitor.activity.submitted}/${USERS}. Failed calls: ${failures}.`);
process.exit(failures || monitor.activity.submitted !== USERS ? 1 : 0);
