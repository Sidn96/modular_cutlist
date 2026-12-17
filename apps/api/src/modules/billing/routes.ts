import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { withOrg, withSystem, type Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { effectivePlan, PLANS } from '../../lib/plans.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import type { BillingEvent } from './provider.js';

/** Indian financial year label for a date, e.g. 2026-12-16 -> "2026-27". */
export function financialYear(d: Date): string {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** GST share of a GST-inclusive amount at 18%, in paise. */
export const gstOfInclusive = (amountPaise: number) => Math.round((amountPaise * 18) / 118);

async function nextInvoiceSequence(tx: Tx, fy: string): Promise<number> {
  // Serialise numbering per financial year so invoice numbers have no gaps or duplicates.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${fy}`}))`;
  const last = await tx.invoice.findFirst({ where: { financialYear: fy }, orderBy: { sequence: 'desc' } });
  return (last?.sequence ?? 0) + 1;
}

export async function applyBillingEvent(tx: Tx, e: Exclude<BillingEvent, { kind: 'ignored' }>, provider: string) {
  const sub = (await tx.subscription.findUnique({ where: { providerSubId: e.subscriptionId } }))
    ?? (e.orgId ? await tx.subscription.findUnique({ where: { orgId: e.orgId } }) : null);
  if (!sub) throw new AppError(404, 'unknown_subscription', `No workspace for subscription ${e.subscriptionId}.`);

  const status = { activated: 'active', charged: 'active', past_due: 'past_due', halted: 'halted', cancelled: 'cancelled' } as const;
  await tx.subscription.update({
    where: { orgId: sub.orgId },
    data: {
      status: status[e.kind],
      provider,
      providerSubId: e.subscriptionId,
      ...(e.plan ? { plan: e.plan } : {}),
      ...(e.periodEnd ? { currentPeriodEnd: e.periodEnd } : {}),
    },
  });

  if (e.kind === 'charged' && e.payment) {
    const already = await tx.invoice.findUnique({ where: { providerRef: e.payment.id } });
    if (!already) {
      const now = new Date();
      const fy = financialYear(now);
      await tx.invoice.create({
        data: {
          orgId: sub.orgId,
          financialYear: fy,
          sequence: await nextInvoiceSequence(tx, fy),
          providerRef: e.payment.id,
          plan: e.plan ?? sub.plan,
          amountPaise: e.payment.amountPaise,
          taxPaise: gstOfInclusive(e.payment.amountPaise),
          issuedAt: now,
        },
      });
    }
  }
  await audit(tx, { orgId: sub.orgId, actorId: null, action: `billing.${e.kind}`, entity: 'subscription', entityId: e.subscriptionId });
}

export async function billingRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['billing'];

  r.get('/billing', { schema: { tags } }, async (req) => {
    const a = requireAuth(req);
    const { sub, invoices } = await withOrg(ctx.prisma, a.orgId, async (tx) => ({
      sub: await tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }),
      invoices: await tx.invoice.findMany({ orderBy: { issuedAt: 'desc' }, take: 24 }),
    }));
    return {
      configured: ctx.payments !== null,
      plan: sub.plan,
      effectivePlan: effectivePlan(sub.plan, sub.status),
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      plans: Object.values(PLANS),
      invoices: invoices.map((i) => ({
        number: `CL/${i.financialYear}/${String(i.sequence).padStart(5, '0')}`,
        plan: i.plan, amountPaise: i.amountPaise, taxPaise: i.taxPaise, issuedAt: i.issuedAt.toISOString(),
      })),
    };
  });

  r.post('/billing/checkout', { schema: { tags, body: z.object({ plan: z.enum(['starter', 'professional', 'workshop']) }) } }, async (req) => {
    const a = requireRole(req, ['owner']);
    if (!ctx.payments) throw new AppError(503, 'billing_not_configured', 'Online payment is not set up yet. Please contact support to upgrade.');
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
    const { subscriptionId, checkoutUrl } = await ctx.payments.createSubscription({ orgId: a.orgId, plan: req.body.plan, email: user.email });
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      // Plan changes only take effect when the provider confirms payment by webhook.
      await tx.subscription.update({ where: { orgId: a.orgId }, data: { providerSubId: subscriptionId, provider: ctx.payments!.name } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'billing.checkout_started', entity: 'subscription', entityId: subscriptionId, detail: { plan: req.body.plan } });
    });
    return { checkoutUrl };
  });

  r.post('/billing/cancel', { schema: { tags } }, async (req) => {
    const a = requireRole(req, ['owner']);
    if (!ctx.payments) throw new AppError(503, 'billing_not_configured', 'Online payment is not set up yet.');
    const sub = await withOrg(ctx.prisma, a.orgId, (tx) => tx.subscription.findUniqueOrThrow({ where: { orgId: a.orgId } }));
    if (!sub.providerSubId || sub.status === 'cancelled') throw new AppError(409, 'no_subscription', 'There is no active paid subscription.');
    await ctx.payments.cancelSubscription(sub.providerSubId, true);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await tx.subscription.update({ where: { orgId: a.orgId }, data: { cancelAtPeriodEnd: true } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'billing.cancel_requested', entity: 'subscription', entityId: sub.providerSubId! });
    });
    return { ok: true };
  });

  // Webhooks need the exact raw body for signature verification.
  await app.register(async (hooks) => {
    hooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    hooks.post('/webhooks/razorpay', { schema: { hide: true } }, async (req, reply) => {
      if (!ctx.payments) return reply.status(503).send({ error: { code: 'billing_not_configured', message: 'Billing is not configured.' } });
      const event = ctx.payments.parseWebhook(String(req.body ?? ''), req.headers);
      await withSystem(ctx.prisma, async (tx) => {
        // Idempotency: a replayed event id hits the primary key and is skipped.
        const inserted = await tx.$executeRaw`INSERT INTO webhook_events (id, provider, type) VALUES (${event.eventId}, ${ctx.payments!.name}, ${event.kind}) ON CONFLICT (id) DO NOTHING`;
        if (inserted === 0 || event.kind === 'ignored') return;
        await applyBillingEvent(tx, event, ctx.payments!.name);
      });
      return reply.status(200).send({ ok: true });
    });
  });
}
