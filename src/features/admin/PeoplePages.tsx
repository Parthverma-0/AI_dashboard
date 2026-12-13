import { Download, Plus, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable } from '../../components/DataTable';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Modal, PageHeader, ProgressBar, Query } from '../../components/ui';
import { parseCsv } from '../../lib/csv';
import { percentText } from '../../lib/format';
import { adminUsers } from '../../services/adminApi';
import { rpc, table, useCommand, usePagedRpc, useRpc } from '../../services/api';
import { CrudSection, options, RecordForm, useTable, type FieldSpec } from './Crud';

interface Section { id: string; label: string; semester: number; year_label: string; department_id: string; students: number }
interface Student { id: string; full_name: string; email: string; is_active: boolean; roll_no: string; department_id: string; department: string; section_id: string | null; section: string | null; semester: number | null }
interface Teacher {
  id: string; full_name: string; email: string; is_active: boolean; employee_id: string; department_id: string; department: string;
  assignments: { id: string; section: string; subject: string; sessions: number; completed_modules: number; total_modules: number; avg_percent: number | null }[];
}
interface Credential { email: string; password: string }

const sectionName = (s: Section) => `${s.label} · Semester ${s.semester} (${s.year_label})`;

function downloadCsv(name: string, rows: string[][]) {
  // Prefix formula characters so spreadsheet programs treat values as text.
  const cell = (v: string) => `"${v.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

function Credentials({ items, onClose }: { items: Credential[]; onClose: () => void }) {
  return (
    <Modal title="Temporary passwords" onClose={onClose}>
      <p className="mb-3 text-muted">Shown once. Share each password privately; the user must change it at first sign-in.</p>
      <div className="max-h-64 overflow-y-auto rounded-md border border-line">
        {items.map((c) => <div key={c.email} className="flex justify-between gap-3 border-b border-line px-3 py-1.5 last:border-0"><span>{c.email}</span><code>{c.password}</code></div>)}
      </div>
      <Button className="mt-3" onClick={() => downloadCsv('temporary-passwords.csv', [['email', 'temporary_password'], ...items.map((c) => [c.email, c.password])])}>
        <Download className="size-4" /> Download CSV
      </Button>
    </Modal>
  );
}

function AccountActions({ user, onCredentials }: { user: { id: string; email: string; full_name: string; is_active: boolean }; onCredentials: (c: Credential[]) => void }) {
  const toggle = useCommand<void>(() => adminUsers({ action: 'set_active', user_id: user.id, active: !user.is_active }));
  const reset = useCommand<void, { password: string }>(() => adminUsers({ action: 'reset_password', user_id: user.id }),
    (r) => onCredentials([{ email: user.email, password: r.password }]));
  const error = toggle.error ?? reset.error;
  return (
    <>
      <Button size="sm" variant="ghost" busy={reset.isPending} onClick={() => { if (confirm(`Reset the password for ${user.full_name}?`)) reset.mutate(); }}>Reset password</Button>
      <Button size="sm" variant="ghost" busy={toggle.isPending} onClick={() => { if (!user.is_active || confirm(`Deactivate ${user.full_name}? They will lose access.`)) toggle.mutate(); }}>
        {user.is_active ? 'Deactivate' : 'Activate'}
      </Button>
      {error && <span role="alert" className="text-xs text-bad">{error.message}</span>}
    </>
  );
}

export function StudentsPage() {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [section, setSection] = useState('');
  const [sort, setSort] = useState('roll_no');
  const [page, setPage] = useState(0);
  const size = 25;
  useEffect(() => { const t = setTimeout(() => { setTerm(search); setPage(0); }, 300); return () => clearTimeout(t); }, [search]);

  const query = usePagedRpc<{ total: number; rows: Student[] }>('admin_students', { p_search: term, p_section: section || null, p_limit: size, p_offset: page * size, p_sort: sort });
  const sections = useRpc<Section[]>('admin_sections');
  const departments = useTable('departments', 'code');
  const [modal, setModal] = useState<'add' | 'import' | null>(null);
  const [editing, setEditing] = useState<Student | null>(null);
  const [viewing, setViewing] = useState<Student | null>(null);
  const [credentials, setCredentials] = useState<Credential[] | null>(null);

  const fields: FieldSpec[] = [
    { name: 'full_name', label: 'Full name', required: true },
    { name: 'identifier', label: 'Student ID', required: true },
    { name: 'department_id', label: 'Department', type: 'select', required: true, options: options(departments.data, (d) => d.name) },
    { name: 'section_id', label: 'Class and section', type: 'select', options: options(sections.data, sectionName), hint: 'Subjects come from the class. Year follows the semester.' },
  ];
  const create = useCommand<Record<string, any>, Credential>((v) => adminUsers({ action: 'create', user: { ...v, role: 'student' } }),
    (r) => { setModal(null); setCredentials([r]); });
  const update = useCommand<Record<string, any>>(async (v) => {
    await table.update('profiles', { id: editing!.id }, { full_name: v.full_name });
    await table.update('student_profiles', { user_id: editing!.id }, { roll_no: v.identifier, department_id: v.department_id });
    if ((v.section_id ?? null) !== editing!.section_id) await rpc('admin_set_enrollment', { p_student: editing!.id, p_section: v.section_id });
  }, () => setEditing(null));

  return (
    <>
      <PageHeader title="Students" actions={<>
        <Button onClick={() => setModal('import')}><Upload className="size-4" /> Import CSV</Button>
        <Button variant="primary" onClick={() => { create.reset(); setModal('add'); }}><Plus className="size-4" /> Add student</Button>
      </>} />
      <Card flush>
        <div className="flex flex-wrap gap-2 border-b border-line p-3">
          <input className="input w-64" placeholder="Search name, ID or email" aria-label="Search students" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input w-64" aria-label="Filter by section" value={section} onChange={(e) => { setSection(e.target.value); setPage(0); }}>
            <option value="">All sections</option>
            {sections.data?.map((s) => <option key={s.id} value={s.id}>{sectionName(s)}</option>)}
          </select>
          <select className="input w-40" aria-label="Sort students" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="roll_no">Sort by ID</option><option value="name">Sort by name</option>
          </select>
        </div>
        <Query query={query}>
          {(d) => (
            <>
              {/* Server-side paging keeps this fast with thousands of students. */}
              <DataTable rows={d.rows} rowKey={(s) => s.id} pageSize={size} empty="No students found" emptyHint="Add a student or import a CSV file."
                columns={[
                  { header: 'Student ID', cell: (s) => s.roll_no },
                  { header: 'Name', cell: (s) => <><span className="block font-medium">{s.full_name}</span><span className="text-xs text-muted">{s.email}</span></> },
                  { header: 'Department', cell: (s) => s.department },
                  { header: 'Section', cell: (s) => (s.section ? `${s.section} · Sem ${s.semester}` : <Badge tone="warn">Unassigned</Badge>) },
                  { header: 'Account', cell: (s) => <Badge tone={s.is_active ? 'good' : 'neutral'}>{s.is_active ? 'Active' : 'Inactive'}</Badge> },
                  { header: '', cell: (s) => <span className="flex flex-wrap justify-end gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setViewing(s)}>Progress</Button>
                    <Button size="sm" variant="ghost" onClick={() => { update.reset(); setEditing(s); }}>Edit</Button>
                    <AccountActions user={s} onCredentials={setCredentials} />
                  </span> },
                ]} />
              <div className="flex items-center justify-end gap-3 border-t border-line px-3 py-2 text-xs text-muted">
                <span>{d.total} student(s)</span>
                <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <span>Page {page + 1} of {Math.max(1, Math.ceil(d.total / size))}</span>
                <Button size="sm" disabled={(page + 1) * size >= d.total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </>
          )}
        </Query>
      </Card>

      {modal === 'add' && (
        <Modal title="Add student" onClose={() => setModal(null)}>
          <RecordForm fields={[fields[0]!, { name: 'email', label: 'College email', required: true }, ...fields.slice(1)]}
            onSubmit={(v) => create.mutate(v)} busy={create.isPending} error={create.error} submitLabel="Create account" />
        </Modal>
      )}
      {editing && (
        <Modal title={`Edit ${editing.full_name}`} onClose={() => setEditing(null)}>
          <RecordForm fields={fields} initial={{ ...editing, identifier: editing.roll_no }} onSubmit={(v) => update.mutate(v)} busy={update.isPending} error={update.error} />
        </Modal>
      )}
      {modal === 'import' && sections.data && departments.data && (
        <ImportStudents sections={sections.data} departments={departments.data} onClose={() => setModal(null)} onCredentials={setCredentials} />
      )}
      {viewing && <StudentProgress student={viewing} onClose={() => setViewing(null)} />}
      {credentials && <Credentials items={credentials} onClose={() => setCredentials(null)} />}
    </>
  );
}

function StudentProgress({ student, onClose }: { student: Student; onClose: () => void }) {
  const query = useRpc<{ sessions_attended: number; coding_solved: number; placement_attempts: number; subjects: { subject: string; assigned: number; submitted: number; percent: number | null }[] }>(
    'admin_student_progress', { p_student: student.id });
  return (
    <Modal title={`${student.full_name}: academic progress`} onClose={onClose}>
      <Query query={query}>
        {(d) => (
          <>
            <p className="mb-3 text-muted">{d.sessions_attended} sessions attended · {d.coding_solved} coding problems solved · {d.placement_attempts} placement tests. Individual answers are visible only to the student's teachers.</p>
            <DataTable rows={d.subjects} rowKey={(s) => s.subject} empty="No assessments yet"
              columns={[
                { header: 'Subject', cell: (s) => s.subject },
                { header: 'Submitted', align: 'right', cell: (s) => `${s.submitted}/${s.assigned}` },
                { header: 'Score', align: 'right', cell: (s) => percentText(s.percent) },
              ]} />
          </>
        )}
      </Query>
    </Modal>
  );
}

const TEMPLATE = [['full_name', 'email', 'student_id', 'department', 'semester', 'section'], ['Sample Student', 'sample.student@college.example', 'CSEA31', 'CSE', '3', 'CSE-A']];

function ImportStudents({ sections, departments, onClose, onCredentials }:
  { sections: Section[]; departments: any[]; onClose: () => void; onCredentials: (c: Credential[]) => void }) {
  const [rows, setRows] = useState<{ line: number; user: Record<string, unknown>; error: string | null }[] | null>(null);
  const [failed, setFailed] = useState<{ email: string; error: string }[]>([]);
  const [readError, setReadError] = useState<unknown>(null);
  const [progress, setProgress] = useState(0);

  const read = async (file: File | undefined) => {
    setReadError(null); setRows(null); setFailed([]);
    if (!file) return;
    if (file.size > 2_000_000) return setReadError(new Error('The file is larger than 2 MB. Split it into smaller files.'));
    const records = parseCsv(await file.text());
    if (!records.length) return setReadError(new Error('The file has no data rows.'));
    const missing = TEMPLATE[0]!.filter((h) => !(h in records[0]!));
    if (missing.length) return setReadError(new Error(`Missing column(s): ${missing.join(', ')}`));
    const seen = new Set<string>();
    setRows(records.map((r, i) => {
      const department = departments.find((d) => d.code.toLowerCase() === r.department!.toLowerCase());
      const section = sections.find((s) => s.label.toLowerCase() === r.section!.toLowerCase() && String(s.semester) === r.semester);
      const email = r.email!.toLowerCase();
      const error = !r.full_name ? 'Name is empty' : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? 'Invalid email'
        : !r.student_id ? 'Student ID is empty' : seen.has(email) ? 'Duplicate email in file' : !department ? `Unknown department "${r.department}"`
          : !section ? `No section "${r.section}" in semester ${r.semester}` : null;
      seen.add(email);
      return { line: i + 2, error, user: { role: 'student', full_name: r.full_name, email, identifier: r.student_id, department_id: department?.id, section_id: section?.id } };
    }));
  };

  const valid = rows?.filter((r) => !r.error) ?? [];
  const run = useCommand<void, { created: Credential[]; failed: { email: string; error: string }[] }>(async () => {
    const created: Credential[] = [], problems: { email: string; error: string }[] = [];
    for (let i = 0; i < valid.length; i += 50) {
      try {
        const result = await adminUsers<{ created: Credential[]; failed: typeof problems }>({ action: 'import', users: valid.slice(i, i + 50).map((r) => r.user) });
        created.push(...result.created); problems.push(...result.failed);
      } catch (error) {
        if (!created.length) throw error;
        problems.push({ email: 'Remaining rows', error: (error as Error).message });
        break;
      }
      setProgress(Math.min(valid.length, i + 50));
    }
    return { created, failed: problems };
  }, (r) => { setFailed(r.failed); setRows(null); if (r.created.length) onCredentials(r.created); });

  return (
    <Modal title="Import students from CSV" onClose={onClose} wide>
      <p className="mb-3 text-muted">Columns: {TEMPLATE[0]!.join(', ')}. <button type="button" className="underline" onClick={() => downloadCsv('students-template.csv', TEMPLATE)}>Download template</button></p>
      <Field label="CSV file"><input type="file" accept=".csv,text/csv" className="input" onChange={(e) => void read(e.target.files?.[0])} /></Field>
      <div className="mt-3 space-y-3">
        <ErrorNote error={readError ?? run.error} />
        {rows && (
          <>
            <p>{valid.length} row(s) ready, {rows.length - valid.length} with problems.</p>
            {rows.some((r) => r.error) && <ul className="max-h-40 overflow-y-auto text-bad">{rows.filter((r) => r.error).map((r) => <li key={r.line}>Line {r.line}: {r.error}</li>)}</ul>}
            <Button variant="primary" disabled={!valid.length} busy={run.isPending} onClick={() => run.mutate()}>
              {run.isPending ? `Creating ${progress}/${valid.length}` : `Import ${valid.length} student(s)`}
            </Button>
          </>
        )}
        {run.data && <p role="status">{run.data.created.length} account(s) created.</p>}
        {failed.length > 0 && <ul className="max-h-40 overflow-y-auto text-bad">{failed.map((f) => <li key={f.email}>{f.email}: {f.error}</li>)}</ul>}
      </div>
    </Modal>
  );
}

export function TeachersPage() {
  const [search, setSearch] = useState('');
  const query = useRpc<Teacher[]>('admin_teachers', { p_search: '' });
  const sections = useRpc<Section[]>('admin_sections');
  const departments = useTable('departments', 'code');
  const subjects = useTable('subjects', 'code');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Teacher | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<Credential[] | null>(null);

  const fields: FieldSpec[] = [
    { name: 'full_name', label: 'Full name', required: true },
    { name: 'identifier', label: 'Employee ID', required: true },
    { name: 'department_id', label: 'Department', type: 'select', required: true, options: options(departments.data, (d) => d.name) },
  ];
  const create = useCommand<Record<string, any>, Credential>((v) => adminUsers({ action: 'create', user: { ...v, role: 'teacher' } }),
    (r) => { setAdding(false); setCredentials([r]); });
  const update = useCommand<Record<string, any>>(async (v) => {
    await table.update('profiles', { id: editing!.id }, { full_name: v.full_name });
    await table.update('teacher_profiles', { user_id: editing!.id }, { employee_id: v.identifier, department_id: v.department_id });
  }, () => setEditing(null));
  const viewed = query.data?.find((t) => t.id === viewing);

  return (
    <>
      <PageHeader title="Teachers" actions={<Button variant="primary" onClick={() => { create.reset(); setAdding(true); }}><Plus className="size-4" /> Add teacher</Button>} />
      <Card flush className="mb-4">
        <div className="border-b border-line p-3"><input className="input w-64" placeholder="Search name or employee ID" aria-label="Search teachers" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Query query={query}>
          {(rows) => (
            <DataTable rows={rows.filter((t) => `${t.full_name} ${t.employee_id}`.toLowerCase().includes(search.toLowerCase()))} rowKey={(t) => t.id} empty="No teachers yet"
              columns={[
                { header: 'Employee ID', value: (t) => t.employee_id, cell: (t) => t.employee_id },
                { header: 'Name', value: (t) => t.full_name, cell: (t) => <><span className="block font-medium">{t.full_name}</span><span className="text-xs text-muted">{t.email}</span></> },
                { header: 'Department', value: (t) => t.department, cell: (t) => t.department },
                { header: 'Classes', align: 'right', value: (t) => t.assignments.length, cell: (t) => t.assignments.length },
                { header: 'Sessions held', align: 'right', value: (t) => t.assignments.reduce((n, a) => n + a.sessions, 0), cell: (t) => t.assignments.reduce((n, a) => n + a.sessions, 0) },
                { header: 'Account', cell: (t) => <Badge tone={t.is_active ? 'good' : 'neutral'}>{t.is_active ? 'Active' : 'Inactive'}</Badge> },
                { header: '', cell: (t) => <span className="flex flex-wrap justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setViewing(t.id)}>Performance</Button>
                  <Button size="sm" variant="ghost" onClick={() => { update.reset(); setEditing(t); }}>Edit</Button>
                  <AccountActions user={t} onCredentials={setCredentials} />
                </span> },
              ]} />
          )}
        </Query>
      </Card>

      <CrudSection title="Teaching assignments" tableName="teacher_assignments" empty="No assignments yet"
        fields={[
          { name: 'teacher_id', label: 'Teacher', type: 'select', required: true, options: options(query.data, (t) => `${t.full_name} (${t.employee_id})`) },
          { name: 'section_id', label: 'Class and section', type: 'select', required: true, options: options(sections.data, sectionName) },
          { name: 'subject_id', label: 'Subject', type: 'select', required: true, options: options(subjects.data, (s) => `${s.code} ${s.name}`), hint: 'Add the subject to the class under Academic structure too.' },
          { name: 'is_active', label: 'Active', type: 'checkbox', initial: true },
        ]}
        columns={[
          { header: 'Teacher', value: (r) => query.data?.find((t) => t.id === r.teacher_id)?.full_name, cell: (r) => query.data?.find((t) => t.id === r.teacher_id)?.full_name },
          { header: 'Class', value: (r) => sections.data?.find((s) => s.id === r.section_id)?.label, cell: (r) => sections.data?.find((s) => s.id === r.section_id)?.label },
          { header: 'Subject', value: (r) => subjects.data?.find((s) => s.id === r.subject_id)?.name, cell: (r) => subjects.data?.find((s) => s.id === r.subject_id)?.name },
          { header: 'State', cell: (r) => <Badge tone={r.is_active ? 'good' : 'neutral'}>{r.is_active ? 'Active' : 'Ended'}</Badge> },
        ]} />

      {adding && (
        <Modal title="Add teacher" onClose={() => setAdding(false)}>
          <RecordForm fields={[fields[0]!, { name: 'email', label: 'College email', required: true }, ...fields.slice(1)]}
            onSubmit={(v) => create.mutate(v)} busy={create.isPending} error={create.error} submitLabel="Create account" />
        </Modal>
      )}
      {editing && (
        <Modal title={`Edit ${editing.full_name}`} onClose={() => setEditing(null)}>
          <RecordForm fields={fields} initial={{ ...editing, identifier: editing.employee_id }} onSubmit={(v) => update.mutate(v)} busy={update.isPending} error={update.error} />
        </Modal>
      )}
      {viewed && (
        <Modal title={`${viewed.full_name}: teaching activity`} onClose={() => setViewing(null)} wide>
          {viewed.assignments.length ? (
            <DataTable rows={viewed.assignments} rowKey={(a) => a.id}
              columns={[
                { header: 'Class', cell: (a) => a.section },
                { header: 'Subject', cell: (a) => a.subject },
                { header: 'Sessions', align: 'right', cell: (a) => a.sessions },
                { header: 'Modules', cell: (a) => <ProgressBar done={a.completed_modules} total={a.total_modules} /> },
                { header: 'Average score', align: 'right', cell: (a) => percentText(a.avg_percent) },
              ]} />
          ) : <EmptyState title="No classes assigned" />}
        </Modal>
      )}
      {credentials && <Credentials items={credentials} onClose={() => setCredentials(null)} />}
    </>
  );
}
