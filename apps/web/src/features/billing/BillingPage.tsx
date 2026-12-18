import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { fmtRupees, GST_REGISTERED, PLANS, planRank, type PaidPlanCode, type PlanCode, type PlanDefinition } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { openCheckout } from '../../lib/razorpay';
import { useSession } from '../../stores/session';
import { Badge, Button, Card, ConfirmDialog, ErrorBanner, Notice, PageLoader } from '../../components/common/ui';
import { ComparisonTable, PlanCards } from '../pricing/PricingTable';
import { featureLines } from '../../lib/plans';

interface Billing {
  configured: boolean;
  mode: 'test' | 'live' | null;
  plan: PlanCode;
  effectivePlan: PlanCode;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  scheduledPlan: PlanCode | null;
  paymentFailedAt: string | null;
  usage: { projects: number; members: number; exportsThisMonth: number; dxfThisMonth: number };
  invoices: { number: string; plan: PlanCode; amountPaise: number; taxPaise: number; issuedAt: string; paymentRef: string }[];
  events: { action: string; at: string }[];
}

const STATUS_TEXT: Record<string, [string, 'success' | 'warning' | 'danger' | 'neutral']> = {
  active: ['Active', 'success'], past_due: ['Payment retrying', 'warning'], halted: ['Payment failed', 'danger'],
  paused: ['Paused', 'warning'], cancelled: ['Cancelled', 'neutral'], expired: ['Expired', 'neutral'],
  created: ['Awaiting payment', 'neutral'], authenticated: ['Awaiting first charge', 'neutral'],
};
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

type Pending = { kind: 'change'; plan: PaidPlanCode } | { kind: 'cancel' } | null;

