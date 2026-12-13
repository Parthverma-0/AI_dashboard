import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import CodeMirror from '@uiw/react-codemirror';
import { Check, Play, Send, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Markdown } from '../../components/Markdown';
import { Badge, Button, Card, ErrorNote, Query } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import { rpc, useCommand, useRpc } from '../../services/api';
import { createBrowserRunner, LANGUAGES, type Language, type RunResult } from '../execution/runner';

interface Test { id: string; stdin: string; hidden: boolean; expected: string | null }
interface Problem {
  id: string; title: string; statement_md: string; difficulty: string; marks: number; time_limit_ms: number;
  starter_javascript: string; starter_python: string; tests: Test[];
  submissions: { id: string; language: Language; passed: number; total: number; score: number; source: string; created_at: string }[];
}
interface Graded { passed: number; total: number; score: number; results: { test_id: string; passed: boolean; hidden: boolean }[] }

const tidy = (s: string) => s.replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');

export function CodingWorkspace({ problemId, activityId, locked }:
  { problemId: string; activityId?: string; locked?: string }) {
  const query = useRpc<Problem>('get_coding_problem', { p_problem: problemId, p_activity: activityId ?? null }, { refetchOnWindowFocus: false });
  return <Query query={query}>{(p) => <Editor key={p.id} problem={p} activityId={activityId} locked={locked} />}</Query>;
}

const draftKey = (problem: string, activity: string | undefined, language: Language) => `draft:${activity ?? 'practice'}:${problem}:${language}`;

