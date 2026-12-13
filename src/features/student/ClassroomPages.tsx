import { useEffect, useRef, useState, lazy } from 'react';
import { useParams } from 'react-router-dom';
import { Eye, Lock, Timer } from 'lucide-react';
import { Badge, Button, Card, EmptyState, ErrorNote, PageHeader, Query, StatusBadge, Tabs } from '../../components/ui';
import { duration } from '../../lib/format';
import { rpc, useCommand, useRpc } from '../../services/api';
import type { PaperQuestion, SessionView } from '../../types/domain';
import { pollEvery, useRealtime } from '../realtime/useRealtime';
import { LessonDeck } from '../lesson/LessonDeck';
import { QuestionPaper } from './QuestionPaper';

const CodingWorkspace = lazy(() => import('../coding/CodingWorkspace').then((m) => ({ default: m.CodingWorkspace })));

/** Joins once, keeps presence fresh and reports tab visibility while monitoring is on. */
function useAttendance(sessionId: string, live: boolean, monitoring: boolean, activityId: string | undefined) {
  const [joinError, setJoinError] = useState<unknown>(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!live) return;
    let stop = false;
    const join = () => rpc('join_session', { p_session: sessionId })
      .then(() => { if (!stop) { setJoined(true); setJoinError(null); } })
      .catch((e) => { if (!stop) setJoinError(e); });
    void join();
    const beat = setInterval(() => void rpc('heartbeat', { p_session: sessionId }).catch(() => undefined), 20_000);
    window.addEventListener('online', join);
    return () => { stop = true; clearInterval(beat); window.removeEventListener('online', join); };
    // A new activity re-joins so that the assignment exists even if it was created before we arrived.
  }, [sessionId, live, activityId]);

  useEffect(() => {
    if (!live || !joined || !monitoring) return;
    const report = () => void rpc('record_focus_event', { p_session: sessionId, p_focused: document.visibilityState === 'visible' }).catch(() => undefined);
    report(); // resync after a refresh or reconnect; duplicates are ignored by the server
    document.addEventListener('visibilitychange', report);
    window.addEventListener('online', report);
    return () => { document.removeEventListener('visibilitychange', report); window.removeEventListener('online', report); };
  }, [sessionId, live, joined, monitoring]);

  return { joinError, joined };
}

export function LiveSession() {
  const { sessionId = '' } = useParams();
  const connected = useRealtime([`session:${sessionId}`], ['session_view', 'open_activity']);
  const query = useRpc<SessionView>('session_view', { p_session: sessionId }, { refetchInterval: pollEvery(connected) });
  const view = query.data;
  const live = view?.status === 'live';
  const { joinError, joined } = useAttendance(sessionId, live, view?.focus_monitoring ?? false, view?.activity?.id);

  const [tab, setTab] = useState<'material' | 'activity'>('material');
  const open = view?.activity?.status === 'active';
  const activityId = view?.activity?.id;
  useEffect(() => {
    // Bring the assignment forward the moment the teacher opens or unlocks it.
    if (open) setTab('activity');
  }, [activityId, open]);

  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [view?.material_id, view?.module_id]); // follow the teacher
  const slide = view?.materials.find((m) => m.id === (picked ?? view.material_id)) ?? view?.materials[0];

  // Tell the teacher which slide or question is on screen. Students are told this below.
  const [question, setQuestion] = useState<number | null>(null);
  const onAssignment = tab === 'activity' && open;
  useEffect(() => {
    if (!live || !joined) return;
    if (onAssignment && question == null) return;
    void rpc('report_position', {
      p_session: sessionId, p_material: onAssignment ? null : slide?.id, p_question: onAssignment ? question : null,
    }).catch(() => undefined);
  }, [sessionId, live, joined, onAssignment, question, slide?.id]);

  return (
    <Query query={query}>
      {(s) => (
        <>
          <PageHeader title={s.module} subtitle={`${s.subject} · ${s.teacher}`} crumbs={[['Lessons', '/student'], ['Live class']]}
            actions={<>{!connected && live && <Badge tone="warn">Reconnecting, updating every few seconds</Badge>}<StatusBadge status={s.status} /></>} />
          {live && (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-muted">
              <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span><strong className="text-ink">Your teacher can see which slide or question you are on{s.focus_monitoring ? ', and when this tab is hidden' : ''}.</strong> Nothing else is recorded: no screenshots, no keystrokes, no other tabs or apps.</span>
            </div>
          )}
          <ErrorNote error={joinError} />
          {!live && <p className="mb-4 rounded-md border border-line bg-surface px-3 py-2">This class has ended. Your saved work has been kept.</p>}
          <Tabs tabs={[['material', 'Lesson'], ['activity', open ? 'Class assignment ●' : s.activity?.status === 'ended' ? 'Class assignment' : 'Class assignment 🔒']]} value={tab} onChange={setTab} />
          {/* Both stay mounted so switching tabs never loses the student's place. */}
          <div hidden={tab !== 'material'}>
            {picked && picked !== s.material_id && live && (
              <Button size="sm" className="mb-3" onClick={() => setPicked(null)}>Go to the teacher's slide</Button>
            )}
            <LessonDeck slides={s.materials} currentId={slide?.id} onChange={setPicked} />
          </div>
          <div hidden={tab !== 'activity'}>
            {s.activity && (joined || !live) ? (
              <Activity key={s.activity.id} activityId={s.activity.id} onQuestion={setQuestion} />
            ) : (
              <Card><EmptyState title="Locked">The class assignment opens when your teacher allows it.</EmptyState></Card>
            )}
          </div>
        </>
      )}
    </Query>
  );
}

