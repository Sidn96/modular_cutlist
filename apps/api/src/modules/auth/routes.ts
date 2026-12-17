import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import argon2 from 'argon2';
import { z } from 'zod';
import { loginSchema, PLANS, registerSchema, STARTER_MATERIALS, type Me, type VerificationEmailState } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg, withSystem, type Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { deliver, type Delivery } from '../../lib/mail.js';
import { requireAuth, SESSION_COOKIE, SESSION_DAYS, setSessionCookie } from '../../plugins/auth.js';
import { rupeesToPaise } from '../../lib/units.js';

const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
// Used to spend the same time on unknown emails as on wrong passwords.
const DUMMY_HASH = await argon2.hash('not-a-real-password', ARGON);

export const hashPassword = (pw: string) => argon2.hash(pw, ARGON);

export async function startSession(ctx: AppContext, reply: FastifyReply, userId: string, orgId: string) {
  const token = randomToken();
  await ctx.prisma.session.create({
    data: { id: sha256(token), userId, orgId, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) },
  });
  setSessionCookie(reply, token, ctx.env.NODE_ENV === 'production');
}

export async function seedWorkspace(tx: Tx, orgId: string) {
  await tx.subscription.create({ data: { orgId, plan: 'free', status: 'active' } });
  await tx.material.createMany({
    data: STARTER_MATERIALS.map((m) => ({
      orgId,
      code: m.id,
      name: m.name,
      thicknessMm: m.thicknessMm,
      sheetLengthMm: m.sheetLengthMm,
      sheetWidthMm: m.sheetWidthMm,
      hasGrain: m.hasGrain,
      pricePaise: rupeesToPaise(m.pricePerSheet),
    })),
  });
}

const RESEND_COOLDOWN_MS = 60_000;

/** Issue a single-use token and ask the provider to email it. Returns what actually happened. */
async function sendToken(ctx: AppContext, user: { id: string; email: string; name: string }, purpose: 'verify_email' | 'reset_password'): Promise<Delivery> {
  const token = randomToken();
  const hours = purpose === 'verify_email' ? 72 : 1;
  await ctx.prisma.$transaction([
    // Only the newest link of each kind works.
    ctx.prisma.userToken.updateMany({ where: { userId: user.id, purpose, usedAt: null }, data: { usedAt: new Date() } }),
    ctx.prisma.userToken.create({ data: { id: sha256(token), userId: user.id, purpose, expiresAt: new Date(Date.now() + hours * 3_600_000) } }),
  ]);
  const path = purpose === 'verify_email' ? 'verify-email' : 'reset-password';
  const url = `${ctx.env.APP_ORIGIN}/${path}?token=${token}`;
  return purpose === 'verify_email'
    ? deliver(ctx, { to: user.email, userId: user.id, template: 'verify_email', data: { name: user.name, url } })
    : deliver(ctx, { to: user.email, userId: user.id, template: 'reset_password', data: { url } });
}

