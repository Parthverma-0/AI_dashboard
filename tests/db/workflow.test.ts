// The classroom demonstration (spec §15) against the real schema, plus access boundaries.
import { beforeAll, describe, expect, it } from 'vitest';
import { seededDb } from './harness.ts';

let ctx: Awaited<ReturnType<typeof seededDb>>;
let admin: string, teacher: string, other: string;
let a: string[], b: string[];
let classA: string, classB: string, arrays: string, linked: string;
let session: string, quiz: string;

beforeAll(async () => {
  ctx = await seededDb({ full: true });
  admin = await ctx.id('admin@demo.example.com');
  teacher = await ctx.id('teacher1@demo.example.com');
  other = await ctx.id('teacher2@demo.example.com');
  a = await ctx.students('CSE-A');
  b = await ctx.students('CSE-B');
  classA = await ctx.assignment(teacher, 'CSE-A');
  classB = await ctx.assignment(teacher, 'CSE-B');
  arrays = await ctx.moduleId('Arrays');
  linked = await ctx.moduleId('Linked Lists');
}, 120_000);

describe('session start', () => {
  it('lets only the assigned teacher start a session', async () => {
    await expect(ctx.db.rpc(other, 'start_session', { p_assignment: classA, p_module: arrays })).rejects.toThrow(/not assigned/);
    await expect(ctx.db.rpc(a[0]!, 'start_session', { p_assignment: classA, p_module: arrays })).rejects.toThrow(/not assigned/);
    session = await ctx.db.rpc(teacher, 'start_session', { p_assignment: classA, p_module: arrays });
    expect(session).toBeTruthy();
    await expect(ctx.db.rpc(teacher, 'start_session', { p_assignment: classA, p_module: arrays })).rejects.toThrow(/already live/);
  });

  it('reaches the class but not other classes', async () => {
    expect((await ctx.db.rpc(a[0]!, 'student_overview')).live_sessions).toHaveLength(1);
    expect((await ctx.db.rpc(b[0]!, 'student_overview')).live_sessions).toHaveLength(0);
    await expect(ctx.db.rpc(b[0]!, 'join_session', { p_session: session })).rejects.toThrow(/not available/);
    await expect(ctx.db.rpc(b[0]!, 'session_view', { p_session: session })).rejects.toThrow(/not found/);
    for (const s of a.slice(0, 29)) await ctx.db.rpc(s, 'join_session', { p_session: session });
    const view = await ctx.db.rpc(a[0]!, 'session_view', { p_session: session });
    expect(view.module).toBe('Arrays');
    expect(view.materials.length).toBeGreaterThan(1);
  });
});