export function ActivityPage() {
  const { activityId = '' } = useParams();
  return (
    <>
      <PageHeader title="Activity" crumbs={[['Lessons', '/student'], ['Assignment']]} />
      <Activity activityId={activityId} />
    </>
  );
}

interface ActivityData {
  id: string; kind: 'quiz' | 'coding'; title: string; status: 'active' | 'paused' | 'ended'; coding_problem_id: string | null;
  my_status: string; deadline: string | null; server_time: string; score: number | null; max_score: number; questions: PaperQuestion[];
}

function useCountdown(deadline: string | null | undefined, serverTime: string | undefined) {
  const [now, setNow] = useState(Date.now());
  // Correct for a wrong device clock using the server's time at fetch.
  const skew = useRef(0);
  useEffect(() => { if (serverTime) skew.current = new Date(serverTime).getTime() - Date.now(); }, [serverTime]);
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, (new Date(deadline).getTime() - now - skew.current) / 1000) : null;
}

function Activity({ activityId, onQuestion }: { activityId: string; onQuestion?: (position: number) => void }) {
  const query = useRpc<ActivityData | null>('open_activity', { p_activity: activityId }, { refetchInterval: 15_000, refetchOnWindowFocus: false });
  const left = useCountdown(query.data?.status === 'active' ? query.data.deadline : null, query.data?.server_time);
  const submit = useCommand<void>(() => rpc('submit_activity', { p_activity: activityId }));

  return (
    <Query query={query}>
      {(a) => {
        if (!a) return <Card><EmptyState title="You were not part of this activity" /></Card>;
        const submitted = a.my_status === 'submitted';
        const locked = a.status === 'paused' ? 'Your teacher has locked this assignment.'
          : a.status === 'ended' ? 'This assignment is closed.'
            : left === 0 ? 'Time is up.' : undefined;
        return (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">{a.title}</h2>
              <div className="flex items-center gap-2">
                {left != null && !submitted && <Badge tone={left < 60 ? 'bad' : 'neutral'}><Timer className="size-3" /> {duration(left)}</Badge>}
                {a.status === 'paused' && <Badge tone="warn"><Lock className="size-3" /> Locked</Badge>}
                <StatusBadge status={a.my_status} />
                {a.score != null && <Badge tone="accent">Score {a.score} / {a.max_score}</Badge>}
              </div>
            </div>
            {a.status === 'paused' && !submitted ? (
              <Card><EmptyState title="Locked">Your teacher has locked the assignment. Answers you saved are kept.</EmptyState></Card>
            ) : a.kind === 'coding' ? (
              <CodingWorkspace problemId={a.coding_problem_id!} activityId={a.id} locked={locked} />
            ) : (
              <>
                {locked && !submitted && <p className="mb-3 rounded-md border border-warn/30 bg-amber-50 px-3 py-2 text-warn">{locked} Answers you already saved are kept.</p>}
                {submitted && a.score == null && <p className="mb-3 rounded-md border border-line bg-surface px-3 py-2">Submitted. Results will appear after your teacher ends the activity.</p>}
                {/* Keyed so feedback replaces the editable paper once it is available. */}
                <QuestionPaper key={`${a.my_status}:${a.questions.some((q) => q.feedback)}`} questions={a.questions}
                  save={(id, selected, text) => rpc('save_answer', { p_session_question: id, p_selected: selected, p_text: text })}
                  onSubmit={() => submit.mutate()} submitting={submit.isPending} submitError={submit.error}
                  disabled={!!locked} submitted={submitted} onQuestion={onQuestion} />
              </>
            )}
          </div>
        );
      }}
    </Query>
  );
}
