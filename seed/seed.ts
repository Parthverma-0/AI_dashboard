// Target-independent seeding, so the same data is exercised by the database tests.
import { randomUUID } from 'node:crypto';
import { practiceProblems, subjects, type SeedProblem } from './curriculum.ts';
import { placementQuestions, type SeedQuestion } from './questions.ts';

export interface SeedUser {
  role: 'student' | 'teacher' | 'admin';
  fullName: string;
  email: string;
  identifier: string;
  department: string | null;
  section: string | null;
}

export interface SeedTarget {
  createUser(user: SeedUser): Promise<string>;
  insert(table: string, rows: Record<string, unknown>[]): Promise<void>;
}

export const SECTION_SIZES = { 'CSE-A': 30, 'CSE-B': 24, 'AIML-A': 20 } as const;

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Isha', 'Rohan', 'Sana', 'Arjun', 'Nisha', 'Dev', 'Tara', 'Irfan', 'Priya', 'Neel', 'Zoya', 'Kiran', 'Mira', 'Aditya', 'Leela', 'Yusuf', 'Anika'];
const LAST = ['Sharma', 'Iyer', 'Khan', 'Das', 'Menon', 'Gupta', 'Reddy', 'Bose', 'Joshi', 'Pillai', 'Verma'];

/**
 * By default seeds the focused classroom demo: each class studies one subject and
 * the demo teacher has exactly one class, so there is nothing to pick.
 * `full` seeds several subjects and classes per teacher (used by the database tests).
 */