export function BillingPage() {
  const me = useSession((s) => s.me)!;
  const reloadMe = useSession((s) => s.load);
  const [params] = useSearchParams();
  const [b, setB] = useState<Billing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const refresh = useCallback(async () => {
    const next = await api<Billing>('/v1/billing');
    setB(next);
    await reloadMe();
    return next;
  }, [reloadMe]);
  useEffect(() => { refresh().catch((e) => setError(errorMessage(e))); }, [refresh]);

  const owner = me.role === 'owner';
  const hasPaid = b ? b.plan !== 'free' && ['active', 'past_due', 'halted', 'paused', 'authenticated'].includes(b.status) : false;

  const subscribe = async (plan: PaidPlanCode) => {
    setBusy(plan); setError(null); setNotice(null);
    try {
      const start = await api<{ keyId: string; subscriptionId: string; planName: string; amountPaise: number; prefill: { name: string; email: string } }>('/v1/billing/checkout', { method: 'POST', body: { plan } });
      const paid = await openCheckout(start);
      if (!paid) { setNotice('Checkout closed. You have not been charged.'); return; }
      const v = await api<{ activated: boolean; providerStatus: string }>('/v1/billing/checkout/verify', { method: 'POST', body: paid });
      if (v.activated) {
        setNotice(`Your ${PLANS[plan].name} plan is active.`);
      } else {
        setNotice('Razorpay has your authorisation. Your plan switches as soon as Razorpay confirms the payment; this page updates automatically.');
        for (let i = 0; i < 6; i++) {
          await new Promise((r) => setTimeout(r, 5000));
          if ((await refresh()).effectivePlan === plan) { setNotice(`Your ${PLANS[plan].name} plan is active.`); break; }
        }
      }
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy('confirm'); setError(null); setNotice(null);
    try {
      if (pending.kind === 'change') {
        const r = await api<{ upgrade: boolean; effectiveAt: string | null; warnings: string[] }>('/v1/billing/change-plan', { method: 'POST', body: { plan: pending.plan } });
        setNotice(r.upgrade ? `Upgraded to ${PLANS[pending.plan].name}.` : `You move to ${PLANS[pending.plan].name} on ${date(r.effectiveAt)}. Until then your current plan stays active.`);
        setWarnings(r.upgrade ? [] : r.warnings);
      } else {
        const r = await api<{ endsAt: string | null; warnings: string[] }>('/v1/billing/cancel', { method: 'POST' });
        setNotice(`Your subscription ends on ${date(r.endsAt)}. Your projects are kept.`);
        setWarnings(r.warnings);
      }
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      setPending(null);
    }
  };

  const recover = async () => {
    setBusy('recover');
    try {
      const { url } = await api<{ url: string }>('/v1/billing/recover', { method: 'POST' });
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (!b) return <div className="p-6">{error ? <ErrorBanner message={error} /> : <PageLoader />}</div>;
  const [statusLabel, statusTone] = STATUS_TEXT[b.status] ?? [b.status, 'neutral'];
  const eff = PLANS[b.effectivePlan];
  const wanted = params.get('plan') as PaidPlanCode | null;

  const action = (p: PlanDefinition) => {
    if (p.code === b.effectivePlan) return <div className="rounded-lg border border-accent/50 px-3.5 py-1.5 text-center text-sm font-medium text-accent">Current plan</div>;
    if (!owner) return <p className="text-center text-xs text-muted">Only the workspace owner can change plans.</p>;
    if (p.code === 'free') {
      return hasPaid && !b.cancelAtPeriodEnd ? <Button className="w-full" onClick={() => setPending({ kind: 'cancel' })}>Move to Free</Button> : null;
    }
    const code = p.code as PaidPlanCode;
    if (hasPaid) {
      if (b.status !== 'active' || b.cancelAtPeriodEnd) return null;
      return <Button className="w-full" variant={planRank(code) > planRank(b.plan) ? 'primary' : 'secondary'} onClick={() => setPending({ kind: 'change', plan: code })}>{planRank(code) > planRank(b.plan) ? 'Upgrade' : 'Downgrade'}</Button>;
    }
    return <Button className="w-full" variant={wanted === code ? 'primary' : 'secondary'} busy={busy === code} disabled={!b.configured || busy !== null} title={b.configured ? undefined : 'Online payment is not set up on this server yet'} onClick={() => subscribe(code)}><span className="whitespace-nowrap">Choose {p.name}</span></Button>;
  };

  const target = pending?.kind === 'change' ? PLANS[pending.plan] : null;
  const isUpgrade = target ? planRank(target.code) > planRank(b.plan) : false;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="eyebrow">Billing</p>
          <h1 className="mt-1 text-2xl font-semibold">Plan and payments</h1>
          <p className="mt-1 text-xs text-muted">Monthly, cancel any time. <Link className="text-accent2 hover:underline" to="/refunds">Cancellation &amp; refund policy</Link> · <Link className="text-accent2 hover:underline" to="/terms">Terms</Link></p>
        </div>
        {b.mode === 'test' && <Badge tone="warning">Razorpay test mode: no real money moves</Badge>}
      </div>
      {error && <ErrorBanner message={error} />}
      {notice && <Notice tone="success">{notice}</Notice>}
      {warnings.length > 0 && <Notice tone="warning"><ul className="list-disc pl-4">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>}
      {!b.configured && <Notice tone="warning">Online payment is not set up on this server yet, so paid plans cannot be bought here. Plans are shown for reference.</Notice>}

      {(b.status === 'past_due' || b.status === 'halted') && (
        <Notice tone="warning">
          {b.status === 'past_due'
            ? `Your last renewal payment failed${b.paymentFailedAt ? ` on ${date(b.paymentFailedAt)}` : ''}. Razorpay is retrying and your ${eff.name} features stay on meanwhile.`
            : 'Razorpay stopped retrying the renewal, so the workspace is on Free until the payment is fixed. Your data is safe.'}
          {owner && <Button className="ml-3" busy={busy === 'recover'} onClick={recover}>Fix payment</Button>}
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Current plan" className="lg:col-span-2">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-2xl font-semibold">{eff.name}</span>
            {b.plan !== 'free' && <Badge tone={statusTone}>{statusLabel}</Badge>}
            {b.effectivePlan !== 'free' && <span className="tnum text-sm text-muted">{fmtRupees(eff.pricePaise)} / month{GST_REGISTERED && ' incl. GST'}</span>}
          </div>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm empty:hidden">
            {b.plan !== 'free' && b.currentPeriodEnd && <><dt className="text-muted">{b.cancelAtPeriodEnd ? 'Ends on' : 'Renews on'}</dt><dd className="tnum">{date(b.currentPeriodEnd)}</dd></>}
            {b.scheduledPlan && <><dt className="text-muted">Scheduled change</dt><dd>Moves to {PLANS[b.scheduledPlan].name} at the end of this period</dd></>}
            {b.plan !== 'free' && b.effectivePlan === 'free' && <><dt className="text-muted">Previous plan</dt><dd>{PLANS[b.plan].name} ({statusLabel.toLowerCase()})</dd></>}
          </dl>
          <ul className="mt-4 flex flex-wrap gap-1.5 text-xs" aria-label="Included in your plan">
            {featureLines(eff.entitlements).map((f) => <li key={f} className="rounded-md border border-line bg-bg px-2 py-1 text-muted"><span className="text-success" aria-hidden>✓ </span>{f}</li>)}
          </ul>
          {b.effectivePlan === 'free' && (
            <p className="mt-3 text-sm text-muted">Need 3D and PDF/CSV exports? <span className="text-fg">Basic</span> adds them from {fmtRupees(PLANS.basic.pricePaise)} a month.</p>
          )}
          {owner && hasPaid && b.status === 'active' && !b.cancelAtPeriodEnd && (
            <Button className="mt-4" variant="danger" onClick={() => setPending({ kind: 'cancel' })}>Cancel subscription</Button>
          )}
        </Card>
        <Card title="Usage this month">
          <dl className="tnum grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">Projects</dt><dd className="text-right">{b.usage.projects} / {eff.entitlements.maxProjects ?? 'unlimited'}</dd>
            <dt className="text-muted">Members</dt><dd className="text-right">{b.usage.members} / {eff.entitlements.maxMembers}</dd>
            <dt className="text-muted">Exports</dt><dd className="text-right">{eff.entitlements.csvExport || eff.entitlements.pdfExport ? b.usage.exportsThisMonth : <a href="#plans" className="text-accent hover:underline">Upgrade plan</a>}</dd>
            <dt className="text-muted">DXF exports</dt><dd className="text-right">{eff.entitlements.dxfExport === 'none' ? <a href="#plans" className="text-accent hover:underline">Upgrade plan</a> : `${b.usage.dxfThisMonth}${eff.entitlements.dxfMonthlyLimit ? ` / ${eff.entitlements.dxfMonthlyLimit}` : ''}`}</dd>
          </dl>
        </Card>
      </div>

      <div id="plans" className="scroll-mt-20"><PlanCards current={b.effectivePlan} action={action} /></div>
      <details className="rounded-[14px] border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm font-medium">Compare all features</summary>
        <div className="mt-4"><ComparisonTable current={b.effectivePlan} /></div>
      </details>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Invoices" className="lg:col-span-2">
          {b.invoices.length === 0 ? <p className="text-sm text-muted">No payments yet.</p> : (
            <div className="overflow-x-auto">
              <table>
                <thead><tr><th>Invoice</th><th>Plan</th><th className="text-right">Amount</th>{GST_REGISTERED && <th className="text-right">GST incl.</th>}<th>Date</th><th>Payment</th></tr></thead>
                <tbody>{b.invoices.map((i) => (
                  <tr key={i.number}><td className="font-mono text-xs">{i.number}</td><td>{PLANS[i.plan].name}</td><td className="num">{fmtRupees(i.amountPaise)}</td>{GST_REGISTERED && <td className="num">{fmtRupees(i.taxPaise)}</td>}<td className="tnum">{date(i.issuedAt)}</td><td className="font-mono text-xs text-muted">{i.paymentRef}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Billing activity">
          {b.events.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
            <ul className="space-y-1.5 text-xs">{b.events.map((e, i) => <li key={i} className="flex justify-between gap-3"><span>{e.action.replace('billing.', '').replace(/_/g, ' ')}</span><span className="tnum text-muted">{date(e.at)}</span></li>)}</ul>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'cancel' ? 'Cancel your subscription?' : `${isUpgrade ? 'Upgrade' : 'Downgrade'} to ${target?.name}?`}
        body={pending?.kind === 'cancel'
          ? `Your ${eff.name} plan stays active until ${date(b.currentPeriodEnd)}, then the workspace moves to Free. Nothing is deleted. While you are over the Free limits you cannot create new projects, and 3D and exports are unavailable.`
          : isUpgrade
            ? `The new plan starts now at ${target ? fmtRupees(target.pricePaise) : ''} per month. Razorpay applies the change to your existing subscription.`
            : `You keep ${eff.name} until ${date(b.currentPeriodEnd)}, then move to ${target?.name} at ${target ? fmtRupees(target.pricePaise) : ''} per month.`}
        confirmLabel={pending?.kind === 'cancel' ? 'Cancel subscription' : isUpgrade ? 'Upgrade' : 'Schedule downgrade'}
        danger={pending?.kind === 'cancel'}
        busy={busy === 'confirm'}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
