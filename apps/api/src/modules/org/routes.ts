import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import argon2 from 'argon2';
import { z } from 'zod';
import { ROLES } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg, withSystem } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { AppError, conflict, notFound, paymentRequired } from '../../lib/errors.js';
import { deliver } from '../../lib/mail.js';
import { effectivePlan } from '../../lib/plans.js';
import { PLANS } from '@panelura/contracts';
import { entitlementsOf, requireAuth, requireRole } from '../../plugins/auth.js';
import { hashPassword, startSession } from '../auth/routes.js';
import { COLUMNS, fieldCipher } from '../../lib/field-crypto.js';

const INVITE_DAYS = 7;

export async function orgRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['workspace'];

  r.get('/org', { schema: { tags } }, async (req) => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, (tx) => tx.organization.findUniqueOrThrow({ where: { id: a.orgId }, select: { id: true, name: true, createdAt: true } }));
  });

  r.patch('/org', { schema: { tags, body: z.object({ name: z.string().trim().min(1).max(80) }) } }, async (req) => {
    const a = requireRole(req, ['owner', 'admin']);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const org = await tx.organization.update({ where: { id: a.orgId }, data: { name: req.body.name }, select: { id: true, name: true } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'workspace.renamed', entity: 'organization', entityId: a.orgId });
      return org;
    });
  });

  r.get('/org/members', { schema: { tags } }, async (req) => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const members = await tx.membership.findMany({ include: { user: { select: { id: true, email: true, name: true } } }, orderBy: { createdAt: 'asc' } });
      const invites = await tx.invite.findMany({ where: { acceptedAt: null, expiresAt: { gt: new Date() } }, select: { email: true, role: true, expiresAt: true } });
      const fc = fieldCipher(ctx.env);
      return { members: members.map((m) => ({ ...m.user, role: m.role, joinedAt: m.createdAt })), invites: invites.map((i) => ({ ...i, email: fc.decrypt(i.email, COLUMNS.inviteEmail) })) };
    });
  });

  r.post('/org/invites', { schema: { tags, body: z.object({ email: z.email().transform((e) => e.toLowerCase()), role: z.enum(ROLES).exclude(['owner']) }) } }, async (req, reply) => {
    const a = requireRole(req, ['owner', 'admin']);
    const token = randomToken();
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const members = await tx.membership.count();
      const pending = await tx.invite.count({ where: { acceptedAt: null, expiresAt: { gt: new Date() } } });
      const max = entitlementsOf(a).maxMembers;
      if (members + pending >= max) throw paymentRequired(`Your plan allows ${max} member${max === 1 ? '' : 's'}. Upgrade to invite more people.`);
      await tx.invite.create({
        data: { id: sha256(token), orgId: a.orgId, email: fieldCipher(ctx.env).encrypt(req.body.email, COLUMNS.inviteEmail), role: req.body.role, invitedBy: a.userId, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) },
      });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'member.invited', entity: 'invite', detail: { email: req.body.email, role: req.body.role } });
    });
    const org = await withOrg(ctx.prisma, a.orgId, (tx) => tx.organization.findUniqueOrThrow({ where: { id: a.orgId } }));
    const sent = await deliver(ctx, {
      to: req.body.email, userId: null, template: 'invite',
      data: { orgName: org.name, url: `${ctx.env.APP_ORIGIN}/accept-invite?token=${token}`, days: INVITE_DAYS },
    });
    // The invite exists either way; the UI tells the inviter whether the email went out.
    return reply.status(201).send({ ok: true, email: sent.status });
  });

  // Public: accept an invite as a new user, or as an existing user by confirming their password.
  r.post(
    '/invites/accept',
    { config: { rateLimit: { max: ctx.env.INVITE_ACCEPT_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } }, schema: { tags, body: z.object({ token: z.string().min(10), name: z.string().trim().min(1).max(80).optional(), password: z.string().min(1).max(200) }) } },
    async (req, reply) => {
      const { token, name, password } = req.body;
      const result = await withSystem(ctx.prisma, async (tx) => {
        const invite = await tx.invite.findUnique({ where: { id: sha256(token) } });
        if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) throw new AppError(400, 'invalid_token', 'This invite is invalid or has expired.');
        // Re-check the member limit: the plan may have changed since the invite was sent.
        const sub = await tx.subscription.findUnique({ where: { orgId: invite.orgId } });
        const max = PLANS[effectivePlan(sub?.plan ?? 'free', sub?.status ?? 'active')].entitlements.maxMembers;
        if ((await tx.membership.count({ where: { orgId: invite.orgId } })) >= max) {
          throw paymentRequired('This workspace has reached its member limit. Ask the owner to upgrade the plan.');
        }
        const email = fieldCipher(ctx.env).decrypt(invite.email, COLUMNS.inviteEmail);
        let user = await tx.user.findUnique({ where: { email } });
        if (user) {
          if (!(await argon2.verify(user.passwordHash, password))) throw new AppError(401, 'bad_credentials', 'Password is incorrect.');
        } else {
          if (!name) throw new AppError(400, 'name_required', 'Enter your name to create your account.');
          if (password.length < 10) throw new AppError(400, 'weak_password', 'Use at least 10 characters for your password.');
          // The invite link proves the email address.
          user = await tx.user.create({ data: { email, name, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() } });
        }
        await tx.membership.upsert({
          where: { orgId_userId: { orgId: invite.orgId, userId: user.id } },
          create: { orgId: invite.orgId, userId: user.id, role: invite.role },
          update: {},
        });
        await tx.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
        await audit(tx, { orgId: invite.orgId, actorId: user.id, action: 'member.joined', entity: 'membership', entityId: user.id });
        return { userId: user.id, orgId: invite.orgId };
      });
      await startSession(ctx, reply, result.userId, result.orgId);
      return reply.status(204).send();
    },
  );

  r.patch('/org/members/:userId', { schema: { tags, params: z.object({ userId: z.uuid() }), body: z.object({ role: z.enum(ROLES) }) } }, async (req) => {
    const a = requireRole(req, ['owner']);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const m = await tx.membership.findUnique({ where: { orgId_userId: { orgId: a.orgId, userId: req.params.userId } } });
      if (!m) throw notFound('Member');
      if (m.role === 'owner' && req.body.role !== 'owner' && (await tx.membership.count({ where: { role: 'owner' } })) === 1) {
        throw conflict('last_owner', 'A workspace needs at least one owner.');
      }
      await tx.membership.update({ where: { orgId_userId: { orgId: a.orgId, userId: req.params.userId } }, data: { role: req.body.role } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'member.role_changed', entity: 'membership', entityId: req.params.userId, detail: { role: req.body.role } });
      return { ok: true };
    });
  });

  r.delete('/org/members/:userId', { schema: { tags, params: z.object({ userId: z.uuid() }) } }, async (req, reply) => {
    const a = requireRole(req, ['owner', 'admin']);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const m = await tx.membership.findUnique({ where: { orgId_userId: { orgId: a.orgId, userId: req.params.userId } } });
      if (!m) throw notFound('Member');
      if (m.role === 'owner' && a.role !== 'owner') throw new AppError(403, 'forbidden', 'Only an owner can remove an owner.');
      if (m.role === 'owner' && (await tx.membership.count({ where: { role: 'owner' } })) === 1) throw conflict('last_owner', 'A workspace needs at least one owner.');
      await tx.membership.delete({ where: { orgId_userId: { orgId: a.orgId, userId: req.params.userId } } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'member.removed', entity: 'membership', entityId: req.params.userId });
    });
    await ctx.prisma.session.deleteMany({ where: { userId: req.params.userId, orgId: a.orgId } });
    return reply.status(204).send();
  });
}
