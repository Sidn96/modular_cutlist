import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import type { VerificationEmailState } from '@panelura/contracts';
import { Button, Card, ErrorBanner, Field, Notice } from '../../components/common/ui';
import { verificationMessage } from '../../components/layout/VerifyBanner';

export function ProfilePage() {
  const { me, load } = useSession();
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string; role: string; current: boolean }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<typeof workspaces>('/v1/me/workspaces').then(setWorkspaces).catch((e) => setError(errorMessage(e))); }, []);
  if (!me) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      {error && <ErrorBanner message={error} />}
      <Card title="Profile">
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <dt className="text-muted">Name</dt><dd className="col-span-2">{me.user.name}</dd>
          <dt className="text-muted">Email</dt><dd className="col-span-2">{me.user.email} {me.user.emailVerified ? '✓ confirmed' : '(not confirmed)'}</dd>
        </dl>
        {!me.user.emailVerified && <p className="mt-3 text-xs text-muted">{verificationMessage(me.user.email, me.verificationEmail).text}</p>}
        {!me.user.emailVerified && <Button className="mt-3" onClick={async () => {
          setMsg(null); setError(null);
          try {
            const r = await api<{ verificationEmail: VerificationEmailState | null }>('/v1/auth/resend-verification', { method: 'POST' });
            setMsg(verificationMessage(me.user.email, r.verificationEmail).text);
            await load();
          } catch (e) { setError(errorMessage(e)); }
        }}>Send a new confirmation link</Button>}
        {msg && <p className="mt-2 text-sm text-muted">{msg}</p>}
      </Card>
      <ChangePassword />
      {workspaces.length > 1 && (
        <Card title="Workspaces">
          <ul className="divide-y divide-line text-sm">
            {workspaces.map((w) => (
              <li key={w.id} className="flex items-center gap-3 py-2">
                <span className="flex-1">{w.name} <span className="text-muted">({w.role})</span></span>
                {w.current ? <span className="text-xs text-success">current</span> : (
                  <Button onClick={async () => { await api('/v1/auth/switch-workspace', { method: 'POST', body: { orgId: w.id } }); await load(); navigate('/app'); }}>Switch</Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = next.length > 0 && next.length < 10;
  return (
    <Card title="Password">
      <form className="grid max-w-md gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null); setDone(false);
        try {
          await api('/v1/auth/change-password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
          setDone(true); setCurrent(''); setNext('');
        } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
      }}>
        {error && <ErrorBanner message={error} />}
        {done && <Notice tone="success">Password changed. Other devices have been signed out.</Notice>}
        <Field label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <Field label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." error={tooShort ? 'Use at least 10 characters.' : undefined} value={next} onChange={(e) => setNext(e.target.value)} required />
        <div><Button type="submit" variant="primary" busy={busy} disabled={!current || next.length < 10}>Change password</Button></div>
      </form>
    </Card>
  );
}