export async function seed(target: SeedTarget, emailDomain = 'demo.example.com', { full = false } = {}) {
  const included = full ? subjects : subjects.filter((s) => s.code !== 'CS301');
  const dept = { CSE: randomUUID(), AIML: randomUUID() };
  await target.insert('departments', [
    { id: dept.CSE, code: 'CSE', name: 'Computer Science and Engineering' },
    { id: dept.AIML, code: 'AIML', name: 'Artificial Intelligence and Machine Learning' },
  ]);
  const year = randomUUID(), semester = randomUUID();
  await target.insert('academic_years', [{ id: year, label: '2026-27', starts_on: '2026-07-01', ends_on: '2027-06-30', is_current: true }]);
  await target.insert('semesters', [{ id: semester, academic_year_id: year, number: 3 }]);

  const classes = { CSE: randomUUID(), AIML: randomUUID() };
  await target.insert('classes', [
    { id: classes.CSE, department_id: dept.CSE, semester_id: semester, code: 'CSE' },
    { id: classes.AIML, department_id: dept.AIML, semester_id: semester, code: 'AIML' },
  ]);
  const sections = { 'CSE-A': randomUUID(), 'CSE-B': randomUUID(), 'AIML-A': randomUUID() };
  await target.insert('sections', [
    { id: sections['CSE-A'], class_id: classes.CSE, name: 'A' },
    { id: sections['CSE-B'], class_id: classes.CSE, name: 'B' },
    { id: sections['AIML-A'], class_id: classes.AIML, name: 'A' },
  ]);

  const subjectId: Record<string, string> = {};
  const courseProblems: { problem: SeedProblem; moduleId: string }[] = [];
  for (const subject of included) {
    subjectId[subject.code] = randomUUID();
    await target.insert('subjects', [{ id: subjectId[subject.code], department_id: dept[subject.department], code: subject.code, name: subject.name, semester_number: 3 }]);
    const bank = randomUUID();
    await target.insert('question_banks', [{ id: bank, name: `${subject.name} question bank`, kind: 'course', subject_id: subjectId[subject.code] }]);

    for (const [u, unit] of subject.units.entries()) {
      const unitId = randomUUID();
      await target.insert('units', [{ id: unitId, subject_id: subjectId[subject.code], position: u + 1, title: unit.title }]);
      for (const [m, mod] of unit.modules.entries()) {
        const moduleId = randomUUID();
        await target.insert('modules', [{ id: moduleId, unit_id: unitId, position: m + 1, title: mod.title, summary: mod.summary }]);
        await target.insert('learning_materials', mod.materials.map((x, i) => ({ module_id: moduleId, position: i + 1, title: x.title, body_md: x.body })));
        if (mod.questions) await insertQuestions(target, bank, moduleId, mod.questions);
        for (const problem of mod.problems ?? []) courseProblems.push({ problem, moduleId });
      }
    }
  }
  for (const { problem, moduleId } of courseProblems) await insertProblem(target, problem, moduleId);
  for (const problem of practiceProblems) await insertProblem(target, problem, null);

  await target.insert('class_subjects', [
    { class_id: classes.CSE, subject_id: subjectId.CS302 },
    { class_id: classes.AIML, subject_id: subjectId.AI301 },
    ...(full ? [{ class_id: classes.CSE, subject_id: subjectId.CS301 }, { class_id: classes.AIML, subject_id: subjectId.CS301 }] : []),
  ]);

  // People
  const users: { email: string; role: string; section: string | null }[] = [];
  const add = async (u: SeedUser) => {
    users.push({ email: u.email, role: u.role, section: u.section && Object.entries(sections).find(([, id]) => id === u.section)![0] });
    return target.createUser(u);
  };
  await add({ role: 'admin', fullName: 'College Administrator', email: `admin@${emailDomain}`, identifier: 'ADM001', department: null, section: null });

  const teacher = async (n: number, name: string, d: string) =>
    add({ role: 'teacher', fullName: name, email: `teacher${n}@${emailDomain}`, identifier: `EMP00${n}`, department: d, section: null });
  const t1 = await teacher(1, 'Prof. Ananya Rao', dept.CSE);
  const t2 = await teacher(2, 'Prof. Vikram Iyer', dept.CSE);
  const t3 = await teacher(3, 'Prof. Meera Nair', dept.AIML);

  const assign = (teacherId: string, code: string, labels: (keyof typeof sections)[]) =>
    labels.map((s) => ({ teacher_id: teacherId, section_id: sections[s], subject_id: subjectId[code] }));
  await target.insert('teacher_assignments', [
    ...(full
      ? [...assign(t1, 'CS301', ['CSE-A', 'CSE-B', 'AIML-A']), ...assign(t2, 'CS302', ['CSE-A', 'CSE-B'])]
      : [...assign(t1, 'CS302', ['CSE-A']), ...assign(t2, 'CS302', ['CSE-B'])]),
    ...assign(t3, 'AI301', ['AIML-A']),
  ]);

  let serial = 0;
  for (const [label, size] of Object.entries(SECTION_SIZES) as [keyof typeof SECTION_SIZES, number][]) {
    const slug = label.toLowerCase();
    for (let i = 1; i <= size; i++, serial++) {
      const n = String(i).padStart(2, '0');
      await add({
        role: 'student',
        fullName: `${FIRST[serial % FIRST.length]} ${LAST[serial % LAST.length]}`,
        email: `${slug}-${n}@${emailDomain}`,
        identifier: `${label.replace('-', '')}${n}`,
        department: label.startsWith('CSE') ? dept.CSE : dept.AIML,
        section: sections[label],
      });
    }
  }

  // Placement
  for (const [category, questions] of Object.entries(placementQuestions)) {
    const bank = randomUUID();
    await target.insert('question_banks', [{ id: bank, name: `Placement: ${category}`, kind: 'placement', category }]);
    await insertQuestions(target, bank, null, questions);
  }
  const general = randomUUID(), company = randomUUID(), interview = randomUUID();
  await target.insert('placement_tracks', [
    { id: general, name: 'General aptitude', company: null, guide_md: 'Mixed practice across aptitude, reasoning and core technical topics.' },
    { id: company, name: 'Product engineering track', company: 'Northwind Systems (sample)', guide_md: 'A sample company-style track: a short screening test followed by DSA practice. Replace with real track details for your recruiters.' },
    { id: interview, name: 'Interview preparation', company: null, guide_md: '### Before the interview\n- Prepare a 60-second introduction.\n- Be able to explain one project end to end.\n\n### During a coding round\n1. Restate the problem.\n2. Say your approach and its complexity before coding.\n3. Test with an edge case aloud.' },
  ]);
  await target.insert('placement_assessments', [
    { track_id: general, title: 'Mock assessment 1', duration_minutes: 15, aptitude_count: 2, logical_count: 2, quantitative_count: 2, technical_count: 2 },
    { track_id: company, title: 'Screening test', duration_minutes: 20, aptitude_count: 1, logical_count: 2, quantitative_count: 1, technical_count: 4 },
  ]);
  return { users, sections, subjects: subjectId };
}

async function insertQuestions(target: SeedTarget, bankId: string, moduleId: string | null, questions: SeedQuestion[]) {
  const qs: Record<string, unknown>[] = [], variants: Record<string, unknown>[] = [], keys: Record<string, unknown>[] = [];
  for (const q of questions) {
    const id = randomUUID();
    qs.push({ id, bank_id: bankId, module_id: moduleId, type: q.type, difficulty: q.difficulty, topic: q.topic });
    for (const v of q.variants) {
      const variantId = randomUUID();
      variants.push({ id: variantId, question_id: id, prompt: v.prompt, options: v.options ?? [] });
      keys.push({ variant_id: variantId, correct_options: v.correct ?? [], accepted_answers: v.accepted ?? [], explanation: v.explanation });
    }
  }
  await target.insert('questions', qs);
  await target.insert('question_variants', variants);
  await target.insert('question_keys', keys);
}

async function insertProblem(target: SeedTarget, p: SeedProblem, moduleId: string | null) {
  const id = randomUUID();
  await target.insert('coding_problems', [{
    id, title: p.title, statement_md: p.statement, difficulty: p.difficulty, category: p.category, topic: p.topic,
    module_id: moduleId, starter_javascript: p.javascript, starter_python: p.python,
  }]);
  await target.insert('coding_test_cases', p.tests.map((t, i) => ({ problem_id: id, position: i + 1, stdin: t.stdin, expected: t.expected, is_hidden: !!t.hidden })));
}
