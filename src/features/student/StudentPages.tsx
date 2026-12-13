import { Check, Lock, Play, Presentation } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge, Card, EmptyState, PageHeader, Query, StatusBadge } from '../../components/ui';
import { formatDateTime, percentText } from '../../lib/format';
import { rpc, useRpc } from '../../services/api';
import { LessonDeck } from '../lesson/LessonDeck';

export interface Overview {
  subjects: {
    id: string; code: string; name: string; teacher: string | null;
    total_units: number; completed_units: number; total_modules: number; completed_modules: number; in_progress_modules: number;
    sessions_held: number; sessions_attended: number; score_percent: number | null; next_module: { id: string; title: string } | null;
  }[];
  live_sessions: { id: string; subject: string; module: string; teacher: string; started_at: string }[];
  recent_activities: { id: string; session_id: string; title: string; kind: string; subject: string; module: string; launched_at: string; status: string; percent: number | null }[];
  coding: { attempted: number; solved: number };
}

const useOverview = () => useRpc<Overview>('student_overview', {}, { refetchInterval: 8_000 });

export function LiveBanner({ sessions }: { sessions: Overview['live_sessions'] }) {
  if (!sessions.length) return null;
  return (
    <div className="mb-5 space-y-2">
      {sessions.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3">
          <div className="flex items-center gap-3">
            <Presentation className="size-5 text-accent" aria-hidden />
            <div>
              <div className="font-semibold">{s.subject} is live</div>
              <div className="text-xs text-muted">{s.module} · {s.teacher}</div>
            </div>
          </div>
          <Link to={`/student/classroom/${s.id}`} className="rounded-md bg-accent px-3.5 py-2 font-medium text-white hover:bg-accent-strong">Join class</Link>
        </div>
      ))}
    </div>
  );
}

export function StudentLessons() {
  const query = useOverview();
  return (
    <Query query={query}>
      {(d) => (
        <>
          <LiveBanner sessions={d.live_sessions} />
          {!d.subjects.length && <Card><EmptyState title="No subjects yet">Ask your administrator to enrol you in a section.</EmptyState></Card>}
          {d.subjects.map((s) => <SubjectModules key={s.id} subjectId={s.id} live={d.live_sessions} />)}
          {d.recent_activities.length > 0 && (
            <Card title="Your class assignments" flush>
              <ul className="divide-y divide-line">
                {d.recent_activities.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span><Link className="font-medium hover:underline" to={`/student/activities/${a.id}`}>{a.title}</Link>
                      <span className="block text-xs text-muted">{formatDateTime(a.launched_at)}</span></span>
                    <span className="flex items-center gap-2"><StatusBadge status={a.status} /> {percentText(a.percent)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </Query>
  );
}

interface SubjectDetail {
  id: string; code: string; name: string; teacher: string | null;
  units: { id: string; position: number; title: string; modules: { id: string; position: number; title: string; summary: string; status: string; viewed: boolean }[] }[];
}

function SubjectModules({ subjectId, live }: { subjectId: string; live: Overview['live_sessions'] }) {
  const query = useRpc<SubjectDetail>('student_subject', { p_subject: subjectId }, { refetchInterval: 15_000 });
  return (
    <Query query={query}>
      {(s) => (
        <div className="mb-6">
          <PageHeader title={s.name} subtitle={s.teacher ?? 'No teacher assigned'} />
          {s.units.map((u) => (
            <section key={u.id} className="mb-4">
              <h2 className="mb-3 text-sm font-semibold text-muted">Unit {u.position}: {u.title}</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {u.modules.map((m) => {
                  const session = live.find((l) => l.subject === s.name && l.module === m.title);
                  return (
                    <Link key={m.id} to={session ? `/student/classroom/${session.id}` : `/student/modules/${m.id}`}
                      className={`block rounded-lg border bg-surface p-5 hover:border-accent ${session ? 'border-accent' : 'border-line'}`}>
                      <span className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-muted">Module {m.position}</span>
                        {session ? <Badge tone="accent"><Play className="size-3" /> Live now</Badge>
                          : m.status === 'completed' ? <Badge tone="good"><Check className="size-3" /> Completed in class</Badge>
                            : <StatusBadge status={m.status} />}
                      </span>
                      <span className="block text-lg font-semibold tracking-tight">{m.title}</span>
                      <span className="mt-1 block text-muted">{m.summary}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </Query>
  );
}

interface ModuleData {
  id: string; title: string; summary: string; unit: string; subject_id: string; subject: string;
  materials: { id: string; title: string; body_md: string; file_path: string | null }[];
}

export function ModulePage() {
  const { moduleId } = useParams();
  const query = useRpc<ModuleData>('get_module', { p_module: moduleId });
  const [slide, setSlide] = useState<string | null>(null);
  useEffect(() => { void rpc('mark_module', { p_module: moduleId }).catch(() => undefined); }, [moduleId]);

  return (
    <Query query={query}>
      {(m) => (
        <>
          <PageHeader title={m.title} subtitle={m.summary} crumbs={[['Lessons', '/student'], [m.subject], [m.title]]} />
          <LessonDeck slides={m.materials} currentId={slide} onChange={setSlide} />
          <Card className="mt-4">
            <p className="flex items-center gap-2 text-muted"><Lock className="size-4" aria-hidden /> The class assignment stays locked until your teacher opens it during the class.</p>
          </Card>
        </>
      )}
    </Query>
  );
}
