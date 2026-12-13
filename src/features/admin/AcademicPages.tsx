import { useState } from 'react';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Modal, PageHeader, Tabs } from '../../components/ui';
import { formatDate } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { table, useCommand } from '../../services/api';
import { CrudSection, options, RecordForm, useTable, type FieldSpec } from './Crud';

const name = (rows: any[] | undefined, id: string, pick: (r: any) => string = (r) => r.name) => {
  const row = rows?.find((r) => r.id === id);
  return row ? pick(row) : '—';
};
const text = (key: string, header: string) => ({ header, value: (r: any) => r[key], cell: (r: any) => r[key] });

export function StructurePage() {
  const [tab, setTab] = useState<'departments' | 'years' | 'semesters' | 'classes' | 'sections' | 'subjects' | 'class_subjects'>('departments');
  const departments = useTable('departments', 'code');
  const years = useTable('academic_years', 'label');
  const semesters = useTable('semesters', 'number');
  const classes = useTable('classes', 'code');
  const subjects = useTable('subjects', 'code');

  const semesterLabel = (s: any) => `Semester ${s.number} (${name(years.data, s.academic_year_id, (y) => y.label)})`;
  const classLabel = (c: any) => `${c.code} · ${name(semesters.data, c.semester_id, semesterLabel)}`;
  const departmentOptions = options(departments.data, (d) => d.name);

  return (
    <>
      <PageHeader title="Academic structure" subtitle="Set up in order: department, year, semester, class, section, subject." />
      <Tabs value={tab} onChange={setTab} tabs={[['departments', 'Departments'], ['years', 'Academic years'], ['semesters', 'Semesters'], ['classes', 'Classes'], ['sections', 'Sections'], ['subjects', 'Subjects'], ['class_subjects', 'Class subjects']]} />

      {tab === 'departments' && <CrudSection title="Departments" tableName="departments" order="code"
        fields={[{ name: 'code', label: 'Code', required: true, hint: '2–12 capital letters or digits', parse: (v) => v.trim().toUpperCase() }, { name: 'name', label: 'Name', required: true }]}
        columns={[text('code', 'Code'), text('name', 'Name')]} />}

      {tab === 'years' && <CrudSection title="Academic years" tableName="academic_years" order="label"
        fields={[{ name: 'label', label: 'Label', required: true, hint: 'e.g. 2026-27' }, { name: 'starts_on', label: 'Starts', type: 'date', required: true }, { name: 'ends_on', label: 'Ends', type: 'date', required: true }, { name: 'is_current', label: 'Current year', type: 'checkbox' }]}
        columns={[text('label', 'Year'), { header: 'Starts', cell: (r) => formatDate(r.starts_on) }, { header: 'Ends', cell: (r) => formatDate(r.ends_on) }, { header: '', cell: (r) => r.is_current && <Badge tone="accent">Current</Badge> }]} />}

      {tab === 'semesters' && <CrudSection title="Semesters" tableName="semesters" order="number"
        fields={[{ name: 'academic_year_id', label: 'Academic year', type: 'select', required: true, options: options(years.data, (y) => y.label) }, { name: 'number', label: 'Semester number', type: 'number', required: true }]}
        columns={[{ header: 'Academic year', value: (r) => name(years.data, r.academic_year_id, (y) => y.label), cell: (r) => name(years.data, r.academic_year_id, (y) => y.label) }, text('number', 'Semester')]} />}

      {tab === 'classes' && <CrudSection title="Classes" tableName="classes" order="code"
        fields={[{ name: 'code', label: 'Class code', required: true, hint: 'e.g. CSE' }, { name: 'department_id', label: 'Department', type: 'select', required: true, options: departmentOptions }, { name: 'semester_id', label: 'Semester', type: 'select', required: true, options: options(semesters.data, semesterLabel) }]}
        columns={[text('code', 'Code'), { header: 'Department', cell: (r) => name(departments.data, r.department_id) }, { header: 'Semester', cell: (r) => name(semesters.data, r.semester_id, semesterLabel) }]} />}

      {tab === 'sections' && <CrudSection title="Sections" tableName="sections" order="name"
        fields={[{ name: 'class_id', label: 'Class', type: 'select', required: true, options: options(classes.data, classLabel) }, { name: 'name', label: 'Section', required: true, hint: 'e.g. A' }]}
        columns={[{ header: 'Class', value: (r) => name(classes.data, r.class_id, classLabel), cell: (r) => name(classes.data, r.class_id, classLabel) }, text('name', 'Section')]} />}

      {tab === 'subjects' && <CrudSection title="Subjects" tableName="subjects" order="code"
        fields={[{ name: 'code', label: 'Subject code', required: true }, { name: 'name', label: 'Name', required: true }, { name: 'department_id', label: 'Department', type: 'select', required: true, options: departmentOptions }, { name: 'semester_number', label: 'Semester number', type: 'number', required: true }]}
        columns={[text('code', 'Code'), text('name', 'Name'), { header: 'Department', cell: (r) => name(departments.data, r.department_id, (d) => d.code) }, text('semester_number', 'Semester')]} />}

      {tab === 'class_subjects' && <CrudSection title="Class subjects" tableName="class_subjects" order="class_id" keys={['class_id', 'subject_id']} editable={false}
        fields={[{ name: 'class_id', label: 'Class', type: 'select', required: true, options: options(classes.data, classLabel) }, { name: 'subject_id', label: 'Subject', type: 'select', required: true, options: options(subjects.data, (s) => `${s.code} ${s.name}`) }]}
        columns={[{ header: 'Class', value: (r) => name(classes.data, r.class_id, classLabel), cell: (r) => name(classes.data, r.class_id, classLabel) }, { header: 'Subject', value: (r) => name(subjects.data, r.subject_id), cell: (r) => name(subjects.data, r.subject_id) }]} />}
    </>
  );
}

