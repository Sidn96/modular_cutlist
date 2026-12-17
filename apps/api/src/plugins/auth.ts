import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@panelura/contracts';
import type { AppContext } from '../context.js';
import { withOrg } from '../db.js';
import { sha256 } from '../lib/crypto.js';
import { AppError, forbidden } from '../lib/errors.js';
import { effectivePlan } from '../lib/plans.js';
import { PLANS, type PlanCode } from '@panelura/contracts';

export const SESSION_COOKIE = 'sid';
export const SESSION_DAYS = 30;

export interface AuthContext {
  sessionId: string;
  userId: string;
  orgId: string;
  role: Role;
  plan: PlanCode;
  /** Workspace suspended by an operator: read-only. */
  orgSuspended: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

/** Resolve the session cookie into user + org + role + plan. Runs on every request. */
export function sessionResolver(ctx: AppContext) {
  return async (req: FastifyRequest) => {
    req.auth = null;
    const raw = req.cookies[SESSION_COOKIE];
    if (!raw) return;
    const id = sha256(raw);
    const session = await ctx.prisma.session.findUnique({ where: { id }, include: { user: { select: { suspendedAt: true } } } });
    if (!session || session.expiresAt < new Date() || session.user.suspendedAt) return;

    const found = await withOrg(ctx.prisma, session.orgId, async (tx) => {
      const membership = await tx.membership.findUnique({
        where: { orgId_userId: { orgId: session.orgId, userId: session.userId } },
      });
      const sub = await tx.subscription.findUnique({ where: { orgId: session.orgId } });
      const org = await tx.organization.findUnique({ where: { id: session.orgId }, select: { suspendedAt: true } });
      return membership
        ? { role: membership.role, plan: effectivePlan(sub?.plan ?? 'free', sub?.status ?? 'active'), orgSuspended: Boolean(org?.suspendedAt) }
        : null;
    });
    if (!found) return;

    // Sliding expiry, written at most once an hour.
    if (Date.now() - session.lastSeenAt.getTime() > 3_600_000) {
      await ctx.prisma.session.update({
        where: { id },
        data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) },
      });
    }
    req.auth = { sessionId: id, userId: session.userId, orgId: session.orgId, role: found.role, plan: found.plan, orgSuspended: found.orgSuspended };
  };
}

export function requireAuth(req: FastifyRequest): AuthContext {
  if (!req.auth) throw new AppError(401, 'unauthenticated', 'Please sign in.');
  return req.auth;
}

export function requireRole(req: FastifyRequest, roles: Role[]): AuthContext {
  const a = requireAuth(req);
  if (!roles.includes(a.role)) throw forbidden();
  return a;
}

export const entitlementsOf = (a: AuthContext) => PLANS[a.plan].entitlements;

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}
