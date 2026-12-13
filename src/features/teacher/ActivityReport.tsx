import { useState } from 'react';
import { DataTable } from '../../components/DataTable';
import { Badge, Button, Card, EmptyState, ErrorNote, Modal, Query, StatusBadge } from '../../components/ui';
import { percentText, ratio } from '../../lib/format';
import { rpc, useCommand, useRpc } from '../../services/api';

interface Report {
  questions: { question_id: string; prompt: string; topic: string; type: string; difficulty: string; assigned: number; answered: number; correct: number; graded: number }[];
  students: { id: string; name: string; roll_no: string; status: string; score: number | null; max_score: number }[];
}

export function ActivityReport({ activityId, kind }: { activityId: string; kind: string }) {
  const query = useRpc<Report>('activity_report', { p_activity: activityId }, { refetchInterval: 15_000 });
  const [student, setStudent] = useState<string | null>(null);
  return (
    <Query query={query}>
      {(d) => (
        <div className="space-y-4">
          {kind === 'quiz' && (
            <Card title="Question-wise accuracy" flush>
              <DataTable rows={d.questions} rowKey={(q) => q.question_id} empty="No questions"
                columns={[
                  { header: 'Question (sample variant)', value: (q) => q.prompt, cell: (q) => <span className="line-clamp-2 max-w-xl">{q.prompt}</span> },
                  { header: 'Difficulty', value: (q) => q.difficulty, cell: (q) => <Badge>{q.difficulty}</Badge> },
                  { header: 'Assigned', align: 'right', value: (q) => q.assigned, cell: (q) => q.assigned },
                  { header: 'Answered', align: 'right', value: (q) => q.answered, cell: (q) => q.answered },
                  { header: 'Accuracy', align: 'right', value: (q) => (q.graded ? q.correct / q.graded : null), cell: (q) => (q.graded ? `${ratio(q.correct, q.graded)}%` : 'Not graded') },
                ]} />
            </Card>
          )}
          <Card title="Students" flush>
            <DataTable rows={d.students} rowKey={(s) => s.id} searchable empty="No participants"
              columns={[
                { header: 'Student ID', value: (s) => s.roll_no, cell: (s) => s.roll_no },
                { header: 'Name', value: (s) => s.name, cell: (s) => s.name },
                { header: 'Status', value: (s) => s.status, cell: (s) => <StatusBadge status={s.status} /> },
                { header: 'Score', align: 'right', value: (s) => s.score, cell: (s) => (s.score == null ? '—' : `${s.score} / ${s.max_score} (${percentText(ratio(s.score, s.max_score))})`) },
                { header: '', cell: (s) => <Button size="sm" onClick={() => setStudent(s.id)}>View work</Button> },
              ]} />
          </Card>
          {student && <StudentWork activityId={activityId} studentId={student} onClose={() => setStudent(null)} />}
        </div>
      )}
    </Query>
  );
}

interface Work {
  name: string;
  answers: { id: string; prompt: string; type: string; marks: number; response: string; expected: string; answered: boolean; score: number | null; overridden: boolean }[];
  submissions: { id: string; language: string; source: string; passed: number; total: number; score: number; reviewed: boolean; created_at: string }[];
}

export function StudentWork({ activityId, studentId, onClose }: { activityId: string; studentId: string; onClose: () => void }) {
  const query = useRpc<Work>('student_work', { p_activity: activityId, p_student: studentId });
  const grade = useCommand<{ fn: string; args: Record<string, unknown> }>((v) => rpc(v.fn, v.args));
  return (
    <Modal title={query.data ? `${query.data.name}: submitted work` : 'Submitted work'} onClose={onClose} wide>
      <ErrorNote error={grade.error} />
      <Query query={query}>
        {(w) => !w.answers.length && !w.submissions.length ? <EmptyState title="Nothing submitted yet" /> : (
          <div className="space-y-3">
            {w.answers.map((a, i) => (
              <div key={a.id} className="rounded-md border border-line p-3">
                <p className="font-medium">{i + 1}. {a.prompt}</p>
                <p className="mt-1">Answer: {a.answered ? a.response || '(blank)' : 'Not answered'}</p>
                <p className="text-muted">Expected: {a.expected}</p>
                {a.answered && <ScoreEditor key={String(a.score)} score={a.score} max={a.marks} edited={a.overridden} busy={grade.isPending}
                  onSave={(n) => grade.mutate({ fn: 'grade_answer', args: { p_session_question: a.id, p_score: n } })} />}
              </div>
            ))}
            {w.submissions.map((s, i) => (
              <div key={s.id} className="rounded-md border border-line p-3">
                <p className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge tone={s.passed === s.total ? 'good' : 'warn'}>{s.passed}/{s.total} tests</Badge> <span className="text-muted">{s.language}</span>
                  {i === 0 && <Badge>Latest</Badge>}
                </p>
                <pre className="max-h-72 overflow-auto rounded bg-canvas p-2 font-mono text-xs">{s.source}</pre>
                <ScoreEditor key={s.score} score={s.score} edited={s.reviewed} busy={grade.isPending}
                  onSave={(n) => grade.mutate({ fn: 'review_submission', args: { p_submission: s.id, p_score: n } })} />
              </div>
            ))}
          </div>
        )}
      </Query>
    </Modal>
  );
}

function ScoreEditor({ score, max, edited, busy, onSave }: { score: number | null; max?: number; edited: boolean; busy: boolean; onSave: (n: number) => void }) {
  const [value, setValue] = useState(score == null ? '' : String(score));
  return (
    <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); onSave(Number(value)); }}>
      <label className="flex items-center gap-2 text-xs text-muted">Score {max != null && `(max ${max})`}
        <input className="input w-24 py-1" type="number" step="0.5" min="0" max={max} required value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <Button size="sm" type="submit" disabled={busy}>Set score</Button>
      {edited && <Badge tone="accent">Set by teacher</Badge>}
    </form>
  );
}