describe('individualised quiz', () => {
  it('reports an insufficient bank instead of launching something uneven', async () => {
    await expect(ctx.db.rpc(teacher, 'launch_quiz', { p_session: session, p_title: 'x', p_easy: 1, p_medium: 0, p_hard: 9 }))
      .rejects.toThrow(/Not enough hard questions/);
  });

  it('assigns every student an equivalent, persistent paper', async () => {
    const launched = await ctx.db.rpc(teacher, 'launch_quiz', { p_session: session, p_title: 'Arrays check', p_easy: 2, p_medium: 2, p_hard: 1 });
    quiz = launched.activity_id;
    const shape = await ctx.db.sql(
      `select student_id, count(*)::int as n, sum(marks)::float as marks, count(distinct question_id)::int as distinct_questions
       from session_questions where activity_id = $1 group by student_id`, [quiz]);
    expect(shape).toHaveLength(30);
    for (const row of shape) expect(row).toMatchObject({ n: 5, marks: 9, distinct_questions: 5 });

    // The Arrays bank is large enough for 30 students, so nobody shares a variant.
    expect(launched.warnings).toEqual([]);
    const repeats = await ctx.db.sql(
      `select v.prompt from session_questions s join question_variants v on v.id = s.variant_id
       where s.activity_id = $1 group by v.prompt having count(*) > 1`, [quiz]);
    expect(repeats).toHaveLength(0);

    const first = await ctx.db.rpc(a[0]!, 'open_activity', { p_activity: quiz });
    const again = await ctx.db.rpc(a[0]!, 'open_activity', { p_activity: quiz });
    expect(again.questions).toEqual(first.questions);
    expect(first.questions.every((q: any) => q.feedback === null)).toBe(true);
    expect(JSON.stringify(first)).not.toMatch(/correct_options/);
  });

  it('saves, grades and reveals feedback only after submission', async () => {
    const paper = await ctx.db.rpc(a[0]!, 'open_activity', { p_activity: quiz });
    for (const q of paper.questions) {
      const [key] = await ctx.db.sql<{ correct_options: number[]; accepted_answers: string[] }>(
        `select k.correct_options, k.accepted_answers from session_questions sq join question_keys k on k.variant_id = sq.variant_id where sq.id = $1`, [q.id]);
      await ctx.db.rpc(a[0]!, 'save_answer', { p_session_question: q.id, p_selected: key!.correct_options, p_text: key!.accepted_answers[0] ?? '' });
    }
    await ctx.db.rpc(a[0]!, 'submit_activity', { p_activity: quiz });
    await ctx.db.rpc(a[0]!, 'submit_activity', { p_activity: quiz }); // a network retry is harmless
    const done = await ctx.db.rpc(a[0]!, 'open_activity', { p_activity: quiz });
    expect(Number(done.score)).toBe(9);
    expect(done.questions.every((q: any) => q.feedback.is_correct)).toBe(true);
    await expect(ctx.db.rpc(a[0]!, 'save_answer', { p_session_question: paper.questions[0].id, p_selected: [], p_text: '' }))
      .rejects.toThrow(/already submitted/);
  });

  it('stops one student touching another student’s paper', async () => {
    const paper = await ctx.db.rpc(a[1]!, 'open_activity', { p_activity: quiz });
    await expect(ctx.db.rpc(a[2]!, 'save_answer', { p_session_question: paper.questions[0].id, p_selected: [], p_text: 'x' }))
      .rejects.toThrow(/not found/);
    for (const table of ['question_keys', 'question_variants', 'coding_test_cases', 'student_answers', 'session_questions', 'activity_participants']) {
      expect(await ctx.db.as(a[2]!, `select * from public.${table}`), table).toHaveLength(0);
    }
    expect(await ctx.db.as(a[2]!, 'select * from public.profiles where role = $1', ['student'])).toHaveLength(1);
  });

  it('respects pause', async () => {
    const paper = await ctx.db.rpc(a[1]!, 'open_activity', { p_activity: quiz });
    await ctx.db.rpc(teacher, 'set_activity_status', { p_activity: quiz, p_status: 'paused' });
    await expect(ctx.db.rpc(a[1]!, 'save_answer', { p_session_question: paper.questions[0].id, p_selected: [], p_text: 'x' })).rejects.toThrow(/paused/);
    // Locked means unreadable, not just unwritable.
    expect((await ctx.db.rpc(a[1]!, 'open_activity', { p_activity: quiz })).questions).toEqual([]);
    await ctx.db.rpc(teacher, 'set_activity_status', { p_activity: quiz, p_status: 'active' });
    await ctx.db.rpc(a[1]!, 'save_answer', { p_session_question: paper.questions[0].id, p_selected: [], p_text: 'x' });
  });
});

describe('focus signal', () => {
  it('counts changes once, notifies the teacher and can be switched off', async () => {
    const s = a[3]!;
    await ctx.db.rpc(s, 'record_focus_event', { p_session: session, p_focused: false });
    await ctx.db.rpc(s, 'record_focus_event', { p_session: session, p_focused: false }); // duplicate
    await ctx.db.rpc(s, 'record_focus_event', { p_session: session, p_focused: true });
    const monitor = await ctx.db.rpc(teacher, 'live_monitor', { p_session: session });
    expect(monitor.students.find((x: any) => x.id === s).focus_changes).toBe(1);
    const notes = await ctx.db.as<{ title: string }>(teacher, `select title from notifications where type = 'focus'`);
    expect(notes).toHaveLength(1);

    await ctx.db.rpc(teacher, 'set_focus_monitoring', { p_session: session, p_enabled: false });
    await ctx.db.rpc(s, 'record_focus_event', { p_session: session, p_focused: false });
    const after = await ctx.db.rpc(teacher, 'live_monitor', { p_session: session });
    expect(after.students.find((x: any) => x.id === s).focus_changes).toBe(1);
  });
});

