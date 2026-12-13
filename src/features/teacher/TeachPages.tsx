// The teacher's two working screens start here: pick a module, then teach it.
// Watching the class is a separate screen (ObservePages) so it need not be projected.
import { CheckCheck, ChevronRight, Eye, Play, Square } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, ErrorNote, PageHeader, ProgressBar, Query, StatusBadge, Tabs } from '../../components/ui';
import { rpc, useCommand, useRpc } from '../../services/api';
import type { SessionView } from '../../types/domain';
import { LessonDeck } from '../lesson/LessonDeck';
import { pollEvery, useRealtime } from '../realtime/useRealtime';
import type { AssignmentDetail, TeacherClass } from './TeacherPages';

export function TeachHome() {
  const classes = useRpc<TeacherClass[]>('teacher_classes', {}, { refetchInterval: 15_000 });
  const [chosen, setChosen] = useState('');
  return (
    <Query query={classes}>
      {(rows) => {
        if (!rows.length) return <Card><EmptyState title="No classes assigned">An administrator assigns classes to you.</EmptyState></Card>;
        // The class that is live, otherwise the first: nothing needs choosing to begin.
        const current = rows.find((c) => c.assignment_id === chosen) ?? rows.find((c) => c.live_session_id) ?? rows[0]!;
        return (
          <>
            <PageHeader title={current.subject} subtitle={`${current.section} · Semester ${current.semester} · ${current.students} students`}
              actions={current.live_session_id && <Link className="rounded-md border border-line bg-surface px-3.5 py-2 font-medium" to={`/teacher/live/${current.live_session_id}`}>Observe class</Link>} />
            {rows.length > 1 && <Tabs tabs={rows.map((c) => [c.assignment_id, `${c.section} · ${c.code}`])} value={current.assignment_id} onChange={setChosen} />}
            <ModuleList key={current.assignment_id} klass={current} />
          </>
        );
      }}
    </Query>
  );
}

function ModuleList({ klass }: { klass: TeacherClass }) {
  const navigate = useNavigate();
  const detail = useRpc<AssignmentDetail>('assignment_detail', { p_assignment: klass.assignment_id });
  const live = useRpc<SessionView>('session_view', { p_session: klass.live_session_id }, { enabled: !!klass.live_session_id });
  const teach = useCommand<string, string>(async (moduleId) => {
    const session = klass.live_session_id;
    if (!session) return rpc('start_session', { p_assignment: klass.assignment_id, p_module: moduleId, p_focus_monitoring: true });
    if (live.data?.module_id !== moduleId) {
      const open = live.data?.activity && live.data.activity.status !== 'ended';
      if (open && !confirm('This closes the assignment that is open. Continue?')) return '';
      await rpc('set_session_module', { p_session: session, p_module: moduleId });
    }
    return session;
  }, (session) => { if (session) navigate(`/teacher/present/${session}`); });

  return (
    <Query query={detail}>
      {(d) => (
        <>
          <div className="mb-4 max-w-md"><ProgressBar done={klass.completed_modules} total={klass.total_modules} label="Modules completed" /></div>
          <ErrorNote error={teach.error} />
          {d.units.map((u) => (
            <section key={u.id} className="mb-6">
              <h2 className="mb-3 text-sm font-semibold text-muted">Unit {u.position}: {u.title}</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {u.modules.map((m) => {
                  const teaching = !!klass.live_session_id && live.data?.module_id === m.id;
                  return (
                    <article key={m.id} aria-label={m.title} className={`flex flex-col rounded-lg border bg-surface p-5 ${teaching ? 'border-accent' : 'border-line'}`}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted">Module {m.position}</span>
                        {teaching ? <Badge tone="accent">Live now</Badge> : <StatusBadge status={m.status} />}
                      </div>
                      <h3 className="text-lg font-semibold tracking-tight">{m.title}</h3>
                      <p className="mt-1 mb-4 flex-1 text-muted">{m.summary}</p>
                      <Button variant="primary" className="self-start" busy={teach.isPending && teach.variables === m.id}
                        disabled={teach.isPending || (!!klass.live_session_id && !live.data)} onClick={() => teach.mutate(m.id)}>
                        <Play className="size-4" /> {teaching ? 'Continue teaching' : m.status === 'completed' ? 'Teach again' : 'Start teaching'}
                      </Button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}
    </Query>
  );
}

export function PresentPage() {
  const { sessionId = '' } = useParams();
  const connected = useRealtime([`session:${sessionId}`], ['session_view']);
  const view = useRpc<SessionView>('session_view', { p_session: sessionId }, { refetchInterval: pollEvery(connected) });
  return <Query query={view}>{(s) => <Presenter session={s} />}</Query>;
}

function Presenter({ session: s }: { session: SessionView }) {
  const navigate = useNavigate();
  const detail = useRpc<AssignmentDetail>('assignment_detail', { p_assignment: s.assignment_id });
  const command = useCommand<{ fn: string; args: Record<string, unknown> }>((v) => rpc(v.fn, v.args));
  // The slide turns at once on the projector; students follow when the server has it.
  const [slide, setSlide] = useState(s.material_id);
  const live = s.status === 'live';
  const modules = detail.data?.units.flatMap((u) => u.modules) ?? [];
  const next = modules[modules.findIndex((m) => m.id === s.module_id) + 1];
  const open = s.activity && s.activity.status !== 'ended';

  return (
    <>
      <PageHeader title={s.module} subtitle={`${s.section} · ${s.subject}`} crumbs={[['Modules', '/teacher'], ['Teaching']]}
        actions={<>
          <Link className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3.5 py-2 font-medium" to={`/teacher/live/${s.id}`}><Eye className="size-4" /> Observe class</Link>
          {s.module_completed
            ? <Badge tone="good"><CheckCheck className="size-3" /> Completed for {s.section}</Badge>
            : live && <Button disabled={command.isPending} onClick={() => command.mutate({ fn: 'complete_module', args: { p_session: s.id } })}><CheckCheck className="size-4" /> Mark module complete</Button>}
          {live && next && <Button disabled={command.isPending} onClick={() => {
            if (open && !confirm('This closes the assignment that is open. Continue?')) return;
            setSlide(null);
            command.mutate({ fn: 'set_session_module', args: { p_session: s.id, p_module: next.id } });
          }}>Next module <ChevronRight className="size-4" /></Button>}
          {live && <Button variant="danger" disabled={command.isPending} onClick={() => {
            if (confirm('End this class for everyone?')) command.mutate({ fn: 'end_session', args: { p_session: s.id } }, { onSuccess: () => navigate(`/teacher/sessions/${s.id}`) });
          }}><Square className="size-4" /> End class</Button>}
        </>} />
      <ErrorNote error={command.error} />
      {!live && <p className="mb-4 rounded-md border border-line bg-surface px-3 py-2">This class has ended.</p>}
      <LessonDeck presenting slides={s.materials} currentId={slide ?? s.material_id}
        onChange={(id) => { setSlide(id); if (live) command.mutate({ fn: 'set_session_material', args: { p_session: s.id, p_material: id } }); }} />
    </>
  );
}
