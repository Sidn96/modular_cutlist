import { PLANS, gstOfInclusive, invoiceTaxPaise, type PaidPlanCode } from '@panelura/contracts';
import type { Prisma } from '@prisma/client';
import type { AppContext } from '../../context.js';
import { withSystem, type Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { deliver } from '../../lib/mail.js';
import type { BillingEvent, ProviderSubscription } from './provider.js';
import { canTransition, STATUS_FROM_PROVIDER } from './state.js';
import { COLUMNS, fieldCipher } from '../../lib/field-crypto.js';

/** Indian financial year label for a date, e.g. 2026-12-16 -> "2026-27". */
export function financialYear(d: Date): string {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
export { gstOfInclusive };

export const invoiceNumber = (fy: string, seq: number) => `PL/${fy}/${String(seq).padStart(5, '0')}`;

async function nextInvoiceSequence(tx: Tx, fy: string): Promise<number> {
  // Serialise numbering per financial year so invoice numbers have no gaps or duplicates.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${fy}`}))`;
  const last = await tx.invoice.findFirst({ where: { financialYear: fy }, orderBy: { sequence: 'desc' } });
  return (last?.sequence ?? 0) + 1;
}

export type Notification =
  | { template: 'subscription_active'; orgId: string; plan: PaidPlanCode; amountPaise: number }
  | { template: 'payment_failed'; orgId: string; plan: PaidPlanCode }
  | { template: 'renewal'; orgId: string; plan: PaidPlanCode; amountPaise: number; invoiceNumber: string }
  | { template: 'cancellation'; orgId: string; plan: PaidPlanCode; endsAt: Date | null };

export interface ApplyResult {
  outcome: 'applied' | 'ignored';
  reason?: string;
  notifications: Notification[];
}

/**
 * Apply the provider's authoritative view of one subscription (from a verified webhook or a
 * server-side API fetch) to the workspace. Idempotent; never moves a status backwards in time.
 */
export async function applyProviderSubscription(
  tx: Tx,
  provider: string,
  sub: ProviderSubscription,
  meta: {
    /** Provider event time for webhooks; null for a server-side API fetch (always current, outside event ordering). */
    at: Date | null;
    eventName: string;
    payment: { id: string; amountPaise: number } | null;
  },
): Promise<ApplyResult> {
  const notifications: Notification[] = [];
  const current = await tx.subscription.findUnique({ where: { providerSubId: sub.id } });
  const checkout = await tx.billingCheckout.findUnique({ where: { providerSubId: sub.id } });
  const orgId = current?.orgId ?? checkout?.orgId;
  if (!orgId) return { outcome: 'ignored', reason: `unknown subscription ${sub.id}`, notifications };

  const target = STATUS_FROM_PROVIDER[sub.status];
  const plan = sub.plan ?? checkout?.plan ?? current?.plan;
  if (!plan || plan === 'free') return { outcome: 'ignored', reason: `subscription ${sub.id} has an unknown plan ${sub.planId}`, notifications };
  const paidPlan = plan as PaidPlanCode;

  // A charge is money received: record it even if the status update below is stale.
  let invoice: { number: string; amountPaise: number } | null = null;
  if (meta.payment && meta.eventName === 'subscription.charged') {
    const already = await tx.invoice.findUnique({ where: { providerRef: meta.payment.id } });
    if (!already) {
      const now = new Date();
      const fy = financialYear(now);
      const seq = await nextInvoiceSequence(tx, fy);
      await tx.invoice.create({
        data: { orgId, financialYear: fy, sequence: seq, providerRef: meta.payment.id, plan: paidPlan, amountPaise: meta.payment.amountPaise, taxPaise: invoiceTaxPaise(meta.payment.amountPaise), issuedAt: now },
      });
      invoice = { number: invoiceNumber(fy, seq), amountPaise: meta.payment.amountPaise };
    }
  }

  const org = await tx.subscription.findUniqueOrThrow({ where: { orgId } });
  const isCurrent = org.providerSubId === sub.id;

  if (!isCurrent) {
    // A checkout that is not yet the workspace's subscription.
    if (!checkout) return { outcome: 'ignored', reason: `subscription ${sub.id} is no longer current`, notifications };
    if (target === 'active') {
      // Switch the workspace to the new subscription. Only one live paid subscription is allowed
      // (checkout refuses while one is active), so nothing else needs cancelling here.
      await tx.subscription.update({
        where: { orgId },
        data: { plan: paidPlan, status: 'active', provider, providerSubId: sub.id, currentPeriodEnd: sub.currentEnd, cancelAtPeriodEnd: false, scheduledPlan: null, paymentFailedAt: null, ...(meta.at ? { lastEventAt: meta.at } : {}) },
      });
      await tx.billingCheckout.update({ where: { id: checkout.id }, data: { status: 'activated' } });
      await tx.billingCheckout.updateMany({ where: { orgId, status: { in: ['created', 'verified'] }, id: { not: checkout.id } }, data: { status: 'superseded' } });
      await audit(tx, { orgId, actorId: null, action: 'billing.activated', entity: 'subscription', entityId: sub.id, detail: { plan: paidPlan, via: meta.eventName } });
      notifications.push({ template: 'subscription_active', orgId, plan: paidPlan, amountPaise: invoice?.amountPaise ?? PLANS[paidPlan].pricePaise });
      return { outcome: 'applied', notifications };
    }
    if (target === 'cancelled' || target === 'expired') {
      await tx.billingCheckout.update({ where: { id: checkout.id }, data: { status: 'failed', error: `Provider status ${sub.status}` } });
      return { outcome: 'applied', notifications };
    }
    // created / authenticated: payment not taken yet; the workspace keeps its current plan.
    return { outcome: 'ignored', reason: `checkout ${sub.id} is ${sub.status}`, notifications };
  }

  if (meta.at && org.lastEventAt && meta.at < org.lastEventAt) {
    return { outcome: 'ignored', reason: `stale ${meta.eventName} (older than the last applied event)`, notifications };
  }
  if (!canTransition(org.status, target)) {
    return { outcome: 'ignored', reason: `transition ${org.status} -> ${target} is not allowed`, notifications };
  }

  const planChanged = paidPlan !== org.plan;
  const data: Prisma.SubscriptionUpdateInput = {
    status: target,
    plan: paidPlan,
    ...(meta.at ? { lastEventAt: meta.at } : {}),
    ...(sub.currentEnd ? { currentPeriodEnd: sub.currentEnd } : {}),
    // A scheduled downgrade has happened once the provider reports the new plan.
    ...(planChanged && org.scheduledPlan === paidPlan ? { scheduledPlan: null } : {}),
  };
  if (target === 'past_due' && org.status !== 'past_due') {
    data.paymentFailedAt = new Date();
    notifications.push({ template: 'payment_failed', orgId, plan: paidPlan });
  }
  if (target === 'active' && meta.payment) data.paymentFailedAt = null;
  if ((target === 'cancelled' || target === 'expired') && org.status !== target) {
    data.cancelAtPeriodEnd = false;
    data.scheduledPlan = null;
    notifications.push({ template: 'cancellation', orgId, plan: paidPlan, endsAt: null });
  }
  await tx.subscription.update({ where: { orgId }, data });
  if (invoice && org.status === 'active' && target === 'active') {
    notifications.push({ template: 'renewal', orgId, plan: paidPlan, amountPaise: invoice.amountPaise, invoiceNumber: invoice.number });
  }
  await audit(tx, { orgId, actorId: null, action: `billing.${target}`, entity: 'subscription', entityId: sub.id, detail: { event: meta.eventName, from: org.status, plan: paidPlan } });
  return { outcome: 'applied', notifications };
}

/** Email each notification to the workspace owners. Failures are recorded in email_messages, never thrown. */
export async function sendNotifications(ctx: AppContext, list: Notification[]) {
  const billingUrl = `${ctx.env.APP_ORIGIN}/app/billing`;
  for (const n of list) {
    const owners = await withSystem(ctx.prisma, (tx) => tx.membership.findMany({ where: { orgId: n.orgId, role: 'owner' }, include: { user: true } }));
    const planName = PLANS[n.plan].name;
    for (const { user } of owners) {
      const base = { to: user.email, userId: user.id };
      if (n.template === 'subscription_active') await deliver(ctx, { ...base, template: n.template, data: { plan: planName, amountPaise: n.amountPaise, url: billingUrl } });
      else if (n.template === 'payment_failed') await deliver(ctx, { ...base, template: n.template, data: { plan: planName, url: billingUrl } });
      else if (n.template === 'renewal') await deliver(ctx, { ...base, template: n.template, data: { plan: planName, amountPaise: n.amountPaise, invoiceNumber: n.invoiceNumber, url: billingUrl } });
      else await deliver(ctx, { ...base, template: n.template, data: { plan: planName, endsAt: n.endsAt ? n.endsAt.toISOString().slice(0, 10) : null, url: billingUrl } });
    }
  }
}

/** Process a stored webhook event (first delivery, provider retry or operator reprocess). */
export async function processWebhookEvent(ctx: AppContext, eventId: string): Promise<'processed' | 'ignored' | 'duplicate'> {
  const row = await withSystem(ctx.prisma, (tx) => tx.webhookEvent.findUniqueOrThrow({ where: { id: eventId } }));
  if (row.status === 'processed' || row.status === 'ignored') return 'duplicate';
  const event = fieldCipher(ctx.env).decryptJson<SerializedEvent>(row.payload, COLUMNS.webhookPayload);
  try {
    const result = await withSystem(ctx.prisma, async (tx) => {
      const r: ApplyResult = event.subscription
        ? await applyProviderSubscription(tx, row.provider, { ...event.subscription, currentEnd: event.subscription.currentEnd ? new Date(event.subscription.currentEnd) : null }, { at: new Date(event.createdAt), eventName: event.name, payment: event.payment })
        : { outcome: 'ignored', reason: 'no subscription in payload', notifications: [] };
      await tx.webhookEvent.update({
        where: { id: eventId },
        data: { status: r.outcome === 'applied' ? 'processed' : 'ignored', error: r.reason ?? null, attempts: { increment: 1 }, processedAt: new Date() },
      });
      return r;
    });
    await sendNotifications(ctx, result.notifications);
    return result.outcome === 'applied' ? 'processed' : 'ignored';
  } catch (err) {
    await withSystem(ctx.prisma, (tx) =>
      tx.webhookEvent.update({ where: { id: eventId }, data: { status: 'failed', error: String((err as Error).message).slice(0, 500), attempts: { increment: 1 } } }),
    );
    throw err;
  }
}

/** JSON-safe form of BillingEvent stored in webhook_events.payload. */
export interface SerializedEvent {
  name: string;
  createdAt: string;
  subscription: (Omit<ProviderSubscription, 'currentEnd'> & { currentEnd: string | null }) | null;
  payment: { id: string; amountPaise: number } | null;
}

export const serializeEvent = (e: BillingEvent): SerializedEvent => ({
  name: e.name,
  createdAt: e.createdAt.toISOString(),
  subscription: e.subscription ? { ...e.subscription, currentEnd: e.subscription.currentEnd?.toISOString() ?? null } : null,
  payment: e.payment,
});
