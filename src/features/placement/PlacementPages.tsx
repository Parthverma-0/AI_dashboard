import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BarSeries } from '../../components/Charts';
import { DataTable } from '../../components/DataTable';
import { Markdown } from '../../components/Markdown';
import { Badge, Button, Card, EmptyState, ErrorNote, PageHeader, Query, Stat, StatRow, Tabs } from '../../components/ui';
import { duration, formatDateTime, percentText } from '../../lib/format';
import { rpc, useCommand, useRpc } from '../../services/api';
import type { PaperQuestion } from '../../types/domain';
import { QuestionPaper } from '../student/QuestionPaper';

interface Home {
  categories: { category: string; available: number; attempted: number; correct: number }[];
  topics: { topic: string; attempted: number; percent: number }[];
  difficulty: { difficulty: string; solved: number; attempted: number }[];
  tracks: { id: string; name: string; company: string | null; guide_md: string; assessments: { id: string; title: string; duration_minutes: number; questions: number; best_percent: number | null }[] }[];
  history: { id: string; title: string; started_at: string; submitted: boolean; percent: number | null }[];
}

const NAMES: Record<string, string> = { aptitude: 'Aptitude', logical: 'Logical reasoning', quantitative: 'Quantitative', technical: 'Technical MCQs' };

export function PlacementHome() {
  const query = useRpc<Home>('placement_home');
  const navigate = useNavigate();
  const [tab, setTab] = useState<'practice' | 'tracks' | 'performance'>('practice');
  const practice = useCommand<string, string>((category) => rpc('start_practice', { p_category: category, p_count: 5 }), (id) => navigate(`/student/placement/${id}`));
  const assess = useCommand<string, string>((id) => rpc('start_assessment', { p_assessment: id }), (id) => navigate(`/student/placement/${id}`));

  return (
    <>
      <PageHeader title="Placement preparation" />
      <Tabs tabs={[['practice', 'Practice'], ['tracks', 'Tracks and mock tests'], ['performance', 'Performance']]} value={tab} onChange={setTab} />
      <ErrorNote error={practice.error ?? assess.error} />
      <Query query={query}>
        {(d) => tab === 'practice' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {d.categories.map((c) => (
              <Card key={c.category} title={NAMES[c.category]} actions={
                <Button size="sm" variant="primary" disabled={!c.available} busy={practice.isPending && practice.variables === c.category} onClick={() => practice.mutate(c.category)}>Practise 5 questions</Button>}>
                <p className="text-muted">{c.available ? `${c.available} questions in the bank.` : 'No questions published yet.'}</p>
                <p className="mt-1">{c.attempted ? `${c.correct} of ${c.attempted} answered correctly` : 'Not attempted yet'}</p>
              </Card>
            ))}
            <Card title="DSA and programming practice" className="sm:col-span-2">
              <p className="mb-2 text-muted">Solve problems in Python or JavaScript with automatic test feedback.</p>
              <Link className="font-medium text-accent" to="/student/coding">Open coding practice</Link>
            </Card>
          </div>
        ) : tab === 'tracks' ? (
          d.tracks.length ? (
            <div className="space-y-4">
              {d.tracks.map((t) => (
                <Card key={t.id} title={t.name} actions={t.company && <Badge tone="accent">{t.company}</Badge>}>
                  <Markdown>{t.guide_md}</Markdown>
                  {t.assessments.map((a) => (
                    <div key={a.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                      <span><span className="font-medium">{a.title}</span> <span className="text-xs text-muted">{a.questions} questions · {a.duration_minutes} minutes · best {percentText(a.best_percent)}</span></span>
                      <Button size="sm" busy={assess.isPending && assess.variables === a.id} onClick={() => assess.mutate(a.id)}>Start test</Button>
                    </div>
                  ))}
                </Card>
              ))}
            </div>
          ) : <Card><EmptyState title="No tracks published yet" /></Card>
        ) : (
          <>
            <StatRow>
              {d.difficulty.map((x) => <Stat key={x.difficulty} label={`${x.difficulty} problems solved`} value={x.solved} hint={`${x.attempted} attempted`} />)}
              <Stat label="Tests and drills taken" value={d.history.filter((h) => h.submitted).length} hint="last 20" />
            </StatRow>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Accuracy by topic">
                <BarSeries unit="%" max={100} emptyText="Submit a drill to see topic strengths" data={d.topics.map((t) => ({ label: t.topic, value: t.percent }))} />
              </Card>
              <Card title="Areas to improve">
                {d.topics.some((t) => t.percent < 60)
                  ? <ul className="space-y-1">{d.topics.filter((t) => t.percent < 60).map((t) => <li key={t.topic} className="flex justify-between"><span>{t.topic}</span><span className="text-muted">{percentText(t.percent)} of {t.attempted}</span></li>)}</ul>
                  : <EmptyState title={d.topics.length ? 'No topic below 60%' : 'No data yet'} />}
              </Card>
              <Card title="History" className="lg:col-span-2" flush>
                <DataTable rows={d.history} rowKey={(h) => h.id} empty="No attempts yet"
                  columns={[
                    { header: 'Attempt', value: (h) => h.title, cell: (h) => <Link className="font-medium text-accent" to={`/student/placement/${h.id}`}>{h.title}</Link> },
                    { header: 'Started', value: (h) => h.started_at, cell: (h) => formatDateTime(h.started_at) },
                    { header: 'Result', value: (h) => h.percent, cell: (h) => (h.submitted ? percentText(h.percent) : <Badge tone="warn">Unfinished</Badge>) },
                  ]} />
              </Card>
            </div>
          </>
        )}
      </Query>
    </>
  );
}

interface Attempt { id: string; title: string; expires_at: string; server_time: string; submitted: boolean; score: number | null; max_score: number; questions: PaperQuestion[] }

export function AttemptPage() {
  const { attemptId = '' } = useParams();
  const query = useRpc<Attempt>('get_attempt', { p_attempt: attemptId }, { refetchOnWindowFocus: false });
  const submit = useCommand<void>(() => rpc('submit_attempt', { p_attempt: attemptId }));
  const [left, setLeft] = useState<number | null>(null);
  const data = query.data;

  useEffect(() => {
    if (!data || data.submitted) return setLeft(null);
    const skew = new Date(data.server_time).getTime() - Date.now();
    const tick = () => setLeft(Math.max(0, (new Date(data.expires_at).getTime() - Date.now() - skew) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [data]);
  // Time over: grade what was saved.
  useEffect(() => { if (left === 0 && data && !data.submitted && submit.isIdle) submit.mutate(); }, [left, data, submit]);

  return (
    <Query query={query}>
      {(a) => (
        <>
          <PageHeader title={a.title} crumbs={[['Placement prep', '/student/placement'], [a.title]]}
            actions={a.submitted ? <Badge tone="accent">Score {a.score} / {a.max_score}</Badge> : left != null && <Badge tone={left < 60 ? 'bad' : 'neutral'}>Time left {duration(left)}</Badge>} />
          <QuestionPaper key={String(a.submitted)} questions={a.questions} submitted={a.submitted}
            save={(id, selected, text) => rpc('save_placement_answer', { p_question: id, p_selected: selected, p_text: text })}
            onSubmit={() => submit.mutate()} submitting={submit.isPending} submitError={submit.error} />
        </>
      )}
    </Query>
  );
}