function Editor({ problem, activityId, locked }: { problem: Problem; activityId?: string; locked?: string }) {
  const runner = useMemo(createBrowserRunner, []);
  useEffect(() => () => runner.dispose(), [runner]);

  const [language, setLanguage] = useState<Language>(problem.submissions[0]?.language ?? 'python');
  const starter = (l: Language) => (l === 'python' ? problem.starter_python : problem.starter_javascript);
  // Drafts survive refreshes and dropped connections.
  const load = (l: Language) => localStorage.getItem(draftKey(problem.id, activityId, l))
    ?? problem.submissions.find((s) => s.language === l)?.source ?? starter(l);
  const [source, setSource] = useState(() => load(language));
  const [output, setOutput] = useState<{ test: Test; result: RunResult }[] | null>(null);
  const [custom, setCustom] = useState('');
  const [customResult, setCustomResult] = useState<RunResult | null>(null);
  const [running, setRunning] = useState<'tests' | 'custom' | null>(null);
  const [runError, setRunError] = useState<unknown>(null);
  const started = useRef(false);

  const edit = (value: string) => {
    started.current = true;
    setSource(value);
    localStorage.setItem(draftKey(problem.id, activityId, language), value);
  };

  const execute = async (inputs: string[]) => {
    setRunError(null);
    return runner.run(language, source, inputs, problem.time_limit_ms);
  };

  const run = async (kind: 'tests' | 'custom') => {
    setRunning(kind);
    try {
      if (kind === 'custom') setCustomResult((await execute([custom]))[0]!);
      else {
        const tests = problem.tests.filter((t) => !t.hidden);
        const results = await execute(tests.map((t) => t.stdin));
        setOutput(tests.map((test, i) => ({ test, result: results[i]! })));
      }
    } catch (error) { setRunError(error); } finally { setRunning(null); }
  };

  const submit = useCommand<void, Graded>(async () => {
    const results = await execute(problem.tests.map((t) => t.stdin));
    return rpc<Graded>('submit_code', {
      p_problem: problem.id, p_activity: activityId ?? null, p_language: language, p_source: source,
      p_outputs: problem.tests.map((t, i) => ({ test_id: t.id, output: results[i]!.output, error: results[i]!.error })),
    });
  });

  const busy = running !== null || submit.isPending;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card title={problem.title} actions={<><Badge>{problem.difficulty}</Badge><Badge>{problem.marks} marks</Badge></>}>
        <Markdown>{problem.statement_md}</Markdown>
        <p className="mt-3 text-xs text-muted">
          Read from standard input and print to standard output. Time limit {problem.time_limit_ms / 1000}s per test.
          {' '}{problem.tests.filter((t) => t.hidden).length} hidden tests are also checked on submit.
        </p>
        {problem.submissions.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1 text-xs font-semibold text-muted">Your recent submissions</h3>
            <ul className="divide-y divide-line text-xs">
              {problem.submissions.slice(0, 5).map((s) => (
                <li key={s.id} className="flex justify-between py-1.5">
                  <span>{formatDateTime(s.created_at)} · {s.language}</span>
                  <Badge tone={s.passed === s.total ? 'good' : 'warn'}>{s.passed}/{s.total} passed</Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <div className="min-w-0 space-y-4">
        <Card flush title={
          <select className="input py-1" aria-label="Language" value={language} disabled={busy}
            onChange={(e) => { const l = e.target.value as Language; setLanguage(l); setSource(load(l)); setOutput(null); setCustomResult(null); submit.reset(); }}>
            {LANGUAGES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        } actions={<>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => edit(starter(language))}>Reset code</Button>
          <Button size="sm" busy={running === 'tests'} disabled={busy} onClick={() => void run('tests')}><Play className="size-3.5" /> Run examples</Button>
          <Button size="sm" variant="primary" busy={submit.isPending} disabled={busy || !!locked} onClick={() => submit.mutate()}><Send className="size-3.5" /> Submit</Button>
        </>}>
          <CodeMirror value={source} height="340px" onChange={edit} extensions={[language === 'python' ? python() : javascript()]}
            aria-label="Code editor" basicSetup={{ tabSize: 4 }} />
        </Card>

        {locked && <p className="rounded-md border border-warn/30 bg-amber-50 px-3 py-2 text-warn">{locked}</p>}
        <ErrorNote error={runError ?? submit.error} />
        {busy && language === 'python' && <p className="text-xs text-muted" role="status">The first Python run loads the interpreter and can take a few seconds.</p>}

        {submit.data && (
          <Card title={`Submission: ${submit.data.passed} of ${submit.data.total} tests passed · ${submit.data.score} marks`}>
            <ul className="flex flex-wrap gap-2">
              {submit.data.results.map((r, i) => (
                <li key={r.test_id}><Badge tone={r.passed ? 'good' : 'bad'}>{r.passed ? <Check className="size-3" /> : <X className="size-3" />} Test {i + 1}{r.hidden ? ' (hidden)' : ''}</Badge></li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">Scores from in-browser runs are provisional: your teacher can review the code.</p>
          </Card>
        )}

        {output && (
          <Card title="Example results" flush>
            {output.map(({ test, result }, i) => {
              const ok = !result.error && tidy(result.output) === tidy(test.expected ?? '');
              return (
                <div key={test.id} className="border-b border-line p-3 last:border-0">
                  <div className="mb-2 flex items-center gap-2"><Badge tone={ok ? 'good' : 'bad'}>{ok ? 'Passed' : 'Failed'}</Badge><span className="text-xs text-muted">Example {i + 1} · {result.ms} ms</span></div>
                  <div className="grid gap-2 font-mono text-xs sm:grid-cols-3">
                    <Block label="Input" text={test.stdin} />
                    <Block label="Expected" text={test.expected ?? ''} />
                    <Block label="Your output" text={result.output} />
                  </div>
                  {result.error && <pre className="mt-2 overflow-x-auto rounded bg-red-50 p-2 text-xs text-bad">{result.error}</pre>}
                </div>
              );
            })}
          </Card>
        )}

        <Card title="Try your own input" actions={<Button size="sm" busy={running === 'custom'} disabled={busy} onClick={() => void run('custom')}>Run</Button>}>
          <textarea className="input h-20 font-mono text-xs" aria-label="Custom input" value={custom} onChange={(e) => setCustom(e.target.value)} />
          {customResult && (
            <div className="mt-2 font-mono text-xs">
              <Block label="Output" text={customResult.output} />
              {customResult.error && <pre className="mt-2 overflow-x-auto rounded bg-red-50 p-2 text-bad">{customResult.error}</pre>}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Block({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 font-sans text-muted">{label}</div>
      <pre className="max-h-40 overflow-auto rounded border border-line bg-canvas p-2 whitespace-pre-wrap">{text || ' '}</pre>
    </div>
  );
}
