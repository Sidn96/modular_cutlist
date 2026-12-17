import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Material } from '@prisma/client';
import { z } from 'zod';
import type { SheetMaterial } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { notFound } from '../../lib/errors.js';
import { paiseToRupees, rupeesToPaise } from '../../lib/units.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';

const materialBody = z.object({
  code: z.string().trim().min(1).max(40).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, digits and dashes.'),
  name: z.string().trim().min(1).max(120),
  thicknessMm: z.number().positive().max(100),
  sheetLengthMm: z.number().positive().max(6000),
  sheetWidthMm: z.number().positive().max(3000),
  hasGrain: z.boolean(),
  pricePerSheet: z.number().min(0).max(1_000_000),
  supplier: z.string().trim().max(120).nullable().optional(),
});

/** Catalog row -> engine material. The engine id is the workspace-unique code. */
export function toSheetMaterial(m: Material): SheetMaterial & { dbId: string; supplier: string | null } {
  return {
    dbId: m.id,
    id: m.code,
    name: m.name,
    thicknessMm: Number(m.thicknessMm),
    sheetLengthMm: Number(m.sheetLengthMm),
    sheetWidthMm: Number(m.sheetWidthMm),
    hasGrain: m.hasGrain,
    pricePerSheet: paiseToRupees(m.pricePaise),
    supplier: m.supplier,
  };
}

export async function materialRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['catalog'];

  r.get('/materials', { schema: { tags, querystring: z.object({ includeArchived: z.stringbool().default(false) }) } }, async (req) => {
    const a = requireAuth(req);
    const rows = await withOrg(ctx.prisma, a.orgId, (tx) =>
      tx.material.findMany({ where: req.query.includeArchived ? {} : { archivedAt: null }, orderBy: [{ thicknessMm: 'desc' }, { name: 'asc' }] }),
    );
    return rows.map((m) => ({ ...toSheetMaterial(m), archived: Boolean(m.archivedAt) }));
  });

  r.post('/materials', { schema: { tags, body: materialBody } }, async (req, reply) => {
    const a = requireRole(req, ['owner', 'admin']);
    const { pricePerSheet, ...rest } = req.body;
    const m = await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const created = await tx.material.create({ data: { ...rest, orgId: a.orgId, pricePaise: rupeesToPaise(pricePerSheet), supplier: rest.supplier ?? null } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'material.created', entity: 'material', entityId: created.id });
      return created;
    });
    return reply.status(201).send(toSheetMaterial(m));
  });

  r.patch('/materials/:id', { schema: { tags, params: z.object({ id: z.uuid() }), body: materialBody.omit({ code: true }).partial() } }, async (req) => {
    const a = requireRole(req, ['owner', 'admin']);
    const { pricePerSheet, ...rest } = req.body;
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      if (!(await tx.material.findUnique({ where: { id: req.params.id } }))) throw notFound('Material');
      const m = await tx.material.update({
        where: { id: req.params.id },
        data: { ...rest, ...(pricePerSheet === undefined ? {} : { pricePaise: rupeesToPaise(pricePerSheet) }) },
      });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'material.updated', entity: 'material', entityId: m.id });
      return toSheetMaterial(m);
    });
  });

  // Archive rather than delete: saved projects and stock may still refer to it.
  r.delete('/materials/:id', { schema: { tags, params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const a = requireRole(req, ['owner', 'admin']);
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      if (!(await tx.material.findUnique({ where: { id: req.params.id } }))) throw notFound('Material');
      await tx.material.update({ where: { id: req.params.id }, data: { archivedAt: new Date() } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'material.archived', entity: 'material', entityId: req.params.id });
    });
    return reply.status(204).send();
  });
}
