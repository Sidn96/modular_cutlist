import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  defaultPlanInput,
  draftSaveSchema,
  normalizePlanInput,
  projectCreateSchema,
  type PlanInput,
  type ProjectDetail,
  type ProjectSummary,
  type RevisionSummary,
} from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg, withSystem, type Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { inputHash, randomToken, sha256 } from '../../lib/crypto.js';
import { AppError, conflict, notFound, paymentRequired } from '../../lib/errors.js';
import { entitlementsOf, requireAuth, requireRole, type AuthContext } from '../../plugins/auth.js';
import { FAIR_USE, projectCeiling } from '@panelura/contracts';

const idParams = z.object({ id: z.uuid() });
const EDITORS = ['owner', 'admin', 'designer'] as const;

function summary(p: { id: string; name: string; currentRevision: number; archivedAt: Date | null; updatedAt: Date; cutRevision?: number | null }): ProjectSummary {
  return { id: p.id, name: p.name, currentRevision: p.currentRevision, archived: Boolean(p.archivedAt), updatedAt: p.updatedAt.toISOString(), cutRevision: p.cutRevision ?? null };
}

/** If-Match: "<revision>" — required for every write that changes project contents. */
function expectedRevision(req: FastifyRequest): number {
  const raw = req.headers['if-match'];
  const n = Number(String(raw ?? '').replaceAll('"', ''));
  if (!raw || !Number.isInteger(n) || n < 0) throw new AppError(428, 'if_match_required', 'Send the revision you edited in the If-Match header.');
  return n;
}

async function liveProject(tx: Tx, id: string) {
  const p = await tx.project.findFirst({ where: { id, deletedAt: null } });
  if (!p) throw notFound('Project');
  return p;
}

async function currentInputs(tx: Tx, projectId: string, revision: number): Promise<PlanInput> {
  const rev = await tx.projectRevision.findUniqueOrThrow({ where: { projectId_number: { projectId, number: revision } } });
  // Designs saved before newer cabinet fields existed come back with their defaults.
  return normalizePlanInput(rev.inputs as unknown as PlanInput);
}

/**
 * Append a revision if nobody saved since `expected`. The conditional update is
 * the concurrency check: it matches zero rows when another save won the race.
 */
export async function appendRevision(
  tx: Tx,
  a: AuthContext,
  projectId: string,
  expected: number,
  inputs: PlanInput,
  kind: 'autosave' | 'named',
  label: string | null,
) {
  const next = expected + 1;
  const updated = await tx.project.updateMany({ where: { id: projectId, deletedAt: null, currentRevision: expected }, data: { currentRevision: next } });
  if (updated.count === 0) {
    const current = await tx.project.findFirst({ where: { id: projectId, deletedAt: null } });
    if (!current) throw notFound('Project');
    throw conflict('revision_conflict', 'This project was changed somewhere else. Reload to see the latest version.', { currentRevision: current.currentRevision });
  }
  await tx.projectRevision.create({
    data: {
      orgId: a.orgId,
      projectId,
      number: next,
      kind,
      label,
      inputs: inputs as unknown as Prisma.InputJsonValue,
      contractVersion: inputs.contractVersion,
      inputHash: inputHash(inputs),
      createdBy: a.userId,
    },
  });
  // Keep only the newest autosave after the last named revision: autosaves between the
  // previous named revision and this one are superseded (by a newer autosave or a named save).
  const lastNamed = await tx.projectRevision.findFirst({ where: { projectId, kind: 'named', number: { lt: next } }, orderBy: { number: 'desc' } });
  await tx.projectRevision.deleteMany({
    where: { projectId, kind: 'autosave', number: { gt: lastNamed?.number ?? 0, lt: next } },
  });
  return next;
}

