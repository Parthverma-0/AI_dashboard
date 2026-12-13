import { AlertCircle, ChevronRight, Inbox, Loader2, X } from 'lucide-react';
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../lib/format';

const BUTTON = {
  primary: 'bg-accent text-white hover:bg-accent-strong border-transparent',
  secondary: 'bg-surface text-ink border-line hover:bg-canvas',
  danger: 'bg-surface text-bad border-line hover:bg-red-50',
  ghost: 'border-transparent text-muted hover:bg-black/5 hover:text-ink',
};

export function Button({ variant = 'secondary', size = 'md', busy, className = '', children, disabled, type = 'button', ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON; size?: 'sm' | 'md'; busy?: boolean }) {
  return (
    <button type={type} disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm'} ${BUTTON[variant]} ${className}`}
      {...rest}>
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Card({ title, actions, children, className = '', flush }:
  { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`rounded-lg border border-line bg-surface ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, crumbs, actions }:
  { title: string; subtitle?: ReactNode; crumbs?: [string, string?][]; actions?: ReactNode }) {
  return (
    <div className="mb-5">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted">
          {crumbs.map(([label, to], i) => (
            <span key={label + i} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3" aria-hidden />}
              {to ? <Link className="hover:text-ink hover:underline" to={to}>{label}</Link> : <span>{label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-muted">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    </div>
  );
}

const TONES = {
  neutral: 'bg-canvas text-muted border-line',
  accent: 'bg-accent-soft text-accent border-accent/20',
  good: 'bg-green-50 text-good border-good/20',
  warn: 'bg-amber-50 text-warn border-warn/20',
  bad: 'bg-red-50 text-bad border-bad/20',
};

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}

export const STATUS: Record<string, [keyof typeof TONES, string]> = {
  pending: ['neutral', 'Pending'], in_progress: ['accent', 'In progress'], completed: ['good', 'Completed'],
  not_started: ['neutral', 'Not started'], submitted: ['good', 'Submitted'],
  live: ['accent', 'Live'], ended: ['neutral', 'Ended'], active: ['accent', 'Active'], paused: ['warn', 'Paused'],
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const [tone, label] = STATUS[status ?? ''] ?? ['neutral', status ?? '—'];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}

export function ProgressBar({ done, total, label }: { done: number; total: number; label?: string }) {
  const value = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex min-w-32 items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded bg-line" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
        <div className="h-full bg-accent" style={{ width: `${value}%` }} />
      </div>
      <span className="w-16 text-right text-xs tabular-nums text-muted">{done}/{total}</span>
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-10 text-muted" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <Inbox className="mb-2 size-6 text-muted" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1 max-w-md text-muted">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-bad/30 bg-red-50 px-3 py-2 text-bad">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="flex-1">{errorMessage(error)}</span>
      {retry && <button type="button" className="font-medium underline" onClick={retry}>Retry</button>}
    </div>
  );
}

/** Loading and error handling for a query; renders children only with data. */
export function Query<T>({ query, children }:
  { query: { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) {
    return (
      <>
        {!!query.error && <div className="mb-3"><ErrorNote error={query.error} retry={() => void query.refetch()} /></div>}
        {children(query.data)}
      </>
    );
  }
  if (query.error) return <ErrorNote error={query.error} retry={() => void query.refetch()} />;
  return <Spinner />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={`m-auto max-h-[90vh] w-[calc(100%-2rem)] rounded-lg border border-line bg-surface p-0 text-ink backdrop:bg-black/40 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">{title}</h2>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
      </header>
      <div className="p-4">{children}</div>
    </dialog>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map(([key, label]) => (
        <button key={key} role="tab" type="button" aria-selected={value === key} onClick={() => onChange(key)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap ${value === key ? 'border-accent font-medium text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
