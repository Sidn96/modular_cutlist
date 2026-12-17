import { useEffect, useState } from 'react';
import { fmtRupees, type Entitlements, type PlanCode } from '@cutlist/contracts';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, Card, ErrorBanner, PageLoader } from '../../components/common/ui';

interface Billing {
  configured: boolean;
  plan: PlanCode;
  effectivePlan: PlanCode;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  plans: { code: PlanCode; name: string; pricePaise: number; entitlements: Entitlements }[];
  invoices: { number: string; plan: PlanCode; amountPaise: number; taxPaise: number; issuedAt: string }[];
}

const features = (e: Entitlements) => [
  e.maxProjects === null ? 'Unlimited projects' : `${e.maxProjects} projects`,
  `${e.maxMembers} member${e.maxMembers === 1 ? '' : 's'}`,
  e.monthlyExports === null ? 'Unlimited exports' : `${e.monthlyExports} exports / month`,
  e.pdfExport ? 'PDF manufacturing packs' : 'CSV cut lists',
  ...(e.dxfExport ? ['DXF for CNC (when released)'] : []),
  ...(e.inventory ? ['Inventory & offcuts'] : []),
];

export function BillingPage() {
  const me = useSession((s) => s.me)!;
  const [b, setB] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { api<Billing>('/v1/billing').then(setB).catch((e) => setError(errorMessage(e))); }, []);

  const checkout = async (plan: PlanCode) => {
    setBusy(plan);
    setError(null);
    try {
      const { checkoutUrl } = await api<{ checkoutUrl: string }>('/v1/billing/checkout', { method: 'POST', body: { plan } });
      window.location.assign(checkoutUrl);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  if (!b) return <div className="p-6">{error ? <ErrorBanner message={error} /> : <PageLoader />}</div>;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      {error && <ErrorBanner message={error} />}
      {!b.configured && <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Online payment is not set up on this server yet. Plans are shown for reference.</div>}
      <Card title="Your plan">
        <p className="text-sm">
          <strong className="capitalize">{b.effectivePlan}</strong>
          {b.status !== 'active' && <> · payment status: <strong>{b.status}</strong></>}
          {b.currentPeriodEnd && <> · {b.cancelAtPeriodEnd ? 'ends' : 'renews'} {new Date(b.currentPeriodEnd).toLocaleDateString()}</>}
        </p>
        {me.role === 'owner' && b.configured && b.plan !== 'free' && !b.cancelAtPeriodEnd && (
          <Button className="mt-3" variant="danger" onClick={async () => { await api('/v1/billing/cancel', { method: 'POST' }); setB(await api<Billing>('/v1/billing')); }}>Cancel at end of period</Button>
        )}
      </Card>
      <div className="grid gap-4 md:grid-cols-4">
        {b.plans.map((p) => (
          <div key={p.code} className={`rounded-lg border bg-white p-4 ${p.code === b.effectivePlan ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200'}`}>
            <h3 className="font-semibold">{p.name}</h3>
            <p className="mt-1 text-xl font-semibold">{p.pricePaise ? fmtRupees(p.pricePaise) : 'Free'}<span className="text-xs font-normal text-slate-500">{p.pricePaise ? ' / month incl. GST' : ''}</span></p>
            <ul className="mt-3 space-y-1 text-xs text-slate-600">{features(p.entitlements).map((f) => <li key={f}>• {f}</li>)}</ul>
            {p.code !== 'free' && p.code !== b.effectivePlan && me.role === 'owner' && (
              <Button className="mt-4 w-full" variant="primary" busy={busy === p.code} disabled={!b.configured} onClick={() => checkout(p.code)}>Choose {p.name}</Button>
            )}
          </div>
        ))}
      </div>
      <Card title="Invoices">
        {b.invoices.length === 0 ? <p className="text-sm text-slate-500">No invoices yet.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th>Number</th><th>Plan</th><th>Amount</th><th>GST included</th><th>Date</th></tr></thead>
            <tbody>{b.invoices.map((i) => <tr key={i.number} className="border-t border-slate-100"><td className="py-1.5 font-mono text-xs">{i.number}</td><td>{i.plan}</td><td>{fmtRupees(i.amountPaise)}</td><td>{fmtRupees(i.taxPaise)}</td><td>{new Date(i.issuedAt).toLocaleDateString()}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
