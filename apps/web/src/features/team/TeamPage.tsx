import { useCallback, useEffect, useState } from 'react';
import { ROLES, type Role } from '@cutlist/contracts';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, Card, ConfirmDialog, ErrorBanner, Field, PageLoader } from '../../components/common/ui';

interface Members {
  members: { id: string; email: string; name: string; role: Role }[];
  invites: { email: string; role: Role; expiresAt: string }[];
}

const ROLE_HELP: Record<Role, string> = {
  owner: 'Everything, including billing',
  admin: 'Members and catalog',
  designer: 'Create and edit projects',
  workshop: 'View projects, download exports, record stock',
};

export function TeamPage() {
  const me = useSession((s) => s.me)!;
  const load0 = useSession((s) => s.load);
  const isAdmin = me.role === 'owner' || me.role === 'admin';
  const [data, setData] = useState<Members | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('designer');
  const [orgName, setOrgName] = useState(me.org.name);
  const [remove, setRemove] = useState<Members['members'][number] | null>(null);

  const load = useCallback(async () => {
    try { setData(await api<Members>('/v1/org/members')); } catch (e) { setError(errorMessage(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      {error && <ErrorBanner message={error} />}
      {isAdmin && (
        <Card title="Workspace">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/v1/org', { method: 'PATCH', body: { name: orgName } }); await load0(); }); }}>
            <div className="flex-1"><Field label="Workspace name" value={orgName} onChange={(e) => setOrgName(e.target.value)} /></div>
            <Button type="submit">Save</Button>
          </form>
        </Card>
      )}
      <Card title={`Members (plan allows ${me.entitlements.maxMembers})`}>
        {data === null ? <PageLoader /> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {data.members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2">
                <span className="flex-1"><strong>{m.name}</strong> <span className="text-slate-500">{m.email}</span></span>
                {me.role === 'owner' && m.id !== me.user.id ? (
                  <select aria-label={`Role for ${m.name}`} className="rounded border border-slate-300 px-2 py-1" value={m.role}
                    onChange={(e) => run(() => api(`/v1/org/members/${m.id}`, { method: 'PATCH', body: { role: e.target.value } }))}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                ) : <span className="text-slate-500">{m.role}</span>}
                {isAdmin && m.id !== me.user.id && <Button variant="ghost" className="text-red-700" onClick={() => setRemove(m)}>Remove</Button>}
              </li>
            ))}
            {data.invites.map((i) => (
              <li key={i.email} className="flex items-center gap-3 py-2 text-slate-500">
                <span className="flex-1">{i.email} (invited)</span><span>{i.role}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {isAdmin && (
        <Card title="Invite someone">
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/v1/org/invites', { method: 'POST', body: { email, role } }); setEmail(''); }); }}>
            <div className="flex-1"><Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            <label className="text-sm"><span className="mb-1 block font-medium">Role</span>
              <select className="rounded-md border border-slate-300 px-2 py-2" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.filter((r) => r !== 'owner').map((r) => <option key={r} value={r}>{r} — {ROLE_HELP[r]}</option>)}
              </select>
            </label>
            <Button type="submit" variant="primary">Send invite</Button>
          </form>
        </Card>
      )}
      <ConfirmDialog open={remove !== null} title="Remove member?" body={`${remove?.name} will lose access to this workspace immediately.`} confirmLabel="Remove" danger
        onCancel={() => setRemove(null)} onConfirm={() => { const m = remove!; setRemove(null); void run(() => api(`/v1/org/members/${m.id}`, { method: 'DELETE' })); }} />
    </div>
  );
}
