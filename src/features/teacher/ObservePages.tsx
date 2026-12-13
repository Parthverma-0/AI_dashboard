import { Lock, LockOpen, Presentation, Square } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { DataTable } from '../../components/DataTable';
import { Badge, Button, Card, EmptyState, ErrorNote, PageHeader, Query, Stat, StatRow, StatusBadge, Tabs } from '../../components/ui';
import { formatDateTime, percentText } from '../../lib/format';
import { rpc, useCommand, useRpc } from '../../services/api';
import type { SessionView } from '../../types/domain';
import { pollEvery, useRealtime } from '../realtime/useRealtime';
import { ActivityReport, StudentWork } from './ActivityReport';
import type { AssignmentDetail, TeacherClass } from './TeacherPages';

export function ObservePage() {
  const classes = useRpc<TeacherClass[]>('teacher_classes', {}, { refetchInterval: 10_000 });
  return (
    <Query query={classes}>
      {(rows) => {
        const live = rows.find((c) => c.live_session_id);
        if (live) return <Navigate to={`/teacher/live/${live.live_session_id}`} replace />;
        return (
          <>
            <PageHeader title="Observe class" />
            <Card>
              <EmptyState title="No class is live">Start teaching a module, then watch your students here.</EmptyState>
              <div className="pb-4 text-center"><Link className="font-medium text-accent" to="/teacher">Go to modules</Link></div>
            </Card>
          </>
        );
      }}
    </Query>
  );
}

interface StudentRow {
  id: string; name: string; roll_no: string; joined: boolean; online: boolean; focused: boolean | null; focus_changes: number;
  status: string | null; score: number | null; max_score: number | null; answered: number; questions: number;
  slide: string | null; question: number | null; answers: boolean[];
}
interface Monitor {
  activity: null | { id: string; title: string; kind: string; status: string; not_started: number; in_progress: number; submitted: number; avg_percent: number | null };
  students: StudentRow[];
  log: { id: number; name: string; event: string; at: string }[];
}

const EVENT: Record<string, string> = { joined: 'joined', left_tab: 'left the learning tab', returned: 'returned to the tab', submitted: 'submitted' };
// The same number of questions for every student, so nothing needs choosing in class.
const PAPER = { easy: 2, medium: 2, hard: 1 };

export function LiveConsole() {
  const { sessionId = '' } = useParams();
  const connected = useRealtime([`session:${sessionId}`, `session:${sessionId}:teacher`], ['session_view', 'live_monitor']);
  const view = useRpc<SessionView>('session_view', { p_session: sessionId }, { refetchInterval: pollEvery(connected) });
  // Presence ages out on the server, so the monitor also refreshes on a timer.
  const monitor = useRpc<Monitor>('live_monitor', { p_session: sessionId }, { refetchInterval: connected ? 10_000 : 3_000 });
  return <Query query={view}>{(s) => <Console session={s} monitor={monitor} connected={connected} />}</Query>;
}

/** Where a student is right now, in words. */
function whereabouts(x: StudentRow, activity: Monitor['activity']) {
  if (!x.online) return '—';
  if (x.question != null && activity && activity.status !== 'ended') return `Question ${x.question} of ${x.questions}`;
  return x.slide ? `Slide ${x.slide}` : '—';
}

