import { useCallback, useEffect, useState } from 'react';
import { fmtRupees } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { Badge, Button, Card, ConfirmDialog, ErrorBanner, PageLoader } from '../../components/common/ui';

type Tab = 'overview' | 'users' | 'workspaces' | 'webhooks' | 'emails' | 'audit';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['users', 'Users'], ['workspaces', 'Workspaces'], ['webhooks', 'Webhooks'], ['emails', 'Email log'], ['audit', 'Audit']];
const when = (s: string | null) => (s ? new Date(s).toLocaleString('en-IN') : '—');

/** Operator console. The API returns 404 to anyone without platform-admin rights. */
export function AdminPage() {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <div className="mx-auto max-w-7xl space-y-4 p-6">
      <div>
        <p className="eyebrow">Operations</p>
        <h1 className="mt-1 text-2xl font-semibold">Admin</h1>
      </div>
      <nav className="tabs glass w-fit" role="tablist">
        {TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{l}</button>)}
      </nav>
      {tab === 'overview' && <Overview />}
      {tab === 'users' && <Users />}
      {tab === 'workspaces' && <Workspaces />}
      {tab === 'webhooks' && <Webhooks />}
      {tab === 'emails' && <Emails />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function useData<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => { setError(null); api<T>(url).then(setData).catch((e) => setError(errorMessage(e))); }, [url]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

function Overview() {
  const o = useData<Record<string, unknown> & { subscriptionsByPlan: Record<string, number>; subscriptionsByStatus: Record<string, number>; mrrPaise: number }>('/v1/admin/overview');
  const h = useData<{ database: { ok: boolean; latencyMs: number }; engine: string; environment: string; payments: { mode: string } | null; email: { provider: string; delivers: boolean; deliveryEvents: boolean }; storage: string; uptimeSeconds: number }>('/v1/admin/health');
  if (o.error || h.error) return <ErrorBanner message={o.error ?? h.error!} />;
  if (!o.data || !h.data) return <PageLoader />;
  const d = o.data;
  const stat = (label: string, value: string | number, tone?: 'danger') => (
    <div className="rounded-[14px] border border-line bg-surface p-4"><p className="eyebrow">{label}</p><p className={`tnum mt-2 text-2xl font-semibold ${tone === 'danger' && Number(value) > 0 ? 'text-danger' : ''}`}>{value}</p></div>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stat('Users', d.users as number)}{stat('Unverified', d.unverifiedUsers as number)}{stat('Workspaces', d.workspaces as number)}
        {stat('MRR (est.)', fmtRupees(d.mrrPaise))}{stat('Past due', d.pastDue as number, 'danger')}{stat('Failed webhooks', d.failedWebhooks as number, 'danger')}
        {stat('Failed emails 24h', d.failedEmails24h as number, 'danger')}{stat('Failed exports 24h', d.failedExports24h as number, 'danger')}{stat('Projects', d.projects as number)}
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="By effective plan"><ul className="tnum space-y-1 text-sm">{Object.entries(d.subscriptionsByPlan).map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize">{k}</span><span>{v}</span></li>)}</ul></Card>
        <Card title="By status"><ul className="tnum space-y-1 text-sm">{Object.entries(d.subscriptionsByStatus).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k}</span><span>{v}</span></li>)}</ul></Card>
        <Card title="System health">
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted">Database</dt><dd>{h.data.database.ok ? <Badge tone="success">OK · {h.data.database.latencyMs} ms</Badge> : <Badge tone="danger">Down</Badge>}</dd>
            <dt className="text-muted">Environment</dt><dd>{h.data.environment}</dd>
            <dt className="text-muted">Engine</dt><dd className="tnum">{h.data.engine}</dd>
            <dt className="text-muted">Payments</dt><dd>{h.data.payments ? `Razorpay (${h.data.payments.mode})` : <Badge tone="warning">Not configured</Badge>}</dd>
            <dt className="text-muted">Email</dt><dd>{h.data.email.delivers ? h.data.email.provider : <Badge tone="warning">{h.data.email.provider} (no delivery)</Badge>}</dd>
            <dt className="text-muted">Delivery events</dt><dd>{h.data.email.deliveryEvents ? 'On' : 'Off'}</dd>
            <dt className="text-muted">Storage</dt><dd>{h.data.storage}</dd>
            <dt className="text-muted">Uptime</dt><dd className="tnum">{Math.round(h.data.uptimeSeconds / 60)} min</dd>
          </dl>
        </Card>
      </div>
    </div>
  );
}