/** Project limit (plan limit, or fair use on unlimited plans). Locked so parallel creates cannot overshoot. */
async function assertProjectRoom(tx: Tx, a: AuthContext) {
  const ent = entitlementsOf(a);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`projects:${a.orgId}`}))`;
  const count = await tx.project.count({ where: { deletedAt: null } });
  if (count >= projectCeiling(ent)) {
    throw paymentRequired(ent.maxProjects === null
      ? `Fair-use limit reached: ${FAIR_USE.maxProjects} active projects per workspace. Delete old projects or contact support.`
      : `Your plan allows ${ent.maxProjects} project${ent.maxProjects === 1 ? '' : 's'}. Delete one, or upgrade for more.`);
  }
}

export async function projectRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['projects'];

  r.get(
    '/projects',
    { schema: { tags, querystring: z.object({ archived: z.stringbool().default(false), limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.uuid().optional() }) } },
    async (req) => {
      const a = requireAuth(req);
      const { archived, limit, cursor } = req.query;
      const rows = await withOrg(ctx.prisma, a.orgId, (tx) =>
        tx.project.findMany({
          where: { deletedAt: null, archivedAt: archived ? { not: null } : null },
          orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          take: limit + 1,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        }),
      );
      const page = rows.slice(0, limit);
      return { items: page.map(summary), nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
    },
  );

  r.post('/projects', { schema: { tags, body: projectCreateSchema } }, async (req, reply) => {
    const a = requireRole(req, [...EDITORS]);
    const inputs = req.body.inputs ?? defaultPlanInput();
    const project = await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await assertProjectRoom(tx, a);
      const p = await tx.project.create({ data: { orgId: a.orgId, name: req.body.name, createdBy: a.userId } });
      await appendRevision(tx, a, p.id, 0, inputs, 'named', 'Created');
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.created', entity: 'project', entityId: p.id });
      return tx.project.findUniqueOrThrow({ where: { id: p.id } });
    });
    return reply.status(201).send(summary(project));
  });

  r.get('/projects/:id', { schema: { tags, params: idParams } }, async (req): Promise<ProjectDetail> => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const p = await liveProject(tx, req.params.id);
      return { ...summary(p), inputs: await currentInputs(tx, p.id, p.currentRevision) };
    });
  });

  r.patch('/projects/:id', { schema: { tags, params: idParams, body: z.object({ name: z.string().trim().min(1).max(120).optional(), archived: z.boolean().optional() }) } }, async (req) => {
    const a = requireRole(req, [...EDITORS]);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      const p = await tx.project.update({
        where: { id: req.params.id },
        data: {
          ...(req.body.name ? { name: req.body.name } : {}),
          ...(req.body.archived === undefined ? {} : { archivedAt: req.body.archived ? new Date() : null }),
        },
      });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.updated', entity: 'project', entityId: p.id, detail: req.body });
      return summary(p);
    });
  });

  // Soft delete: hidden at once, purged by a maintenance job after 30 days.
  r.delete('/projects/:id', { schema: { tags, params: idParams } }, async (req, reply) => {
    const a = requireRole(req, ['owner', 'admin', 'designer']);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      await tx.project.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.deleted', entity: 'project', entityId: req.params.id });
    });
    return reply.status(204).send();
  });

  r.put('/projects/:id/draft', { schema: { tags, params: idParams, body: draftSaveSchema } }, async (req) => {
    const a = requireRole(req, [...EDITORS]);
    const expected = expectedRevision(req);
    const revision = await withOrg(ctx.prisma, a.orgId, (tx) =>
      appendRevision(tx, a, req.params.id, expected, req.body.inputs, req.body.label ? 'named' : 'autosave', req.body.label ?? null),
    );
    return { currentRevision: revision };
  });

  r.get('/projects/:id/revisions', { schema: { tags, params: idParams } }, async (req): Promise<RevisionSummary[]> => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      const revs = await tx.projectRevision.findMany({ where: { projectId: req.params.id }, orderBy: { number: 'desc' }, take: 200 });
      return revs.map((r) => ({ number: r.number, kind: r.kind, label: r.label, createdAt: r.createdAt.toISOString(), createdBy: r.createdBy }));
    });
  });

  r.get('/projects/:id/revisions/:number', { schema: { tags, params: z.object({ id: z.uuid(), number: z.coerce.number().int().min(1) }) } }, async (req) => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      const rev = await tx.projectRevision.findUnique({ where: { projectId_number: { projectId: req.params.id, number: req.params.number } } });
      if (!rev) throw notFound('Revision');
      return { number: rev.number, kind: rev.kind, label: rev.label, inputs: rev.inputs as unknown as PlanInput, inputHash: rev.inputHash };
    });
  });

  r.post('/projects/:id/revisions/:number/restore', { schema: { tags, params: z.object({ id: z.uuid(), number: z.coerce.number().int().min(1) }) } }, async (req) => {
    const a = requireRole(req, [...EDITORS]);
    const expected = expectedRevision(req);
    const revision = await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      const rev = await tx.projectRevision.findUnique({ where: { projectId_number: { projectId: req.params.id, number: req.params.number } } });
      if (!rev) throw notFound('Revision');
      const n = await appendRevision(tx, a, req.params.id, expected, rev.inputs as unknown as PlanInput, 'named', `Restored revision ${rev.number}`);
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.restored', entity: 'project', entityId: req.params.id, detail: { from: rev.number } });
      return n;
    });
    return { currentRevision: revision };
  });

  r.post('/projects/:id/duplicate', { schema: { tags, params: idParams } }, async (req, reply) => {
    const a = requireRole(req, [...EDITORS]);
    const project = await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await assertProjectRoom(tx, a);
      const src = await liveProject(tx, req.params.id);
      const inputs = await currentInputs(tx, src.id, src.currentRevision);
      const p = await tx.project.create({ data: { orgId: a.orgId, name: `${src.name} (copy)`, createdBy: a.userId } });
      await appendRevision(tx, a, p.id, 0, inputs, 'named', `Copied from ${src.name}`);
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.duplicated', entity: 'project', entityId: p.id, detail: { from: src.id } });
      return tx.project.findUniqueOrThrow({ where: { id: p.id } });
    });
    return reply.status(201).send(summary(project));
  });

  // ----- Read-only share links -----

  r.post('/projects/:id/share-links', { schema: { tags, params: idParams, body: z.object({ expiresInDays: z.number().int().min(1).max(365).nullable().default(30) }) } }, async (req, reply) => {
    const a = requireRole(req, [...EDITORS]);
    const token = randomToken();
    const id = sha256(token);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      const expiresAt = req.body.expiresInDays ? new Date(Date.now() + req.body.expiresInDays * 86_400_000) : null;
      await tx.shareLink.create({ data: { id, orgId: a.orgId, projectId: req.params.id, createdBy: a.userId, expiresAt } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.shared', entity: 'project', entityId: req.params.id });
    });
    return reply.status(201).send({ id, url: `${ctx.env.APP_ORIGIN}/shared/${token}` });
  });

  r.get('/projects/:id/share-links', { schema: { tags, params: idParams } }, async (req) => {
    const a = requireAuth(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      await liveProject(tx, req.params.id);
      return tx.shareLink.findMany({ where: { projectId: req.params.id, revokedAt: null }, select: { id: true, expiresAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
    });
  });

  r.delete('/share-links/:id', { schema: { tags, params: z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) }) } }, async (req, reply) => {
    const a = requireRole(req, [...EDITORS]);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const link = await tx.shareLink.findUnique({ where: { id: req.params.id } });
      if (!link) throw notFound('Share link');
      await tx.shareLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'project.share_revoked', entity: 'project', entityId: link.projectId });
    });
    return reply.status(204).send();
  });

  // Public, read-only.
  r.get('/shared/:token', { schema: { tags, params: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const link = await withSystem(ctx.prisma, (tx) => tx.shareLink.findUnique({ where: { id: sha256(req.params.token) } }));
    if (!link || link.revokedAt || (link.expiresAt && link.expiresAt < new Date())) throw notFound('Shared project');
    return withOrg(ctx.prisma, link.orgId, async (tx) => {
      const p = await liveProject(tx, link.projectId);
      return { name: p.name, currentRevision: p.currentRevision, inputs: await currentInputs(tx, p.id, p.currentRevision) };
    });
  });

}
