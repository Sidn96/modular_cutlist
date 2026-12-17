import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, Card, ErrorBanner } from '../../components/common/ui';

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
          <dt className="text-slate-500">Name</dt><dd className="col-span-2">{me.user.name}</dd>
          <dt className="text-slate-500">Email</dt><dd className="col-span-2">{me.user.email} {me.user.emailVerified ? '✓ confirmed' : '(not confirmed)'}</dd>
        </dl>
        {!me.user.emailVerified && <Button className="mt-3" onClick={async () => { await api('/v1/auth/resend-verification', { method: 'POST' }); setMsg('Confirmation email sent.'); }}>Resend confirmation email</Button>}
        {msg && <p className="mt-2 text-sm text-green-700">{msg}</p>}
      </Card>
      <Card title="Password">
        <p className="text-sm text-slate-600">To change your password, sign out and use “Forgot your password?”. A reset signs you out everywhere.</p>
      </Card>
      {workspaces.length > 1 && (
        <Card title="Workspaces">
          <ul className="divide-y divide-slate-100 text-sm">
            {workspaces.map((w) => (
              <li key={w.id} className="flex items-center gap-3 py-2">
                <span className="flex-1">{w.name} <span className="text-slate-500">({w.role})</span></span>
                {w.current ? <span className="text-xs text-green-700">current</span> : (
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
