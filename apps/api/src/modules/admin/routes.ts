import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { PLANS, type PlanCode } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withSystem } from '../../db.js';
import { engineVersion } from '../../lib/engine.js';
import { AppError, notFound } from '../../lib/errors.js';
import { requireAuth } from '../../plugins/auth.js';
import { processWebhookEvent } from '../billing/service.js';
import { effectivePlan } from '../billing/state.js';
import { COLUMNS, fieldCipher } from '../../lib/field-crypto.js';

/** Platform operators only. Checked against the database on every request. */
async function requireAdmin(ctx: AppContext, req: FastifyRequest) {
  const a = requireAuth(req);
  const user = await ctx.prisma.user.findUnique({ where: { id: a.userId }, select: { platformAdmin: true } });
  // 404, not 403: the admin surface does not advertise itself.
  if (!user?.platformAdmin) throw notFound('Page');
  return a;
}

const page = z.object({ q: z.string().trim().max(200).optional(), take: z.coerce.number().int().min(1).max(200).default(50) });

export async function adminRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['admin'];
  const log = (actorId: string, action: string, targetType: string, targetId: string, reason?: string) =>
    ctx.prisma.adminAction.create({ data: { actorId, action, targetType, targetId, reason: reason ?? null } });

  r.get('/admin/overview', { schema: { tags } }, async (req) => {
    await requireAdmin(ctx, req);
    const since = new Date(Date.now() - 86_400_000);
    return withSystem(ctx.prisma, async (tx) => {
      const subs = await tx.subscription.findMany({ select: { plan: true, status: true } });
      const byPlan: Record<string, number> = {};
      const byStatus: Record<string, number> = {};
      let mrrPaise = 0;
      for (const s of subs) {
        const eff = effectivePlan(s.plan, s.status);
        byPlan[eff] = (byPlan[eff] ?? 0) + 1;
        byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
        if (eff !== 'free') mrrPaise += PLANS[eff as PlanCode].pricePaise;
      }
      return {
        users: await tx.user.count(),
        unverifiedUsers: await tx.user.count({ where: { emailVerifiedAt: null } }),
        workspaces: await tx.organization.count(),
        projects: await tx.project.count({ where: { deletedAt: null } }),
        subscriptionsByPlan: byPlan,
        subscriptionsByStatus: byStatus,
        pastDue: await tx.subscription.count({ where: { status: { in: ['past_due', 'halted'] } } }),
        /** GST-inclusive monthly recurring revenue from active and past-due paid plans (estimate). */
        mrrPaise,
        failedWebhooks: await tx.webhookEvent.count({ where: { status: 'failed' } }),
        failedEmails24h: await tx.emailMessage.count({ where: { status: { in: ['failed', 'bounced', 'complained'] }, createdAt: { gte: since } } }),
        failedExports24h: await tx.export.count({ where: { status: 'failed', createdAt: { gte: since } } }),
      };
    });
  });

  r.get('/admin/health', { schema: { tags } }, async (req) => {
    await requireAdmin(ctx, req);
    const t = Date.now();
    await ctx.prisma.$queryRaw`SELECT 1`;
    return {
      database: { ok: true, latencyMs: Date.now() - t },
      engine: engineVersion(),
      environment: ctx.env.APP_ENV,
      payments: ctx.payments ? { provider: ctx.payments.name, mode: ctx.payments.mode } : null,
      email: { provider: ctx.mailer.provider, delivers: ctx.mailer.delivers, deliveryEvents: Boolean(ctx.env.RESEND_WEBHOOK_SECRET) },
      storage: ctx.env.STORAGE_DRIVER,
      uptimeSeconds: Math.round(process.uptime()),
    };
  });

  r.get('/admin/users', { schema: { tags, querystring: page } }, async (req) => {
    await requireAdmin(ctx, req);
    const { q, take } = req.query;
    const users = await withSystem(ctx.prisma, (tx) =>
      tx.user.findMany({
        where: q ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }] } : {},
        orderBy: { createdAt: 'desc' }, take,
        include: { memberships: { include: { org: { select: { id: true, name: true } } } } },
      }),
    );
    return users.map((u) => ({
      id: u.id, email: u.email, name: u.name, emailVerified: Boolean(u.emailVerifiedAt), platformAdmin: u.platformAdmin,
      suspendedAt: u.suspendedAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
      workspaces: u.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role })),
    }));
  });

  const reason = z.object({ reason: z.string().trim().min(3).max(500) });

  r.post('/admin/users/:id/suspend', { schema: { tags, params: z.object({ id: z.uuid() }), body: reason } }, async (req, reply) => {
    const a = await requireAdmin(ctx, req);
    if (req.params.id === a.userId) throw new AppError(400, 'self_suspend', 'You cannot suspend your own account.');
    const user = await ctx.prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw notFound('User');
    await ctx.prisma.$transaction([
      ctx.prisma.user.update({ where: { id: user.id }, data: { suspendedAt: new Date() } }),
      ctx.prisma.session.deleteMany({ where: { userId: user.id } }),
    ]);
    await log(a.userId, 'user.suspend', 'user', user.id, req.body.reason);
    return reply.status(204).send();
  });

  r.post('/admin/users/:id/unsuspend', { schema: { tags, params: z.object({ id: z.uuid() }), body: reason } }, async (req, reply) => {
    const a = await requireAdmin(ctx, req);
    const updated = await ctx.prisma.user.updateMany({ where: { id: req.params.id }, data: { suspendedAt: null } });
    if (updated.count === 0) throw notFound('User');
    await log(a.userId, 'user.unsuspend', 'user', req.params.id, req.body.reason);
    return reply.status(204).send();
  });

  r.get('/admin/workspaces', { schema: { tags, querystring: page } }, async (req) => {
    await requireAdmin(ctx, req);
    const { q, take } = req.query;
    const orgs = await withSystem(ctx.prisma, (tx) =>
      tx.organization.findMany({
        where: q ? { name: { contains: q, mode: 'insensitive' } } : {},
        orderBy: { createdAt: 'desc' }, take,
        include: { subscription: true, _count: { select: { memberships: true, projects: true } } },
      }),
    );
    return orgs.map((o) => ({
      id: o.id, name: o.name, createdAt: o.createdAt.toISOString(), suspendedAt: o.suspendedAt?.toISOString() ?? null,
      plan: o.subscription?.plan ?? 'free', status: o.subscription?.status ?? 'active',
      effectivePlan: effectivePlan(o.subscription?.plan ?? 'free', o.subscription?.status ?? 'active'),
      currentPeriodEnd: o.subscription?.currentPeriodEnd?.toISOString() ?? null,
      providerSubId: o.subscription?.providerSubId ?? null,
      members: o._count.memberships, projects: o._count.projects,
    }));
  });

  for (const [action, value] of [['suspend', true], ['unsuspend', false]] as const) {
    r.post(`/admin/workspaces/:id/${action}`, { schema: { tags, params: z.object({ id: z.uuid() }), body: reason } }, async (req, reply) => {
      const a = await requireAdmin(ctx, req);
      const updated = await withSystem(ctx.prisma, (tx) => tx.organization.updateMany({ where: { id: req.params.id }, data: { suspendedAt: value ? new Date() : null } }));
      if (updated.count === 0) throw notFound('Workspace');
      await log(a.userId, `workspace.${action}`, 'workspace', req.params.id, req.body.reason);
      return reply.status(204).send();
    });
  }

  r.get('/admin/webhooks', { schema: { tags, querystring: z.object({ status: z.enum(['received', 'processed', 'ignored', 'failed']).optional(), take: z.coerce.number().int().min(1).max(200).default(50) }) } }, async (req) => {
    await requireAdmin(ctx, req);
    const rows = await ctx.prisma.webhookEvent.findMany({ where: req.query.status ? { status: req.query.status } : {}, orderBy: { receivedAt: 'desc' }, take: req.query.take });
    return rows.map((w) => ({ id: w.id, provider: w.provider, type: w.type, status: w.status, attempts: w.attempts, error: w.error, receivedAt: w.receivedAt.toISOString(), processedAt: w.processedAt?.toISOString() ?? null }));
  });

  r.post('/admin/webhooks/:id/reprocess', { schema: { tags, params: z.object({ id: z.string().min(1).max(200) }) } }, async (req) => {
    const a = await requireAdmin(ctx, req);
    const row = await ctx.prisma.webhookEvent.findUnique({ where: { id: req.params.id } });
    if (!row) throw notFound('Webhook event');
    if (row.status !== 'failed' && row.status !== 'received') throw new AppError(409, 'not_failed', 'Only failed or unprocessed events can be reprocessed.');
    await log(a.userId, 'webhook.reprocess', 'webhook_event', row.id);
    try {
      return { outcome: await processWebhookEvent(ctx, row.id) };
    } catch (err) {
      throw new AppError(500, 'reprocess_failed', `Processing failed again: ${(err as Error).message}`.slice(0, 300));
    }
  });

  r.get('/admin/emails', { schema: { tags, querystring: z.object({ status: z.enum(['logged', 'accepted', 'delivered', 'delayed', 'bounced', 'complained', 'failed']).optional(), q: z.string().trim().max(200).optional(), take: z.coerce.number().int().min(1).max(200).default(50) }) } }, async (req) => {
    await requireAdmin(ctx, req);
    // Recipients are encrypted: search is an exact (case-insensitive) address match via the blind index.
    const fc = fieldCipher(ctx.env);
    const rows = await ctx.prisma.emailMessage.findMany({
      where: { ...(req.query.status ? { status: req.query.status } : {}), ...(req.query.q ? { toAddressHash: fc.blindIndex(req.query.q, COLUMNS.emailTo) } : {}) },
      orderBy: { createdAt: 'desc' }, take: req.query.take,
    });
    return rows.map((m) => ({ id: m.id, to: fc.decrypt(m.toAddress, COLUMNS.emailTo), template: m.template, provider: m.provider, providerMessageId: m.providerMessageId, status: m.status, error: m.error, createdAt: m.createdAt.toISOString(), updatedAt: m.updatedAt.toISOString() }));
  });

  r.get('/admin/audit', { schema: { tags, querystring: z.object({ orgId: z.uuid().optional(), take: z.coerce.number().int().min(1).max(200).default(100) }) } }, async (req) => {
    await requireAdmin(ctx, req);
    const [events, actions] = await withSystem(ctx.prisma, async (tx) => [
      await tx.auditLog.findMany({ where: req.query.orgId ? { orgId: req.query.orgId } : {}, orderBy: { createdAt: 'desc' }, take: req.query.take }),
      await tx.adminAction.findMany({ orderBy: { createdAt: 'desc' }, take: req.query.take }),
    ] as const);
    return {
      events: events.map((e) => ({ id: e.id.toString(), orgId: e.orgId, actorId: e.actorId, action: e.action, entity: e.entity, entityId: e.entityId, detail: e.detail, createdAt: e.createdAt.toISOString() })),
      adminActions: actions.map((x) => ({ id: x.id.toString(), actorId: x.actorId, action: x.action, targetType: x.targetType, targetId: x.targetId, reason: x.reason, createdAt: x.createdAt.toISOString() })),
    };
  });

  r.get('/admin/exports/failures', { schema: { tags } }, async (req) => {
    await requireAdmin(ctx, req);
    const rows = await withSystem(ctx.prisma, (tx) => tx.export.findMany({ where: { status: 'failed' }, orderBy: { createdAt: 'desc' }, take: 100 }));
    return rows.map((e) => ({ id: e.id, orgId: e.orgId, projectId: e.projectId, format: e.format, error: e.error, engineVersion: e.engineVersion, createdAt: e.createdAt.toISOString() }));
  });
}
