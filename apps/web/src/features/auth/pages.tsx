import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, ErrorBanner, Field } from '../../components/common/ui';
import { AuthLayout } from './AuthLayout';

const email = z.email('Enter a valid email address.');
const password = z.string().min(10, 'Use at least 10 characters.');

function useAfterSignIn() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const load = useSession((s) => s.load);
  return async () => {
    await load();
    const next = params.get('next');
    const plan = params.get('plan');
    // A plan picked on the pricing page continues to billing after sign-up.
    const target = next && next.startsWith('/app') ? next : plan && /^[a-z]+$/.test(plan) ? `/app/billing?plan=${plan}` : '/app';
    navigate(target, { replace: true });
  };
}

export function LoginPage() {
  const after = useAfterSignIn();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(z.object({ email, password: z.string().min(1, 'Enter your password.') })) });
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await api('/v1/auth/login', { method: 'POST', body: v });
      await after();
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  return (
    <AuthLayout title="Sign in" footer={<>New here? <Link className="text-accent2" to="/register">Create a workspace</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <ErrorBanner message={error} />}
        <Field label="Email" type="email" autoComplete="email" {...form.register('email')} error={form.formState.errors.email?.message} />
        <Field label="Password" type="password" autoComplete="current-password" {...form.register('password')} error={form.formState.errors.password?.message} />
        <Button type="submit" variant="primary" className="w-full" busy={form.formState.isSubmitting}>Sign in</Button>
        <p className="text-center text-xs"><Link className="text-accent2" to="/forgot-password">Forgot your password?</Link></p>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const after = useAfterSignIn();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(z.object({ name: z.string().trim().min(1, 'Enter your name.'), email, password, workspaceName: z.string().trim().min(1, 'Name your workspace.') })),
  });
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await api('/v1/auth/register', { method: 'POST', body: v });
      await after();
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  const err = form.formState.errors;
  return (
    <AuthLayout title="Create your workspace" footer={<>Already have an account? <Link className="text-accent2" to="/login">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <ErrorBanner message={error} />}
        <Field label="Your name" autoComplete="name" {...form.register('name')} error={err.name?.message} />
        <Field label="Workshop or company name" {...form.register('workspaceName')} error={err.workspaceName?.message} />
        <Field label="Email" type="email" autoComplete="email" {...form.register('email')} error={err.email?.message} />
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 10 characters." {...form.register('password')} error={err.password?.message} />
        <Button type="submit" variant="primary" className="w-full" busy={form.formState.isSubmitting}>Create workspace</Button>
        <p className="text-center text-xs text-muted">
          By creating a workspace you agree to the <Link className="text-accent2 hover:underline" to="/terms">Terms</Link> and <Link className="text-accent2 hover:underline" to="/privacy">Privacy Policy</Link>.
        </p>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<'working' | 'done' | string>('working');
  useEffect(() => {
    api('/v1/auth/verify-email', { method: 'POST', body: { token: params.get('token') ?? '' } })
      .then(() => setState('done'))
      .catch((e) => setState(errorMessage(e)));
  }, [params]);
  return (
    <AuthLayout title="Confirm email">
      {state === 'working' && <p className="text-sm text-muted">Confirming…</p>}
      {state === 'done' && <p className="text-sm">Your email is confirmed. <Link className="text-accent2" to="/app">Continue</Link></p>}
      {state !== 'working' && state !== 'done' && <ErrorBanner message={state} />}
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm({ resolver: zodResolver(z.object({ email })) });
  const submit = form.handleSubmit(async (v) => {
    await api('/v1/auth/password-reset/request', { method: 'POST', body: v });
    setSent(true);
  });
  return (
    <AuthLayout title="Reset your password" footer={<Link className="text-accent2" to="/login">Back to sign in</Link>}>
      {sent ? (
        <p className="text-sm text-muted">If an account exists for that email, a reset link is on its way. It works for one hour.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Email" type="email" {...form.register('email')} error={form.formState.errors.email?.message} />
          <Button type="submit" variant="primary" className="w-full" busy={form.formState.isSubmitting}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(z.object({ password })) });
  const submit = form.handleSubmit(async (v) => {
    try {
      await api('/v1/auth/password-reset/confirm', { method: 'POST', body: { token: params.get('token') ?? '', password: v.password } });
      navigate('/login');
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <ErrorBanner message={error} />}
        <Field label="New password" type="password" autoComplete="new-password" {...form.register('password')} error={form.formState.errors.password?.message} />
        <Button type="submit" variant="primary" className="w-full" busy={form.formState.isSubmitting}>Save password</Button>
      </form>
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const after = useAfterSignIn();
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(z.object({ name: z.string().trim().optional(), password: z.string().min(1, 'Enter a password.') })) });
  const submit = form.handleSubmit(async (v) => {
    try {
      await api('/v1/invites/accept', { method: 'POST', body: { token: params.get('token') ?? '', name: v.name || undefined, password: v.password } });
      await after();
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  return (
    <AuthLayout title="Join the workspace">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <ErrorBanner message={error} />}
        <p className="text-sm text-muted">New to Panelura? Enter your name and choose a password. Already have an account? Just enter your password.</p>
        <Field label="Your name (new accounts)" {...form.register('name')} />
        <Field label="Password" type="password" {...form.register('password')} error={form.formState.errors.password?.message} />
        <Button type="submit" variant="primary" className="w-full" busy={form.formState.isSubmitting}>Join</Button>
      </form>
    </AuthLayout>
  );
}
