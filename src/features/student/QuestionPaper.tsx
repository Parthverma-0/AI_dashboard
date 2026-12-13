import { useMutation } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, ErrorNote } from '../../components/ui';
import type { PaperQuestion } from '../../types/domain';

type Save = (questionId: string, selected: number[], text: string) => Promise<unknown>;

/** Renders an assigned paper. Each answer is persisted as soon as it changes. */
export function QuestionPaper({ questions, save, onSubmit, submitting, submitError, disabled, submitted, onQuestion }:
  { questions: PaperQuestion[]; save: Save; onSubmit: () => void; submitting: boolean; submitError: unknown; disabled?: boolean; submitted: boolean;
    /** When given, questions are shown one at a time and the visible one is reported. */
    onQuestion?: (position: number) => void }) {
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const answered = useRef(new Set(questions.filter((q) => q.selected.length || q.text_answer).map((q) => q.id)));
  const [count, setCount] = useState(answered.current.size);
  const saving = Object.values(pending).some(Boolean);
  const [at, setAt] = useState(0);
  const paged = !!onQuestion && !submitted;
  const position = paged ? questions[at]?.position : undefined;
  const report = useRef(onQuestion);
  report.current = onQuestion;
  useEffect(() => { if (position !== undefined) report.current?.(position); }, [position]);

  return (
    <div className="space-y-3">
      {paged && (
        <nav aria-label="Questions" className="flex flex-wrap gap-1.5">
          {questions.map((q, i) => (
            <button key={q.id} type="button" onClick={() => setAt(i)} aria-current={i === at ? 'step' : undefined}
              aria-label={`Go to question ${q.position}${answered.current.has(q.id) ? ', answered' : ''}`}
              className={`size-9 rounded-md border text-sm font-medium ${answered.current.has(q.id) ? 'border-good bg-green-50 text-good' : 'border-line bg-surface text-muted'} ${i === at ? 'ring-2 ring-accent' : ''}`}>
              {q.position}
            </button>
          ))}
        </nav>
      )}
      {questions.map((q, i) => (
        <div key={q.id} hidden={paged && i !== at}>
          <Question q={q} save={save} disabled={disabled || submitted}
            onState={(busy, hasAnswer) => {
              setPending((p) => ({ ...p, [q.id]: busy }));
              if (hasAnswer) answered.current.add(q.id); else answered.current.delete(q.id);
              setCount(answered.current.size);
            }} />
        </div>
      ))}
      {paged && (
        <div className="flex justify-between">
          <Button disabled={at === 0} onClick={() => setAt(at - 1)}>Previous question</Button>
          <Button disabled={at === questions.length - 1} onClick={() => setAt(at + 1)}>Next question</Button>
        </div>
      )}
      {!submitted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-4">
          <span className="text-muted" role="status">{count} of {questions.length} answered{saving ? ' · saving…' : count ? ' · saved' : ''}</span>
          <Button variant="primary" busy={submitting} disabled={disabled || saving}
            onClick={() => { if (count === questions.length || confirm(`${questions.length - count} question(s) are unanswered. Submit anyway?`)) onSubmit(); }}>
            Submit answers
          </Button>
        </div>
      )}
      <ErrorNote error={submitError} />
    </div>
  );
}

/** The first paragraph is the question; anything after a blank line is code. */
function Prompt({ text }: { text: string }) {
  const [question, ...code] = text.split('\n\n');
  return (
    <div className="mb-3">
      <p className="whitespace-pre-wrap">{question}</p>
      {code.length > 0 && <pre className="mt-2 overflow-x-auto rounded-md border border-line bg-canvas p-3 font-mono text-[13px]">{code.join('\n\n')}</pre>}
    </div>
  );
}

function Question({ q, save, disabled, onState }:
  { q: PaperQuestion; save: Save; disabled?: boolean; onState: (saving: boolean, hasAnswer: boolean) => void }) {
  const [selected, setSelected] = useState(q.selected);
  const [text, setText] = useState(q.text_answer);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Mutations pause while offline and resume on reconnect; saves run in order.
  const mutation = useMutation({
    scope: { id: q.id },
    mutationFn: (v: { selected: number[]; text: string }) => save(q.id, v.selected, v.text),
    retry: (n, error) => n < 3 && /fetch|network/i.test(error.message),
  });
  useEffect(() => { onStateRef.current(mutation.isPending, selected.length > 0 || text.trim() !== ''); }, [mutation.isPending, selected, text]);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  useEffect(() => () => clearTimeout(timer.current), []);

  const choose = (key: number) => {
    const next = q.type === 'mcq' ? [key] : selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key];
    setSelected(next);
    mutation.mutate({ selected: next, text });
  };
  const type = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => mutation.mutate({ selected, text: value }), 500);
  };
  const fb = q.feedback;

  return (
    <fieldset className="rounded-lg border border-line bg-surface p-4" disabled={disabled}>
      <legend className="sr-only">Question {q.position}</legend>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="font-semibold text-ink">Question {q.position}</span>
        <Badge>{q.difficulty}</Badge><span>{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
        {q.type === 'msq' && <span>Select all that apply</span>}
        {fb && <Badge tone={fb.is_correct ? 'good' : 'bad'}>{fb.is_correct ? <Check className="size-3" /> : <X className="size-3" />}{fb.is_correct ? 'Correct' : 'Incorrect'}</Badge>}
      </div>
      <Prompt text={q.prompt} />
      {q.type === 'short' ? (
        <input className="input max-w-md" aria-label={`Answer to question ${q.position}`} value={text} maxLength={2000}
          onChange={(e) => type(e.target.value)} onBlur={() => { clearTimeout(timer.current); if (!disabled && text !== q.text_answer) mutation.mutate({ selected, text }); }} />
      ) : (
        <div className="space-y-1.5">
          {q.options.map((o) => (
            <label key={o.key} className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 ${fb?.correct_options.includes(o.key) ? 'border-good bg-green-50' : selected.includes(o.key) ? 'border-accent bg-accent-soft' : 'border-line'}`}>
              <input type={q.type === 'mcq' ? 'radio' : 'checkbox'} name={q.id} checked={selected.includes(o.key)} onChange={() => choose(o.key)} />
              <span>{o.text}</span>
            </label>
          ))}
        </div>
      )}
      {fb && (
        <p className="mt-2 text-xs text-muted">
          {q.type === 'short' && !fb.is_correct && <>Expected: <strong>{fb.accepted_answers.join(' / ')}</strong>. </>}
          {fb.explanation}
        </p>
      )}
      {mutation.error && <div className="mt-2"><ErrorNote error={mutation.error} retry={() => mutation.mutate({ selected, text })} /></div>}
    </fieldset>
  );
}