/** Mark a token used. Atomic: two concurrent uses of one link cannot both succeed. */
async function consumeToken(ctx: AppContext, token: string, purpose: 'verify_email' | 'reset_password') {
  const id = sha256(token);
  const now = new Date();
  const claimed = await ctx.prisma.userToken.updateMany({ where: { id, purpose, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (claimed.count !== 1) {
    const row = await ctx.prisma.userToken.findUnique({ where: { id } });
    const expired = row && row.purpose === purpose && !row.usedAt && row.expiresAt <= now;
    throw new AppError(400, expired ? 'token_expired' : 'invalid_token', expired ? 'This link has expired. Request a new one.' : 'This link is invalid or has already been used.');
  }
  return ctx.prisma.userToken.findUniqueOrThrow({ where: { id } });
}

export async function verificationState(ctx: AppContext, userId: string): Promise<VerificationEmailState | null> {
  const last = await ctx.prisma.emailMessage.findFirst({ where: { userId, template: 'verify_email' }, orderBy: { createdAt: 'desc' } });
  if (!last) return null;
  return { status: last.status, at: last.createdAt.toISOString(), devOnly: last.provider === 'log' || last.provider === 'memory' };
}

export async function loadMe(ctx: AppContext, a: { userId: string; orgId: string; role: Me['role']; plan: Me['plan'] }): Promise<Me> {
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
  const org = await withOrg(ctx.prisma, a.orgId, (tx) => tx.organization.findUniqueOrThrow({ where: { id: a.orgId } }));
  return {
    user: { id: user.id, email: user.email, name: user.name, emailVerified: Boolean(user.emailVerifiedAt), platformAdmin: user.platformAdmin },
    verificationEmail: user.emailVerifiedAt ? null : await verificationState(ctx, user.id),
    org: { id: org.id, name: org.name },
    role: a.role,
    plan: a.plan,
    entitlements: PLANS[a.plan].entitlements,
  };
}

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const strict = { config: { rateLimit: { max: ctx.env.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } } };

  r.post('/auth/register', { ...strict, schema: { body: registerSchema, tags: ['auth'] } }, async (req, reply) => {
    const { name, email, password, workspaceName } = req.body;
    const passwordHash = await hashPassword(password);
    const created = await withSystem(ctx.prisma, async (tx) => {
      if (await tx.user.findUnique({ where: { email } })) {
        throw new AppError(409, 'email_taken', 'An account with this email already exists. Try signing in.');
      }
      const user = await tx.user.create({ data: { email, name, passwordHash } });
      const org = await tx.organization.create({ data: { name: workspaceName } });
      await tx.membership.create({ data: { orgId: org.id, userId: user.id, role: 'owner' } });
      await seedWorkspace(tx, org.id);
      await audit(tx, { orgId: org.id, actorId: user.id, action: 'workspace.created', entity: 'organization', entityId: org.id });
      return { user, org };
    });
    // The response carries the real delivery outcome (me.verificationEmail); a failure does not block sign-up.
    await sendToken(ctx, created.user, 'verify_email');
    await startSession(ctx, reply, created.user.id, created.org.id);
    return reply.status(201).send(await loadMe(ctx, { userId: created.user.id, orgId: created.org.id, role: 'owner', plan: 'free' }));
  });

  r.post('/auth/login', { ...strict, schema: { body: loginSchema, tags: ['auth'] } }, async (req, reply) => {
    const { email, password } = req.body;
    const user = await ctx.prisma.user.findUnique({ where: { email } });
    const ok = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);
    if (!user || !ok) throw new AppError(401, 'bad_credentials', 'Email or password is incorrect.');
    if (user.suspendedAt) throw new AppError(403, 'account_suspended', 'This account is suspended. Contact support.');
    const membership = await withSystem(ctx.prisma, (tx) =>
      tx.membership.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } }),
    );
    if (!membership) throw new AppError(403, 'no_workspace', 'This account is not a member of any workspace.');
    await startSession(ctx, reply, user.id, membership.orgId);
    return reply.status(204).send();
  });

  r.post('/auth/logout', { schema: { tags: ['auth'] } }, async (req, reply) => {
    if (req.auth) await ctx.prisma.session.deleteMany({ where: { id: req.auth.sessionId } });
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.status(204).send();
  });

  r.get('/me', { schema: { tags: ['auth'] } }, async (req) => loadMe(ctx, requireAuth(req)));

  r.get('/me/workspaces', { schema: { tags: ['auth'] } }, async (req) => {
    const a = requireAuth(req);
    return withSystem(ctx.prisma, async (tx) => {
      const ms = await tx.membership.findMany({ where: { userId: a.userId }, include: { org: true }, orderBy: { createdAt: 'asc' } });
      return ms.map((m) => ({ id: m.orgId, name: m.org.name, role: m.role, current: m.orgId === a.orgId }));
    });
  });

  r.post('/auth/switch-workspace', { schema: { body: z.object({ orgId: z.uuid() }), tags: ['auth'] } }, async (req, reply) => {
    const a = requireAuth(req);
    const m = await withOrg(ctx.prisma, req.body.orgId, (tx) =>
      tx.membership.findUnique({ where: { orgId_userId: { orgId: req.body.orgId, userId: a.userId } } }),
    );
    if (!m) throw new AppError(403, 'forbidden', 'You are not a member of that workspace.');
    await ctx.prisma.session.update({ where: { id: a.sessionId }, data: { orgId: req.body.orgId } });
    return reply.status(204).send();
  });

  r.post('/auth/verify-email', { schema: { body: z.object({ token: z.string().min(10) }), tags: ['auth'] } }, async (req, reply) => {
    const row = await consumeToken(ctx, req.body.token, 'verify_email');
    const user = await ctx.prisma.user.update({ where: { id: row.userId }, data: { emailVerifiedAt: new Date() } });
    await deliver(ctx, { to: user.email, userId: user.id, template: 'welcome', data: { name: user.name, url: ctx.env.APP_ORIGIN + '/app' } });
    return reply.status(204).send();
  });

  r.post('/auth/resend-verification', { ...strict, schema: { tags: ['auth'] } }, async (req, reply) => {
    const a = requireAuth(req);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
    if (user.emailVerifiedAt) throw new AppError(409, 'already_verified', 'This email address is already confirmed.');
    const last = await ctx.prisma.emailMessage.findFirst({ where: { userId: user.id, template: 'verify_email', status: { not: 'failed' } }, orderBy: { createdAt: 'desc' } });
    if (last && Date.now() - last.createdAt.getTime() < RESEND_COOLDOWN_MS) {
      throw new AppError(429, 'resend_cooldown', 'A link was sent less than a minute ago. Please wait before asking again.');
    }
    await sendToken(ctx, user, 'verify_email');
    return reply.status(200).send({ verificationEmail: await verificationState(ctx, user.id) });
  });

  r.post(
    '/auth/password-reset/request',
    { ...strict, schema: { body: z.object({ email: z.email().transform((e) => e.toLowerCase()) }), tags: ['auth'] } },
    async (req, reply) => {
      const user = await ctx.prisma.user.findUnique({ where: { email: req.body.email } });
      // Same response whether or not the account exists.
      if (user && !user.suspendedAt) await sendToken(ctx, user, 'reset_password');
      return reply.status(204).send();
    },
  );

  r.post(
    '/auth/password-reset/confirm',
    { ...strict, schema: { body: z.object({ token: z.string().min(10), password: z.string().min(10).max(200) }), tags: ['auth'] } },
    async (req, reply) => {
      const row = await consumeToken(ctx, req.body.token, 'reset_password');
      await ctx.prisma.$transaction([
        ctx.prisma.user.update({ where: { id: row.userId }, data: { passwordHash: await hashPassword(req.body.password) } }),
        ctx.prisma.session.deleteMany({ where: { userId: row.userId } }),
      ]);
      return reply.status(204).send();
    },
  );

  r.post(
    '/auth/change-password',
    { ...strict, schema: { body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(10).max(200) }), tags: ['auth'] } },
    async (req, reply) => {
      const a = requireAuth(req);
      const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
      if (!(await argon2.verify(user.passwordHash, req.body.currentPassword))) {
        throw new AppError(400, 'bad_credentials', 'Your current password is incorrect.');
      }
      await ctx.prisma.$transaction([
        ctx.prisma.user.update({ where: { id: a.userId }, data: { passwordHash: await hashPassword(req.body.newPassword) } }),
        // Sign out every other session; keep this one.
        ctx.prisma.session.deleteMany({ where: { userId: a.userId, id: { not: a.sessionId } } }),
      ]);
      return reply.status(204).send();
    },
  );
}
