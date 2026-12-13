import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BarSeries } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Badge, Button, Card, EmptyState, Field, PageHeader, Query, Stat, StatRow, StatusBadge } from '../../components/ui';
import { formatDateTime, percentText, ratio } from '../../lib/format';
import { useRpc } from '../../services/api';
import { ActivityReport } from './ActivityReport';
import type { AssignmentDetail, SessionSummary, TeacherClass } from './TeacherPages';

interface Analytics {
  activities: { id: string; session_id: string; title: string; kind: string; section: string; module: string; launched_at: string; students: number; submitted: number; avg_percent: number | null }[];
  students: { id: string; name: string; roll_no: string; assigned: number; submitted: number; percent: number | null }[];
  avg_percent: number | null;
  submission_rate: number | null;
}

const EMPTY = { assignment: '', unit: '', module: '', session: '', from: '', to: '' };

export function TeacherAnalytics() {
  const [f, setF] = useState(EMPTY);
  const classes = useRpc<TeacherClass[]>('teacher_classes');
  const sessions = useRpc<SessionSummary[]>('teacher_sessions');
  const detail = useRpc<AssignmentDetail>('assignment_detail', { p_assignment: f.assignment }, { enabled: !!f.assignment });
  const query = useRpc<Analytics>('teacher_analytics', {
    p_assignment: f.assignment || null, p_unit: f.unit || null, p_module: f.module || null,
    p_session: f.session || null, p_from: f.from || null, p_to: f.to || null,
  });
  const set = (patch: Partial<typeof EMPTY>) => setF((v) => ({ ...v, ...patch }));
  const unit = detail.data?.units.find((u) => u.id === f.unit);
  const chosen = classes.data?.find((c) => c.assignment_id === f.assignment);

  return (
    <>
      <PageHeader title="Analytics" actions={<Button onClick={() => setF(EMPTY)}>Clear filters</Button>} />
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Class and subject">
            <select className="input" value={f.assignment} onChange={(e) => set({ assignment: e.target.value, unit: '', module: '', session: '' })}>
              <option value="">All</option>
              {classes.data?.map((c) => <option key={c.assignment_id} value={c.assignment_id}>{c.section} · {c.code}</option>)}
            </select>
          </Field>
          <Field label="Unit">
            <select className="input" value={f.unit} disabled={!f.assignment} onChange={(e) => set({ unit: e.target.value, module: '' })}>
              <option value="">All</option>
              {detail.data?.units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
            </select>
          </Field>
          <Field label="Module">
            <select className="input" value={f.module} disabled={!unit} onChange={(e) => set({ module: e.target.value })}>
              <option value="">All</option>
              {unit?.modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </Field>
          <Field label="Session">
            <select className="input" value={f.session} onChange={(e) => set({ session: e.target.value })}>
              <option value="">All</option>
              {sessions.data?.filter((s) => !chosen || (s.section === chosen.section && s.subject === chosen.subject))
                .map((s) => <option key={s.id} value={s.id}>{formatDateTime(s.started_at)} · {s.section}</option>)}
            </select>
          </Field>
          <Field label="From"><input className="input" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} /></Field>
          <Field label="To"><input className="input" type="date" value={f.to} min={f.from} onChange={(e) => set({ to: e.target.value })} /></Field>
        </div>
      </Card>

      <Query query={query}>
        {(d) => (
          <>
            <StatRow>
              <Stat label="Activities" value={d.activities.length} />
              <Stat label="Submission rate" value={percentText(d.submission_rate)} />
              <Stat label="Average score" value={percentText(d.avg_percent)} />
              <Stat label="Students assessed" value={d.students.length} />
            </StatRow>
            <Card title="Average score per activity" className="mb-4">
              <BarSeries unit="%" max={100} emptyText="No submissions match these filters"
                data={d.activities.map((a, i) => ({ label: `${i + 1}. ${a.section}`, value: a.avg_percent }))} />
            </Card>
            <Card title="Activities" className="mb-4" flush>
              <DataTable rows={d.activities} rowKey={(a) => a.id} searchable pageSize={15} empty="No activities match these filters"
                columns={[
                  { header: 'Launched', value: (a) => a.launched_at, cell: (a) => formatDateTime(a.launched_at) },
                  { header: 'Class', value: (a) => a.section, cell: (a) => a.section },
                  { header: 'Module', value: (a) => a.module, cell: (a) => a.module },
                  { header: 'Activity', value: (a) => a.title, cell: (a) => <Link className="font-medium text-accent" to={`/teacher/sessions/${a.session_id}`}>{a.title}</Link> },
                  { header: 'Submitted', align: 'right', value: (a) => ratio(a.submitted, a.students), cell: (a) => `${a.submitted}/${a.students}` },
                  { header: 'Average', align: 'right', value: (a) => a.avg_percent, cell: (a) => percentText(a.avg_percent) },
                ]} />
            </Card>
            <Card title="Individual progress" flush>
              <DataTable rows={d.students} rowKey={(s) => s.id} searchable empty="No students match these filters"
                columns={[
                  { header: 'Student ID', value: (s) => s.roll_no, cell: (s) => s.roll_no },
                  { header: 'Name', value: (s) => s.name, cell: (s) => s.name },
                  { header: 'Submitted', align: 'right', value: (s) => s.submitted, cell: (s) => `${s.submitted} of ${s.assigned}` },
                  { header: 'Score', align: 'right', value: (s) => s.percent, cell: (s) => percentText(s.percent) },
                ]} />
            </Card>
          </>
        )}
      </Query>
    </>
  );
}

interface SessionReportData {
  activities: { id: string; title: string; kind: string; status: string; module: string; launched_at: string; students: number; submitted: number; avg_percent: number | null }[];
}

export function SessionReport() {
  const { sessionId = '' } = useParams();
  const query = useRpc<SessionReportData>('session_report', { p_session: sessionId });
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Session report" crumbs={[['Session history', '/teacher/sessions'], ['Report']]} />
      <Query query={query}>
        {(d) => {
          if (!d.activities.length) return <Card><EmptyState title="No activities were launched in this session" /></Card>;
          const current = d.activities.find((a) => a.id === selected) ?? d.activities[d.activities.length - 1]!;
          return (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {d.activities.map((a) => (
                  <button key={a.id} type="button" onClick={() => setSelected(a.id)} aria-pressed={a.id === current.id}
                    className={`rounded-lg border bg-surface p-3 text-left ${a.id === current.id ? 'border-accent' : 'border-line'}`}>
                    <span className="flex items-center justify-between gap-2"><strong>{a.title}</strong><StatusBadge status={a.status} /></span>
                    <span className="mt-1 block text-xs text-muted">{a.module} · {formatDateTime(a.launched_at)}</span>
                    <span className="mt-2 flex gap-2"><Badge>{a.submitted}/{a.students} submitted</Badge><Badge tone="accent">Average {percentText(a.avg_percent)}</Badge></span>
                  </button>
                ))}
              </div>
              <ActivityReport key={current.id} activityId={current.id} kind={current.kind} />
            </>
          );
        }}
      </Query>
    </>
  );
}