function Search({ onSearch }: { onSearch: (q: string) => void }) {
  const [q, setQ] = useState('');
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); onSearch(q); }}>
      <input aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-72 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm" />
      <Button type="submit">Search</Button>
    </form>
  );
}

type Suspendable = { kind: 'users' | 'workspaces'; id: string; label: string; suspend: boolean } | null;
function SuspendDialog({ target, onDone }: { target: Suspendable; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog open={target !== null} title={`${target?.suspend ? 'Suspend' : 'Restore'} ${target?.label}?`}
      body={target?.suspend ? (target.kind === 'users' ? 'They are signed out everywhere and cannot sign in.' : 'Members can view but not change anything.') : 'Access returns immediately.'}
      confirmLabel={target?.suspend ? 'Suspend' : 'Restore'} danger={target?.suspend} busy={busy}
      onCancel={() => { setError(null); onDone(); }}
      onConfirm={async () => {
        if (!target) return;
        setBusy(true);
        try {
          await api(`/v1/admin/${target.kind}/${target.id}/${target.suspend ? 'suspend' : 'unsuspend'}`, { method: 'POST', body: { reason } });
          setReason(''); setError(null); onDone();
        } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
      }}>
      <label className="mt-3 block text-sm">Reason (recorded in the audit log)
        <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-1.5" />
      </label>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </ConfirmDialog>
  );
}

