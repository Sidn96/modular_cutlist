import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PAID_PLAN_CODES, PLAN_LIST, PLANS, planRank, type PaidPlanCode } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg, withSystem } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import type { PaymentProvider } from './provider.js';
import { applyProviderSubscription, invoiceNumber, processWebhookEvent, sendNotifications, serializeEvent } from './service.js';
import { effectivePlan, isLive } from './state.js';
import { usageOf } from '../../lib/usage.js';
import { COLUMNS, fieldCipher } from '../../lib/field-crypto.js';

export { financialYear, gstOfInclusive } from './service.js';

const CHECKOUT_REUSE_MS = 30 * 60_000;

/**
 * Check once per process that each Razorpay plan id really is the advertised monthly INR price.
 * A wrong mapping must fail loudly rather than charge the wrong amount.
 */
const verifiedPlans = new WeakMap<PaymentProvider, Set<PaidPlanCode>>();
async function assertPlanMapping(p: PaymentProvider, plan: PaidPlanCode) {
  const seen = verifiedPlans.get(p) ?? new Set();
  verifiedPlans.set(p, seen);
  if (seen.has(plan)) return;
  const remote = await p.fetchPlan(p.planIdFor(plan));
  const want = PLANS[plan];
  if (remote.amountPaise !== want.pricePaise || remote.currency !== 'INR' || remote.period !== 'monthly' || remote.interval !== 1) {
    throw new AppError(500, 'billing_misconfigured', 'This plan is not set up correctly with the payment provider. Please contact support.', {
      plan, expected: { amountPaise: want.pricePaise, currency: 'INR', period: 'monthly', interval: 1 },
      actual: { amountPaise: remote.amountPaise, currency: remote.currency, period: remote.period, interval: remote.interval },
    });
  }
  seen.add(plan);
}

const requirePayments = (ctx: AppContext) => {
  if (!ctx.payments) throw new AppError(503, 'billing_not_configured', 'Online payment is not set up on this server yet.');
  return ctx.payments;
};