/** Subject → unit → module picker shared by curriculum and question screens. */
function useCurriculum() {
  const [subjectId, setSubject] = useState('');
  const [unitId, setUnit] = useState('');
  const [moduleId, setModule] = useState('');
  const subjects = useTable('subjects', 'code');
  const units = useTable('units', 'position', { subject_id: subjectId }, !!subjectId);
  const modules = useTable('modules', 'position', { unit_id: unitId }, !!unitId);
  const picker = (
    <Card className="mb-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Subject">
          <select className="input" value={subjectId} onChange={(e) => { setSubject(e.target.value); setUnit(''); setModule(''); }}>
            <option value="">Select a subject</option>
            {subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
          </select>
        </Field>
        <Field label="Unit">
          <select className="input" value={unitId} disabled={!subjectId} onChange={(e) => { setUnit(e.target.value); setModule(''); }}>
            <option value="">Select a unit</option>
            {units.data?.map((u) => <option key={u.id} value={u.id}>{u.position}. {u.title}</option>)}
          </select>
        </Field>
        <Field label="Module">
          <select className="input" value={moduleId} disabled={!unitId} onChange={(e) => setModule(e.target.value)}>
            <option value="">Select a module</option>
            {modules.data?.map((m) => <option key={m.id} value={m.id}>{m.position}. {m.title}</option>)}
          </select>
        </Field>
      </div>
    </Card>
  );
  return { subjectId, unitId, moduleId, picker };
}

const position: FieldSpec = { name: 'position', label: 'Order', type: 'number', required: true, initial: 1 };

export function CurriculumPage() {
  const { subjectId, unitId, moduleId, picker } = useCurriculum();
  const [uploading, setUploading] = useState<any>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const upload = useCommand<File>(async (file) => {
    if (file.size > 10_485_760) throw new Error('Files must be 10 MB or smaller');
    const path = `${uploading.module_id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
    const { error } = await supabase.storage.from('materials').upload(path, file);
    if (error) throw new Error(error.message);
    await table.update('learning_materials', { id: uploading.id }, { file_path: path });
  }, () => setUploading(null));

  return (
    <>
      <PageHeader title="Curriculum" subtitle="Subject → unit → module → learning material." />
      {picker}
      {!subjectId && <Card><EmptyState title="Choose a subject to manage its units" /></Card>}
      <div className="space-y-4">
        {subjectId && <CrudSection key={subjectId} title="Units" tableName="units" order="position" filters={{ subject_id: subjectId }} fixed={{ subject_id: subjectId }} searchable={false}
          fields={[position, { name: 'title', label: 'Title', required: true }]} columns={[text('position', 'Order'), text('title', 'Title')]} />}
        {unitId && <CrudSection key={unitId} title="Modules" tableName="modules" order="position" filters={{ unit_id: unitId }} fixed={{ unit_id: unitId }} searchable={false}
          fields={[position, { name: 'title', label: 'Title', required: true }, { name: 'summary', label: 'Summary' }]} columns={[text('position', 'Order'), text('title', 'Title'), text('summary', 'Summary')]} />}
        {moduleId && <CrudSection key={moduleId} title="Learning material" tableName="learning_materials" order="position" filters={{ module_id: moduleId }} fixed={{ module_id: moduleId }} searchable={false}
          fields={[position, { name: 'title', label: 'Title', required: true }, { name: 'body_md', label: 'Content (Markdown)', type: 'textarea' }]}
          columns={[text('position', 'Order'), text('title', 'Title'), { header: 'Attachment', cell: (r) => r.file_path ? <Badge>Attached</Badge> : '—' }]}
          rowActions={(r) => <Button size="sm" variant="ghost" onClick={() => { setUploadError(null); upload.reset(); setUploading(r); }}>Attach file</Button>} />}
      </div>
      {uploading && (
        <Modal title={`Attach a file to ${uploading.title}`} onClose={() => setUploading(null)}>
          <Field label="PDF, PNG, JPEG, WebP or text, up to 10 MB">
            <input type="file" className="input" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" disabled={upload.isPending}
              onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
          </Field>
          <div className="mt-2"><ErrorNote error={uploadError ?? upload.error} />{upload.isPending && <p role="status">Uploading…</p>}</div>
        </Modal>
      )}
    </>
  );
}

const CATEGORIES: [string, string][] = [['aptitude', 'Aptitude'], ['logical', 'Logical reasoning'], ['quantitative', 'Quantitative'], ['technical', 'Technical']];
const LEVELS: [string, string][] = [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']];

export function QuestionsPage() {
  const { subjectId, moduleId, picker } = useCurriculum();
  const [mode, setMode] = useState<'course' | 'placement'>('course');
  const [bankId, setBank] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const banks = useTable('question_banks', 'name');
  const shown = banks.data?.filter((b) => b.kind === mode && (mode === 'placement' || b.subject_id === subjectId)) ?? [];
  const bank = shown.find((b) => b.id === bankId) ?? shown[0];
  const ready = bank && (mode === 'placement' || moduleId);
  const filters: Record<string, string> = bank ? (mode === 'course' ? { bank_id: bank.id, module_id: moduleId } : { bank_id: bank.id }) : {};

  return (
    <>
      <PageHeader title="Question banks" subtitle="A question is one idea; add several variants so students receive different versions." />
      <Tabs value={mode} onChange={(v) => { setMode(v); setSelected(null); setBank(''); }} tabs={[['course', 'Course questions'], ['placement', 'Placement questions']]} />
      {mode === 'course' && picker}
      <div className="space-y-4">
        <CrudSection key={`${mode}:${subjectId}`} title="Banks" tableName="question_banks" order="name"
          filters={mode === 'course' && subjectId ? { kind: mode, subject_id: subjectId } : { kind: mode }} fixed={{ kind: mode }} searchable={false}
          fields={[{ name: 'name', label: 'Name', required: true }, mode === 'course'
            ? { name: 'subject_id', label: 'Subject', type: 'select', required: true, options: subjectId ? [[subjectId, 'Selected subject']] : [], initial: subjectId, hint: 'Choose the subject above first.' }
            : { name: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES }]}
          columns={[text('name', 'Name')]}
          rowActions={(r) => <Button size="sm" variant={bank?.id === r.id ? 'secondary' : 'ghost'} onClick={() => { setBank(r.id); setSelected(null); }}>Use</Button>} />
        {ready ? (
          <CrudSection key={`${bank.id}:${moduleId}`} title={`Questions in ${bank.name}`} tableName="questions" filters={filters} fixed={filters}
            fields={[
              { name: 'type', label: 'Type', type: 'select', required: true, options: [['mcq', 'Multiple choice'], ['msq', 'Multiple select'], ['short', 'Short answer']] },
              { name: 'difficulty', label: 'Difficulty', type: 'select', required: true, options: LEVELS },
              { name: 'topic', label: 'Topic' },
              { name: 'is_active', label: 'Active', type: 'checkbox', initial: true },
            ]}
            columns={[text('topic', 'Topic'), text('type', 'Type'), text('difficulty', 'Difficulty'), { header: 'State', cell: (r) => <Badge tone={r.is_active ? 'good' : 'neutral'}>{r.is_active ? 'Active' : 'Off'}</Badge> }]}
            rowActions={(r) => <Button size="sm" variant="ghost" onClick={() => setSelected(r)}>Variants</Button>} />
        ) : <Card><EmptyState title={mode === 'course' ? 'Choose a subject and module, and create a bank for the subject' : 'Create a bank to add questions'} /></Card>}
        {selected && ready && <Variants question={selected} />}
      </div>
    </>
  );
}

function Variants({ question }: { question: any }) {
  const variants = useTable('question_variants', 'created_at', { question_id: question.id });
  const [editing, setEditing] = useState<any>(null);
  const remove = useCommand<string>((id) => table.remove('question_variants', { id }));
  const open = async (variant: any) => {
    const keys = variant ? await table.list('question_keys', 'variant_id', { variant_id: variant.id }) : [];
    setEditing({ variant, key: keys[0] });
  };
  const short = question.type === 'short';
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  const save = useCommand<Record<string, any>>(async (v) => {
    const options = short ? [] : lines(v.options);
    const accepted = short ? lines(v.answers) : [];
    const correct = short ? [] : String(v.answers).split(',').map((n) => Number(n.trim()) - 1);
    if (short && !accepted.length) throw new Error('Add at least one accepted answer');
    if (!short && options.length < 2) throw new Error('Add at least two options');
    if (!short && correct.some((n) => !Number.isInteger(n) || n < 0 || n >= options.length)) throw new Error('Correct option numbers must match the options');
    if (question.type === 'mcq' && correct.length !== 1) throw new Error('A multiple-choice question has exactly one correct option');
    const row = { prompt: v.prompt, options };
    let id = editing.variant?.id;
    if (id) await table.update('question_variants', { id }, row);
    else id = (await table.insert('question_variants', { ...row, question_id: question.id })).id;
    const answer = { correct_options: correct, accepted_answers: accepted, explanation: v.explanation };
    if (editing.key) await table.update('question_keys', { variant_id: id }, answer);
    else await table.insert('question_keys', { ...answer, variant_id: id });
  }, () => setEditing(null));

  return (
    <Card title={`Variants of this ${question.type.toUpperCase()} question`} flush actions={<Button size="sm" onClick={() => { save.reset(); void open(null); }}>Add variant</Button>}>
      <div className="px-4"><ErrorNote error={remove.error} /></div>
      {!variants.data?.length ? <EmptyState title="No variants yet">A question is only used once it has at least one variant with an answer.</EmptyState> : (
        <ul className="divide-y divide-line">
          {variants.data.map((v) => (
            <li key={v.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
              <span><span className="block">{v.prompt}</span><span className="text-xs text-muted">{v.options.join(' · ')}</span></span>
              <span className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => { save.reset(); void open(v); }}>Edit</Button>
                <Button size="sm" variant="ghost" className="text-bad" onClick={() => { if (confirm('Delete this variant?')) remove.mutate(v.id); }}>Delete</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Modal title={editing.variant ? 'Edit variant' : 'Add variant'} onClose={() => setEditing(null)}>
          <RecordForm busy={save.isPending} error={save.error} onSubmit={(v) => save.mutate(v)}
            initial={{
              prompt: editing.variant?.prompt, options: editing.variant?.options.join('\n'), explanation: editing.key?.explanation,
              answers: short ? editing.key?.accepted_answers.join('\n') : editing.key?.correct_options.map((n: number) => n + 1).join(', '),
            }}
            fields={[
              { name: 'prompt', label: 'Question text', type: 'textarea', required: true },
              ...(short ? [{ name: 'answers', label: 'Accepted answers, one per line', type: 'textarea' as const, required: true }] : [
                { name: 'options', label: 'Options, one per line', type: 'textarea' as const, required: true },
                { name: 'answers', label: question.type === 'mcq' ? 'Number of the correct option' : 'Numbers of the correct options, comma separated', required: true },
              ]),
              { name: 'explanation', label: 'Explanation' },
            ]} />
        </Modal>
      )}
    </Card>
  );
}