function Users() {
  const [q, setQ] = useState('');
  const d = useData<{ id: string; email: string; name: string; emailVerified: boolean; platformAdmin: boolean; suspendedAt: string | null; createdAt: string; workspaces: { name: string; role: string }[] }[]>(`/v1/admin/users?q=${encodeURIComponent(q)}`);
  const [target, setTarget] = useState<Suspendable>(null);
  return (
    <Card title="Users" actions={<Search onSearch={setQ} />}>
      {d.error ? <ErrorBanner message={d.error} /> : !d.data ? <PageLoader /> : (
        <div className="overflow-x-auto"><table>
          <thead><tr><th>Email</th><th>Name</th><th>Status</th><th>Workspaces</th><th>Joined</th><th /></tr></thead>
          <tbody>{d.data.map((u) => (
            <tr key={u.id}>
              <td>{u.email} {u.platformAdmin && <Badge tone="accent">admin</Badge>}</td><td>{u.name}</td>
              <td>{u.suspendedAt ? <Badge tone="danger">suspended</Badge> : u.emailVerified ? <Badge tone="success">verified</Badge> : <Badge>unverified</Badge>}</td>
              <td className="small">{u.workspaces.map((w) => `${w.name} (${w.role})`).join(', ')}</td><td className="tnum">{when(u.createdAt)}</td>
              <td><Button variant={u.suspendedAt ? 'secondary' : 'danger'} onClick={() => setTarget({ kind: 'users', id: u.id, label: u.email, suspend: !u.suspendedAt })}>{u.suspendedAt ? 'Restore' : 'Suspend'}</Button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <SuspendDialog target={target} onDone={() => { setTarget(null); d.reload(); }} />
    </Card>
  );
}

function Workspaces() {
  const [q, setQ] = useState('');
  const d = useData<{ id: string; name: string; plan: string; status: string; effectivePlan: string; currentPeriodEnd: string | null; providerSubId: string | null; members: number; projects: number; suspendedAt: string | null }[]>(`/v1/admin/workspaces?q=${encodeURIComponent(q)}`);
  const [target, setTarget] = useState<Suspendable>(null);
  return (
    <Card title="Workspaces and subscriptions" actions={<Search onSearch={setQ} />}>
      {d.error ? <ErrorBanner message={d.error} /> : !d.data ? <PageLoader /> : (
        <div className="overflow-x-auto"><table>
          <thead><tr><th>Workspace</th><th>Plan</th><th>Status</th><th>Effective</th><th>Period end</th><th>Razorpay sub</th><th className="text-right">Members</th><th className="text-right">Projects</th><th /></tr></thead>
          <tbody>{d.data.map((w) => (
            <tr key={w.id}>
              <td>{w.name} {w.suspendedAt && <Badge tone="danger">suspended</Badge>}</td><td>{w.plan}</td>
              <td><Badge tone={w.status === 'active' ? 'success' : ['past_due', 'halted'].includes(w.status) ? 'danger' : 'neutral'}>{w.status}</Badge></td>
              <td>{w.effectivePlan}</td><td className="tnum">{when(w.currentPeriodEnd)}</td><td className="font-mono text-xs text-muted">{w.providerSubId ?? '—'}</td>
              <td className="num">{w.members}</td><td className="num">{w.projects}</td>
              <td><Button variant={w.suspendedAt ? 'secondary' : 'danger'} onClick={() => setTarget({ kind: 'workspaces', id: w.id, label: w.name, suspend: !w.suspendedAt })}>{w.suspendedAt ? 'Restore' : 'Suspend'}</Button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <SuspendDialog target={target} onDone={() => { setTarget(null); d.reload(); }} />
    </Card>
  );
}

function Webhooks() {
  const [status, setStatus] = useState('');
  const d = useData<{ id: string; provider: string; type: string; status: string; attempts: number; error: string | null; receivedAt: string; processedAt: string | null }[]>(`/v1/admin/webhooks${status ? `?status=${status}` : ''}`);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Card title="Webhook events" actions={
      <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1 text-sm">
        <option value="">All</option><option value="failed">Failed</option><option value="received">Unprocessed</option><option value="processed">Processed</option><option value="ignored">Ignored</option>
      </select>}>
      {msg && <p className="mb-2 text-sm text-muted">{msg}</p>}
      {d.error ? <ErrorBanner message={d.error} /> : !d.data ? <PageLoader /> : (
        <div className="overflow-x-auto"><table>
          <thead><tr><th>Received</th><th>Provider</th><th>Event</th><th>Status</th><th className="text-right">Attempts</th><th>Note</th><th /></tr></thead>
          <tbody>{d.data.map((w) => (
            <tr key={w.id}>
              <td className="tnum">{when(w.receivedAt)}</td><td>{w.provider}</td><td className="font-mono text-xs">{w.type}</td>
              <td><Badge tone={w.status === 'failed' ? 'danger' : w.status === 'processed' ? 'success' : 'neutral'}>{w.status}</Badge></td>
              <td className="num">{w.attempts}</td><td className="small">{w.error}</td>
              <td>{(w.status === 'failed' || w.status === 'received') && w.provider === 'razorpay' && (
                <Button onClick={async () => { try { const r = await api<{ outcome: string }>(`/v1/admin/webhooks/${encodeURIComponent(w.id)}/reprocess`, { method: 'POST' }); setMsg(`${w.id}: ${r.outcome}`); } catch (e) { setMsg(errorMessage(e)); } d.reload(); }}>Reprocess</Button>
              )}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </Card>
  );
}

function Emails() {
  const [q, setQ] = useState('');
  const d = useData<{ id: string; to: string; template: string; provider: string; providerMessageId: string | null; status: string; error: string | null; createdAt: string }[]>(`/v1/admin/emails${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  return (
    <Card title="Email delivery log" actions={<Search onSearch={setQ} />}>
      <p className="mb-3 text-xs text-muted">“accepted” means the provider took the message; only “delivered” (from provider events) means the receiving server accepted it. Neither proves it reached the inbox.</p>
      {d.error ? <ErrorBanner message={d.error} /> : !d.data ? <PageLoader /> : (
        <div className="overflow-x-auto"><table>
          <thead><tr><th>Sent</th><th>To</th><th>Template</th><th>Provider</th><th>Status</th><th>Detail</th></tr></thead>
          <tbody>{d.data.map((m) => (
            <tr key={m.id}><td className="tnum">{when(m.createdAt)}</td><td>{m.to}</td><td>{m.template}</td><td>{m.provider}</td>
              <td><Badge tone={['failed', 'bounced', 'complained'].includes(m.status) ? 'danger' : m.status === 'delivered' ? 'success' : 'neutral'}>{m.status}</Badge></td>
              <td className="small">{m.error ?? m.providerMessageId}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </Card>
  );
}

function Audit() {
  const d = useData<{ events: { id: string; orgId: string; action: string; entity: string; entityId: string | null; createdAt: string }[]; adminActions: { id: string; actorId: string; action: string; targetId: string; reason: string | null; createdAt: string }[] }>('/v1/admin/audit');
  if (d.error) return <ErrorBanner message={d.error} />;
  if (!d.data) return <PageLoader />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Operator actions"><ul className="space-y-1.5 text-xs">{d.data.adminActions.map((a) => <li key={a.id}><span className="tnum text-muted">{when(a.createdAt)}</span> · {a.action} · <span className="font-mono">{a.targetId}</span>{a.reason && ` — ${a.reason}`}</li>)}</ul></Card>
      <Card title="Workspace events"><ul className="space-y-1.5 text-xs">{d.data.events.map((e) => <li key={e.id}><span className="tnum text-muted">{when(e.createdAt)}</span> · {e.action} · {e.entity}</li>)}</ul></Card>
    </div>
  );
}