export async function billingRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['billing'];

  r.get('/billing', { schema: { tags } }, async (req) => {
    const a = requireAuth(req);
    const data = await withOrg(ctx.prisma, a.orgId, async (tx) => ({
      sub: await tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }),
      invoices: await tx.invoice.findMany({ orderBy: { issuedAt: 'desc' }, take: 50 }),
      events: await tx.auditLog.findMany({ where: { action: { startsWith: 'billing.' } }, orderBy: { createdAt: 'desc' }, take: 30 }),
      usage: await usageOf(tx),
    }));
    const { sub } = data;
    return {
      configured: ctx.payments !== null,
      mode: ctx.payments?.mode ?? null,
      plan: sub.plan,
      effectivePlan: effectivePlan(sub.plan, sub.status),
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      scheduledPlan: sub.scheduledPlan,
      paymentFailedAt: sub.paymentFailedAt?.toISOString() ?? null,
      plans: PLAN_LIST,
      usage: data.usage,
      invoices: data.invoices.map((i) => ({
        number: invoiceNumber(i.financialYear, i.sequence),
        plan: i.plan, amountPaise: i.amountPaise, taxPaise: i.taxPaise, issuedAt: i.issuedAt.toISOString(), paymentRef: i.providerRef,
      })),
      events: data.events.map((e) => ({ action: e.action, at: e.createdAt.toISOString(), detail: e.detail })),
    };
  });

  /** Step 1-4: create the provider subscription for a paid plan and return what Checkout needs. */
  r.post('/billing/checkout', { schema: { tags, body: z.object({ plan: z.enum(PAID_PLAN_CODES as [PaidPlanCode, ...PaidPlanCode[]]) }) } }, async (req) => {
    const a = requireRole(req, ['owner']);
    const payments = requirePayments(ctx);
    const { plan } = req.body;
    const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
    if (sub.providerSubId && ['active', 'past_due', 'authenticated', 'paused', 'halted'].includes(sub.status) && sub.plan !== 'free') {
      throw conflict('subscription_exists', 'This workspace already has a paid subscription. Change plan from the billing page instead.');
    }
    await assertPlanMapping(payments, plan);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: a.userId } });

    // Re-use a recent unfinished checkout for the same plan instead of creating many subscriptions.
    const recent = await withOrg(ctx.prisma, a.orgId, (tx) =>
      tx.billingCheckout.findFirst({ where: { plan, status: 'created', createdAt: { gt: new Date(Date.now() - CHECKOUT_REUSE_MS) } }, orderBy: { createdAt: 'desc' } }),
    );
    let providerSubId = recent?.providerSubId;
    let checkoutId = recent?.id;
    if (recent) {
      const remote = await payments.fetchSubscription(recent.providerSubId);
      if (remote.status !== 'created') providerSubId = undefined;
    }
    if (!providerSubId) {
      checkoutId = crypto.randomUUID();
      const created = await payments.createSubscription({ orgId: a.orgId, checkoutId, plan });
      if (created.plan !== plan) throw new AppError(502, 'payment_provider_error', 'The payment provider returned a different plan.');
      providerSubId = created.id;
      await withOrg(ctx.prisma, a.orgId, async (tx) => {
        await tx.billingCheckout.create({ data: { id: checkoutId!, orgId: a.orgId, plan, provider: payments.name, providerSubId: created.id, amountPaise: PLANS[plan].pricePaise, createdBy: a.userId } });
        await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'billing.checkout_started', entity: 'subscription', entityId: created.id, detail: { plan } });
      });
    }
    return {
      checkoutId: checkoutId!,
      provider: payments.name,
      keyId: payments.keyId,
      subscriptionId: providerSubId,
      plan,
      planName: PLANS[plan].name,
      amountPaise: PLANS[plan].pricePaise,
      prefill: { name: user.name, email: user.email },
    };
  });

  /** Step 7-13: verify the Checkout signature, then ask the provider for the authoritative status. */
  r.post(
    '/billing/checkout/verify',
    { schema: { tags, body: z.object({ razorpay_payment_id: z.string().min(1).max(100), razorpay_subscription_id: z.string().min(1).max(100), razorpay_signature: z.string().min(1).max(200) }) } },
    async (req) => {
      const a = requireRole(req, ['owner']);
      const payments = requirePayments(ctx);
      const checkout = await withOrg(ctx.prisma, a.orgId, (tx) => tx.billingCheckout.findUnique({ where: { providerSubId: req.body.razorpay_subscription_id } }));
      if (!checkout) throw notFound('Checkout');
      const ok = payments.verifyCheckoutSignature({ paymentId: req.body.razorpay_payment_id, subscriptionId: checkout.providerSubId, signature: req.body.razorpay_signature });
      if (!ok) {
        await withOrg(ctx.prisma, a.orgId, (tx) => audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'billing.signature_rejected', entity: 'subscription', entityId: checkout.providerSubId }));
        throw new AppError(400, 'bad_signature', 'The payment could not be verified. You have not been charged twice; contact support if money was taken.');
      }
      if (checkout.status === 'created') {
        await withOrg(ctx.prisma, a.orgId, (tx) => tx.billingCheckout.update({ where: { id: checkout.id }, data: { status: 'verified', verifiedAt: new Date() } }));
      }
      // The signature proves Checkout completed; the plan changes only on the provider's own status.
      const remote = await payments.fetchSubscription(checkout.providerSubId);
      const result = await withSystem(ctx.prisma, (tx) => applyProviderSubscription(tx, payments.name, remote, { at: null, eventName: 'checkout.verified', payment: null }));
      await sendNotifications(ctx, result.notifications);
      const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
      return {
        providerStatus: remote.status,
        activated: sub.providerSubId === checkout.providerSubId && sub.status === 'active',
        effectivePlan: effectivePlan(sub.plan, sub.status),
      };
    },
  );

  /** Upgrade now, or downgrade at the end of the cycle, on the existing provider subscription. */
  r.post('/billing/change-plan', { schema: { tags, body: z.object({ plan: z.enum(PAID_PLAN_CODES as [PaidPlanCode, ...PaidPlanCode[]]) }) } }, async (req) => {
    const a = requireRole(req, ['owner']);
    const payments = requirePayments(ctx);
    const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
    if (!sub.providerSubId || sub.status !== 'active' || sub.plan === 'free') {
      throw conflict('no_subscription', 'Plan changes need an active paid subscription. Choose a plan to subscribe instead.');
    }
    const target = req.body.plan;
    if (target === sub.plan) throw conflict('same_plan', 'You are already on this plan.');
    await assertPlanMapping(payments, target);
    const upgrade = planRank(target) > planRank(sub.plan);
    let remote;
    try {
      remote = await payments.changePlan(sub.providerSubId, target, upgrade ? 'now' : 'cycle_end');
    } catch (err) {
      if (err instanceof AppError && /upi|emandate/i.test(err.message)) {
        throw conflict('change_not_supported', 'Your subscription was set up with UPI or eMandate, which does not allow plan changes. Cancel at the end of this period, then subscribe to the new plan.');
      }
      throw err;
    }
    const usage = await withOrg(ctx.prisma, a.orgId, (tx) => usageOf(tx));
    await withSystem(ctx.prisma, async (tx) => {
      if (upgrade) {
        await applyProviderSubscription(tx, payments.name, remote, { at: null, eventName: 'billing.change_plan', payment: null });
      } else {
        await tx.subscription.update({ where: { orgId: a.orgId }, data: { scheduledPlan: target } });
      }
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: upgrade ? 'billing.upgrade_requested' : 'billing.downgrade_scheduled', entity: 'subscription', entityId: sub.providerSubId!, detail: { from: sub.plan, to: target } });
    });
    return { upgrade, effectiveAt: upgrade ? 'now' : sub.currentPeriodEnd?.toISOString() ?? null, warnings: downgradeWarnings(target, usage) };
  });

  /** Cancel: at the end of the paid period when active, immediately otherwise. Data is never deleted. */
  r.post('/billing/cancel', { schema: { tags } }, async (req) => {
    const a = requireRole(req, ['owner']);
    const payments = requirePayments(ctx);
    const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
    if (!sub.providerSubId || !isLive(sub.status) || sub.plan === 'free') throw conflict('no_subscription', 'There is no paid subscription to cancel.');
    if (sub.cancelAtPeriodEnd) throw conflict('already_cancelling', 'This subscription is already set to end at the close of the period.');
    const atCycleEnd = sub.status === 'active';
    const remote = await payments.cancelSubscription(sub.providerSubId, atCycleEnd);
    const usage = await withOrg(ctx.prisma, a.orgId, (tx) => usageOf(tx));
    const result = await withSystem(ctx.prisma, async (tx) => {
      await tx.subscription.update({ where: { orgId: a.orgId }, data: { cancelAtPeriodEnd: atCycleEnd } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'billing.cancel_requested', entity: 'subscription', entityId: sub.providerSubId!, detail: { atCycleEnd } });
      return applyProviderSubscription(tx, payments.name, remote, { at: null, eventName: 'billing.cancel', payment: null });
    });
    if (atCycleEnd) {
      result.notifications.push({ template: 'cancellation', orgId: a.orgId, plan: sub.plan as PaidPlanCode, endsAt: sub.currentPeriodEnd });
    }
    await sendNotifications(ctx, result.notifications);
    return { ok: true, endsAt: atCycleEnd ? sub.currentPeriodEnd?.toISOString() ?? null : new Date().toISOString(), warnings: downgradeWarnings('free', usage) };
  });

  /** Payment recovery: the provider's hosted page where the customer can retry or change the payment method. */
  r.post('/billing/recover', { schema: { tags } }, async (req) => {
    const a = requireRole(req, ['owner']);
    const payments = requirePayments(ctx);
    const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
    if (!sub.providerSubId || !['past_due', 'halted'].includes(sub.status)) throw conflict('nothing_to_recover', 'There is no failed payment to fix.');
    const remote = await payments.fetchSubscription(sub.providerSubId);
    if (!remote.shortUrl) throw new AppError(502, 'payment_provider_error', 'The payment provider did not return a payment link. Please contact support.');
    return { url: remote.shortUrl };
  });

  // Webhooks need the exact raw body for signature verification.
  await app.register(async (hooks) => {
    hooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    hooks.post('/webhooks/razorpay', { schema: { hide: true }, config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
      if (!ctx.payments) return reply.status(503).send({ error: { code: 'billing_not_configured', message: 'Billing is not configured.' } });
      const event = ctx.payments.parseWebhook(String(req.body ?? ''), req.headers);
      const payload = serializeEvent(event);
      await withSystem(ctx.prisma, (tx) =>
        tx.$executeRaw`INSERT INTO webhook_events (id, provider, type, status, payload) VALUES (${event.eventId}, ${ctx.payments!.name}, ${event.name}, 'received', ${JSON.stringify(fieldCipher(ctx.env).encryptJson(payload, COLUMNS.webhookPayload))}::jsonb) ON CONFLICT (id) DO NOTHING`,
      );
      try {
        const outcome = await processWebhookEvent(ctx, event.eventId);
        return reply.status(200).send({ ok: true, outcome });
      } catch (err) {
        // Recorded as failed; a non-2xx makes Razorpay retry, and operators can reprocess from /admin.
        req.log.error({ err, eventId: event.eventId }, 'webhook processing failed');
        return reply.status(500).send({ error: { code: 'processing_failed', message: 'Event recorded but not processed.' } });
      }
    });
  });
}

/** What will be restricted (never deleted) after moving to a smaller plan. */
export function downgradeWarnings(target: keyof typeof PLANS, usage: { projects: number; members: number }) {
  const e = PLANS[target].entitlements;
  const w: string[] = [];
  if (e.maxProjects !== null && usage.projects > e.maxProjects) {
    w.push(`You have ${usage.projects} projects; ${PLANS[target].name} allows ${e.maxProjects}. Nothing is deleted, but you cannot create new projects until you are under the limit.`);
  }
  if (usage.members > e.maxMembers) {
    w.push(`You have ${usage.members} members; ${PLANS[target].name} allows ${e.maxMembers}. Existing members keep access, but you cannot invite more.`);
  }
  if (!e.view3d) w.push('The 3D view will be unavailable.');
  if (!e.pdfExport || !e.csvExport) w.push('PDF and CSV exports will be unavailable.');
  if (e.dxfExport === 'none') w.push('DXF export will be unavailable.');
  if (e.inventory === 'none') w.push('Inventory will be read-only.');
  return w;
}