describe('teacher observation', () => {
  it('shows which slide or question each student is on, and only to the teacher', async () => {
    const view = await ctx.db.rpc(a[4]!, 'session_view', { p_session: session });
    const row = async () => (await ctx.db.rpc(teacher, 'live_monitor', { p_session: session })).students.find((x: any) => x.id === a[4]);
    await ctx.db.rpc(a[4]!, 'report_position', { p_session: session, p_material: view.materials[1].id });
    expect((await row()).slide).toBe(`2. ${view.materials[1].title}`);
    await ctx.db.rpc(a[4]!, 'report_position', { p_session: session, p_question: 3 });
    expect(await row()).toMatchObject({ slide: null, question: 3 });
    expect((await row()).answers).toHaveLength(5);
    await expect(ctx.db.rpc(b[0]!, 'report_position', { p_session: session, p_question: 1 })).rejects.toThrow(/not available/);
    await expect(ctx.db.rpc(a[4]!, 'live_monitor', { p_session: session })).rejects.toThrow(/not found/);
    await expect(ctx.db.rpc(a[4]!, 'complete_module', { p_session: session })).rejects.toThrow(/not found/);
  });
});

describe('coding exercise', () => {
  it('grades hidden tests on the server and records the submission', async () => {
    await ctx.db.rpc(teacher, 'set_activity_status', { p_activity: quiz, p_status: 'ended' });
    const [problem] = await ctx.db.sql<{ id: string }>(`select id from coding_problems where title = 'Sum of an array'`);
    const activity = await ctx.db.rpc(teacher, 'launch_coding', { p_session: session, p_problem: problem!.id });
    const view = await ctx.db.rpc(a[0]!, 'get_coding_problem', { p_problem: problem!.id, p_activity: activity });
    const hidden = view.tests.filter((t: any) => t.hidden);
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden.every((t: any) => t.expected === null)).toBe(true);

    const solve = (stdin: string) => String(stdin.split('\n')[1]!.split(' ').reduce((x, y) => x + Number(y), 0)) + '\n';
    const outputs = view.tests.map((t: any) => ({ test_id: t.id, output: solve(t.stdin), error: null }));
    const good = await ctx.db.rpc(a[0]!, 'submit_code', { p_problem: problem!.id, p_activity: activity, p_language: 'python', p_source: 'print(1)', p_outputs: outputs });
    expect(good).toMatchObject({ passed: 4, total: 4 });
    const bad = await ctx.db.rpc(a[1]!, 'submit_code', { p_problem: problem!.id, p_activity: activity, p_language: 'javascript', p_source: 'x', p_outputs: [] });
    expect(bad.passed).toBe(0);
    expect(await ctx.db.as(a[1]!, 'select * from coding_submissions')).toHaveLength(1);
    expect(await ctx.db.as(admin, 'select * from coding_submissions')).toHaveLength(0);

    const work = await ctx.db.rpc(teacher, 'student_work', { p_activity: activity, p_student: a[0] });
    expect(work.submissions[0].source).toBe('print(1)');
    await expect(ctx.db.rpc(other, 'student_work', { p_activity: activity, p_student: a[0] })).rejects.toThrow(/not found/);
  });
});