function Console({ session: s, monitor, connected }: { session: SessionView; monitor: ReturnType<typeof useRpc<Monitor>>; connected: boolean }) {
  const navigate = useNavigate();
  const detail = useRpc<AssignmentDetail>('assignment_detail', { p_assignment: s.assignment_id });
  const command = useCommand<{ fn: string; args: Record<string, unknown> }>((v) => rpc(v.fn, v.args));
  const [tab, setTab] = useState<'students' | 'results' | 'log'>('students');
  const [viewing, setViewing] = useState<string | null>(null);

  const live = s.status === 'live';
  const open = s.activity && s.activity.status !== 'ended' ? s.activity : null;
  const problems = detail.data?.units.flatMap((u) => u.modules).find((m) => m.id === s.module_id)?.problems ?? [];
  const slideIndex = Math.max(0, s.materials.findIndex((m) => m.id === s.material_id));
  const busy = command.isPending;
  const setStatus = (status: string) => command.mutate({ fn: 'set_activity_status', args: { p_activity: open!.id, p_status: status } });

  return (
    <>
      <PageHeader title={`Observing ${s.section}`} subtitle={`${s.module} · you are on slide ${slideIndex + 1}: ${s.materials[slideIndex]?.title ?? ''}`}
        crumbs={[['Modules', '/teacher'], ['Observe']]}
        actions={<>
          {!connected && live && <Badge tone="warn">Realtime reconnecting; polling</Badge>}
          <StatusBadge status={s.status} />
          {live && <Link className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 font-medium" to={`/teacher/present/${s.id}`}><Presentation className="size-4" /> Back to teaching</Link>}
          {live && <Button variant="danger" disabled={busy} onClick={() => { if (confirm('End this class for everyone?')) command.mutate({ fn: 'end_session', args: { p_session: s.id } }, { onSuccess: () => navigate(`/teacher/sessions/${s.id}`) }); }}>End class</Button>}
        </>} />
      <ErrorNote error={command.error} />

      <Card title="Class assignment" className="mb-4">
        {open ? (
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2"><strong>{open.title}</strong>
              <Badge tone={open.status === 'active' ? 'good' : 'warn'}>{open.status === 'active' ? <><LockOpen className="size-3" /> Open to students</> : <><Lock className="size-3" /> Locked</>}</Badge></div>
            <div className="flex flex-wrap gap-2">
              {open.status === 'active'
                ? <Button disabled={busy} onClick={() => setStatus('paused')}><Lock className="size-4" /> Lock</Button>
                : <Button variant="primary" disabled={busy} onClick={() => setStatus('active')}><LockOpen className="size-4" /> Unlock</Button>}
              <Button variant="danger" disabled={busy} onClick={() => setStatus('ended')}><Square className="size-4" /> Close and grade</Button>
            </div>
            <p className="mt-2 text-xs text-muted">Locking hides the questions. Closing grades all saved answers and shows students their results.</p>
          </div>
        ) : live ? (
          <div>
            <p className="mb-3 flex items-center gap-2"><Lock className="size-4 text-muted" aria-hidden /> Students cannot see any questions yet.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" busy={busy} onClick={() => command.mutate({ fn: 'launch_quiz', args: {
                p_session: s.id, p_title: `${s.module}: class assignment`, p_easy: PAPER.easy, p_medium: PAPER.medium, p_hard: PAPER.hard, p_show_feedback: false } })}>
                <LockOpen className="size-4" /> Open assignment for students
              </Button>
              {problems.map((p) => (
                <Button key={p.id} disabled={busy} onClick={() => command.mutate({ fn: 'launch_coding', args: { p_session: s.id, p_problem: p.id } })}>Open coding challenge: {p.title}</Button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">{PAPER.easy + PAPER.medium + PAPER.hard} questions, a different mix for each student, equal marks.</p>
          </div>
        ) : <p className="text-muted">The class has ended.</p>}
        {monitor.data?.activity && (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Not started" value={monitor.data.activity.not_started} />
            <Stat label="Working" value={monitor.data.activity.in_progress} />
            <Stat label="Submitted" value={monitor.data.activity.submitted} />
            <Stat label="Average" value={percentText(monitor.data.activity.avg_percent)} />
          </div>
        )}
      </Card>

      <Query query={monitor}>
        {(m) => (
          <>
            <StatRow>
              <Stat label="Class size" value={m.students.length} />
              <Stat label="Joined" value={m.students.filter((x) => x.joined).length} />
              <Stat label="Connected now" value={m.students.filter((x) => x.online).length} />
              <Stat label="Away from tab" value={m.students.filter((x) => x.online && x.focused === false).length} hint="Attention signal only" />
            </StatRow>
            <Tabs tabs={[['students', 'Students'], ['results', 'Question results'], ['log', 'Activity log']]} value={tab} onChange={setTab} />
            {tab === 'students' && (
              <Card flush>
                <DataTable rows={[...m.students].sort((a, b) => Number(b.joined) - Number(a.joined))} rowKey={(x) => x.id} searchable pageSize={100} empty="No students enrolled in this class"
                  columns={[
                    { header: 'Student ID', value: (x) => x.roll_no, cell: (x) => x.roll_no },
                    { header: 'Name', value: (x) => x.name, cell: (x) => x.name },
                    { header: 'Connection', value: (x) => (x.online ? 'Online' : x.joined ? 'Disconnected' : 'Not joined'), cell: (x) => <Badge tone={x.online ? 'good' : x.joined ? 'warn' : 'neutral'}>{x.online ? 'Online' : x.joined ? 'Disconnected' : 'Not joined'}</Badge> },
                    { header: 'Now on', value: (x) => whereabouts(x, m.activity), cell: (x) => <span className={x.online && x.question != null ? 'font-medium' : ''}>{whereabouts(x, m.activity)}</span> },
                    { header: 'Questions', value: (x) => x.answered, cell: (x) => (x.answers.length ? (
                      <span className="flex gap-1">
                        {x.answers.map((done, i) => {
                          const here = x.online && x.question === i + 1 && m.activity?.status !== 'ended';
                          return <span key={i} title={`Question ${i + 1}: ${done ? 'answered' : 'not answered'}${here ? ', viewing now' : ''}`}
                            className={`flex size-6 items-center justify-center rounded border text-[11px] font-medium ${done ? 'border-good bg-green-50 text-good' : 'border-line text-muted'} ${here ? 'ring-2 ring-accent' : ''}`}>{i + 1}</span>;
                        })}
                      </span>
                    ) : '—') },
                    { header: 'Tab', value: (x) => x.focus_changes, cell: (x) => (!x.joined ? '—' : <span className="flex items-center gap-1.5">{x.focused === false && <Badge tone="warn">Away</Badge>}<span className="text-muted">{x.focus_changes} change(s)</span></span>) },
                    { header: 'Status', value: (x) => x.status, cell: (x) => (x.status ? <StatusBadge status={x.status} /> : '—') },
                    { header: 'Score', align: 'right', value: (x) => x.score, cell: (x) => (x.score == null ? '—' : `${x.score}/${x.max_score}`) },
                    { header: '', cell: (x) => m.activity && x.status && x.status !== 'not_started' && <Button size="sm" onClick={() => setViewing(x.id)}>View</Button> },
                  ]} />
              </Card>
            )}
            {tab === 'results' && (m.activity
              ? <ActivityReport activityId={m.activity.id} kind={m.activity.kind} />
              : <Card><EmptyState title="No assignment opened yet" /></Card>)}
            {tab === 'log' && (
              <Card flush>
                {m.log.length ? (
                  <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                    {m.log.map((l) => <li key={l.id} className="flex justify-between gap-3 px-4 py-2"><span><strong>{l.name}</strong> {EVENT[l.event]}</span><time className="text-xs text-muted">{formatDateTime(l.at)}</time></li>)}
                  </ul>
                ) : <EmptyState title="Nothing logged yet" />}
              </Card>
            )}
            {viewing && m.activity && <StudentWork activityId={m.activity.id} studentId={viewing} onClose={() => setViewing(null)} />}
          </>
        )}
      </Query>

      {live && (
        <label className="mt-4 flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={s.focus_monitoring} disabled={busy}
            onChange={(e) => command.mutate({ fn: 'set_focus_monitoring', args: { p_session: s.id, p_enabled: e.target.checked } })} />
          Tell me when students leave the learning tab (students are shown when this is on)
        </label>
      )}
    </>
  );
}
