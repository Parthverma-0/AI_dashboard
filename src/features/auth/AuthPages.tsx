import { GraduationCap } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, ErrorNote, Field } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { rpc } from '../../services/api';
import { useAuth } from './AuthProvider';

function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2 font-semibold">
          <GraduationCap className="size-6 text-accent" aria-hidden /> Campus Intelligence
        </div>
        <div className="rounded-lg border border-line bg-surface p-6">
          <h1 className="mb-4 text-lg font-semibold">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

function useForm(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await action(); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return { busy, error, submit };
}

export function LoginPage() {
  const { me, session } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const form = useForm(async () => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  });
  if (session && me) return <Navigate to={`/${me.role}`} replace />;
  return (
    <AuthLayout title="Sign in">
      <form onSubmit={form.submit} className="space-y-3">
        <Field label="College email">
          <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorNote error={form.error} />
        <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Sign in</Button>
      </form>
      <p className="mt-4 text-xs text-muted">
        <Link className="underline" to="/forgot-password">Forgot your password?</Link> Accounts are created by your college administrator.
      </p>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const form = useForm(async () => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` });
    if (error) throw error;
    setSent(true);
  });
  return (
    <AuthLayout title="Reset your password">
      {sent ? <p>If an account exists for that address, a reset link is on its way.</p> : (
        <form onSubmit={form.submit} className="space-y-3">
          <Field label="College email">
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <ErrorNote error={form.error} />
          <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Send reset link</Button>
        </form>
      )}
      <p className="mt-4 text-xs"><Link className="underline" to="/login">Back to sign in</Link></p>
    </AuthLayout>
  );
}

/** Used for the emailed reset link and for the forced change of a temporary password. */
export function ResetPasswordPage() {
  const { session, me, refresh, signOut, ready } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const form = useForm(async () => {
    if (password.length < 10) throw new Error('Use at least 10 characters.');
    if (password !== confirm) throw new Error('The passwords do not match.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    await rpc('complete_password_change');
    await refresh();
    navigate(me ? `/${me.role}` : '/login', { replace: true });
  });
  if (ready && !session) {
    return (
      <AuthLayout title="Link expired">
        <p>This reset link is no longer valid. <Link className="underline" to="/forgot-password">Request a new one</Link>.</p>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={form.submit} className="space-y-3">
        <Field label="New password" hint="At least 10 characters">
          <input className="input" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Repeat new password">
          <input className="input" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <ErrorNote error={form.error} />
        <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Save password</Button>
        <Button variant="ghost" className="w-full" onClick={() => void signOut()}>Sign out</Button>
      </form>
    </AuthLayout>
  );
}

export function MessagePage({ title, message }: { title: string; message: string }) {
  const { session, signOut } = useAuth();
  return (
    <AuthLayout title={title}>
      <p className="mb-4">{message}</p>
      <div className="flex gap-2">
        <Link to="/" className="rounded-md border border-line px-3.5 py-2 font-medium">Go to dashboard</Link>
        {session && <Button onClick={() => void signOut()}>Sign out</Button>}
      </div>
    </AuthLayout>
  );
}