describe('progress is independent per class', () => {
  it('completes a module in CSE-A without touching CSE-B', async () => {
    await ctx.db.rpc(teacher, 'complete_module', { p_session: session });
    await ctx.db.rpc(teacher, 'set_session_module', { p_session: session, p_module: linked });
    expect((await ctx.db.rpc(a[5]!, 'session_view', { p_session: session })).module).toBe('Linked Lists');

    const status = async (assignment: string) => {
      const d = await ctx.db.rpc(teacher, 'assignment_detail', { p_assignment: assignment });
      return d.units[0].modules.map((m: any) => m.status);
    };
    expect(await status(classA)).toEqual(['pending', 'completed', 'in_progress', 'pending', 'pending']);
    expect(await status(classB)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
    await expect(ctx.db.rpc(other, 'assignment_detail', { p_assignment: classA })).rejects.toThrow(/not found/);
  });

  it('auto-grades saved work when the session ends', async () => {
    await ctx.db.rpc(teacher, 'end_session', { p_session: session });
    const open = await ctx.db.sql(`select 1 from activities where session_id = $1 and status <> 'ended'`, [session]);
    expect(open).toHaveLength(0);
    const [p] = await ctx.db.sql<{ status: string }>(`select status from activity_participants where activity_id = $1 and student_id = $2`, [quiz, a[1]]);
    expect(p!.status).toBe('submitted');
    await expect(ctx.db.rpc(a[0]!, 'join_session', { p_session: session })).rejects.toThrow(/ended/);
    const analytics = await ctx.db.rpc(teacher, 'teacher_analytics', { p_assignment: classA });
    expect(analytics.activities).toHaveLength(2);
    expect((await ctx.db.rpc(teacher, 'activity_report', { p_activity: quiz })).questions.length).toBeGreaterThan(0);
  });
});

describe('administrator', () => {
  it('sees college-wide aggregates', async () => {
    const o = await ctx.db.rpc(admin, 'admin_overview');
    expect(o.students).toBe(74);
    expect(o.teachers).toBe(3);
    expect(o.completed_modules).toBe(1);
    expect(o.recent_sessions).toHaveLength(1);
    const page = await ctx.db.rpc(admin, 'admin_students', { p_limit: 10 });
    expect(page.total).toBe(74);
    expect(page.rows).toHaveLength(10);
    expect((await ctx.db.rpc(admin, 'admin_teachers')).length).toBe(3);
    expect((await ctx.db.rpc(admin, 'admin_sections')).length).toBe(3);
    expect((await ctx.db.rpc(admin, 'admin_student_progress', { p_student: a[0] })).sessions_attended).toBe(1);
  });

  it('is closed to everyone else, and roles cannot be escalated', async () => {
    for (const user of [teacher, a[0]!]) {
      await expect(ctx.db.rpc(user, 'admin_overview')).rejects.toThrow(/access/);
      await expect(ctx.db.as(user, `insert into departments (code, name) values ('ZZ', 'Z')`)).rejects.toThrow(/row-level security/);
      await ctx.db.as(user, `update profiles set role = 'admin' where id = $1`, [user]);
      const [row] = await ctx.db.sql<{ role: string }>('select role from profiles where id = $1', [user]);
      expect(row!.role).not.toBe('admin');
    }
    await expect(ctx.db.rpc(a[0]!, 'admin_provision_user', {
      p_actor: null, p_user: a[0], p_role: 'admin', p_full_name: 'x', p_email: 'x@y.z', p_identifier: 'x', p_department: null,
    })).rejects.toThrow(/permission denied/);
    await expect(ctx.db.as(admin, `update profiles set role = 'admin' where id = $1`, [a[0]])).rejects.toThrow(/role cannot be changed/);
    await expect(ctx.db.rpc(null, 'get_me')).rejects.toThrow(/permission denied/);
  });

  it('records administrative changes and locks out deactivated accounts', async () => {
    await ctx.db.as(admin, 'update profiles set is_active = false where id = $1', [b[0]]);
    await expect(ctx.db.rpc(b[0]!, 'student_overview')).rejects.toThrow(/access/);
    expect(await ctx.db.as(b[0]!, 'select * from subjects')).toHaveLength(0);
    const logs = await ctx.db.as(admin, `select * from audit_logs where action = 'update' and entity = 'profiles'`);
    expect(logs.length).toBeGreaterThan(0);
  });
});

describe('realtime topics', () => {
  const canRead = async (user: string, topic: string) =>
    (await ctx.db.as(user, 'select 1 from realtime.messages where topic = $1 limit 1', [topic], topic)).length > 0;

  it('scopes each channel', async () => {
    expect(await canRead(a[0]!, `session:${session}`)).toBe(true);
    expect(await canRead(b[1]!, `session:${session}`)).toBe(false);
    expect(await canRead(a[0]!, `session:${session}:teacher`)).toBe(false);
    expect(await canRead(teacher, `session:${session}:teacher`)).toBe(true);
    expect(await canRead(other, `session:${session}:teacher`)).toBe(false);
    expect(await canRead(a[0]!, `user:${teacher}`)).toBe(false);
    const payloads = await ctx.db.sql(`select 1 from realtime.messages where payload <> '{}'::jsonb`);
    expect(payloads).toHaveLength(0);
  });
});

describe('placement', () => {
  it('runs a timed mock assessment and reports topic strengths', async () => {
    const home = await ctx.db.rpc(a[0]!, 'placement_home');
    const assessment = home.tracks.find((t: any) => t.name === 'General aptitude').assessments[0];
    const attempt = await ctx.db.rpc(a[0]!, 'start_assessment', { p_assessment: assessment.id });
    expect(await ctx.db.rpc(a[0]!, 'start_assessment', { p_assessment: assessment.id })).toBe(attempt);
    const paper = await ctx.db.rpc(a[0]!, 'get_attempt', { p_attempt: attempt });
    expect(paper.questions).toHaveLength(8);
    await ctx.db.rpc(a[0]!, 'save_placement_answer', { p_question: paper.questions[0].id, p_selected: [0], p_text: '' });
    await expect(ctx.db.rpc(a[1]!, 'get_attempt', { p_attempt: attempt })).rejects.toThrow(/not found/);
    await ctx.db.rpc(a[0]!, 'submit_attempt', { p_attempt: attempt });
    expect((await ctx.db.rpc(a[0]!, 'get_attempt', { p_attempt: attempt })).submitted).toBe(true);
    expect((await ctx.db.rpc(a[0]!, 'placement_home')).topics.length).toBeGreaterThan(0);
    const practice = await ctx.db.rpc(a[0]!, 'start_practice', { p_category: 'technical', p_count: 3 });
    expect((await ctx.db.rpc(a[0]!, 'get_attempt', { p_attempt: practice })).questions).toHaveLength(3);
    expect((await ctx.db.rpc(a[0]!, 'coding_list')).length).toBeGreaterThan(5);
  });
});

describe('remaining read models', () => {
  it('execute for their roles', async () => {
    expect((await ctx.db.rpc(a[0]!, 'get_me')).section).toBe('CSE-A');
    const overview = await ctx.db.rpc(a[0]!, 'student_overview');
    expect(overview.subjects.find((s: any) => s.code === 'CS301').completed_modules).toBe(1);
    const subject = overview.subjects[0].id;
    expect((await ctx.db.rpc(a[0]!, 'student_subject', { p_subject: subject })).units.length).toBeGreaterThan(0);
    await ctx.db.rpc(a[0]!, 'mark_module', { p_module: arrays });
    expect((await ctx.db.rpc(teacher, 'teacher_classes')).length).toBe(3);
    expect((await ctx.db.rpc(teacher, 'teacher_sessions')).length).toBe(1);
    expect((await ctx.db.rpc(teacher, 'session_report', { p_session: session })).activities).toHaveLength(2);
    expect((await ctx.db.rpc(teacher, 'question_pool', { p_session: session })).students).toBe(30);
    await ctx.db.rpc(a[0]!, 'complete_password_change');
  });
});

describe('default classroom demo data', () => {
  it('gives the demo teacher one class, two Java modules and enough questions for everyone', async () => {
    const demo = await seededDb();
    const t = await demo.id('teacher1@demo.example.com');
    const classes = await demo.db.rpc(t, 'teacher_classes');
    expect(classes.map((c: any) => `${c.section} ${c.code}`)).toEqual(['CSE-A CS302']);
    for (const title of ['Classes and Objects', 'Polymorphism']) {
      const s = await demo.db.rpc(t, 'start_session', { p_assignment: classes[0].assignment_id, p_module: await demo.moduleId(title) });
      const launched = await demo.db.rpc(t, 'launch_quiz', { p_session: s, p_title: title, p_easy: 2, p_medium: 2, p_hard: 1 });
      const repeated = await demo.db.sql(
        `select v.prompt from session_questions s join question_variants v on v.id = s.variant_id
         where s.activity_id = $1 group by v.prompt having count(*) > 1`, [launched.activity_id]);
      expect(repeated, `${title}: students sharing a question`).toEqual([]);
      // Asking for more than can be kept different is refused, not quietly shared.
      await demo.db.rpc(t, 'set_activity_status', { p_activity: launched.activity_id, p_status: 'ended' });
      await expect(demo.db.rpc(t, 'launch_quiz', { p_session: s, p_title: title, p_easy: 3, p_medium: 0, p_hard: 0 }))
        .rejects.toThrow(/no two students/);
      await demo.db.rpc(t, 'end_session', { p_session: s });
    }
  }, 120_000);
});
