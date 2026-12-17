import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { withOrg } from '../../db.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, paymentRequired } from '../../lib/errors.js';
import { entitlementsOf, requireRole } from '../../plugins/auth.js';

const STAFF = ['owner', 'admin', 'designer', 'workshop'] as const;

/** Reading is always allowed (it is the workspace's own data, e.g. after a downgrade); changes need the plan. */
function requireInventory(req: FastifyRequest, need: 'read' | 'basic' | 'full' = 'read') {
  const a = requireRole(req, [...STAFF]);
  const level = entitlementsOf(a).inventory;
  if (need === 'basic' && level === 'none') throw paymentRequired('Stock tracking is part of the Starter plan and above.');
  if (need === 'full' && level !== 'full') throw paymentRequired('Offcut tracking and reservations are part of the Professional plan and above.');
  return a;
}

export async function inventoryRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['inventory'];

  r.get('/stock', { schema: { tags } }, async (req) => {
    const a = requireInventory(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const materials = await tx.material.findMany({ where: { archivedAt: null }, include: { stock: true }, orderBy: { name: 'asc' } });
      return materials.map((m) => ({ materialId: m.id, code: m.code, name: m.name, quantity: m.stock[0]?.quantity ?? 0 }));
    });
  });

  r.get('/stock/:materialId/transactions', { schema: { tags, params: z.object({ materialId: z.uuid() }) } }, async (req) => {
    const a = requireInventory(req);
    return withOrg(ctx.prisma, a.orgId, async (tx) => {
      const item = await tx.stockItem.findUnique({ where: { orgId_materialId: { orgId: a.orgId, materialId: req.params.materialId } } });
      if (!item) return [];
      return tx.inventoryTxn.findMany({ where: { stockItemId: item.id }, orderBy: { createdAt: 'desc' }, take: 200 });
    });
  });

  /** Ledger entry. Stock can never go below zero: consumption beyond stock is refused. */
  r.post(
    '/stock/:materialId/transactions',
    {
      schema: {
        tags,
        params: z.object({ materialId: z.uuid() }),
        body: z.object({
          delta: z.number().int().refine((v) => v !== 0, 'Quantity cannot be zero.'),
          reason: z.enum(['receive', 'consume', 'adjust']),
          note: z.string().trim().max(300).optional(),
          projectId: z.uuid().optional(),
        }),
      },
    },
    async (req, reply) => {
      const a = requireInventory(req, 'basic');
      const { delta, reason, note, projectId } = req.body;
      if (reason === 'receive' && delta < 0) throw conflict('bad_delta', 'Received quantity must be positive.');
      if (reason === 'consume' && delta > 0) throw conflict('bad_delta', 'Consumed quantity must be negative.');
      const result = await withOrg(ctx.prisma, a.orgId, async (tx) => {
        const material = await tx.material.findUnique({ where: { id: req.params.materialId } });
        if (!material) throw notFound('Material');
        const item = await tx.stockItem.upsert({
          where: { orgId_materialId: { orgId: a.orgId, materialId: material.id } },
          create: { orgId: a.orgId, materialId: material.id },
          update: {},
        });
        // Row lock: concurrent consumptions are applied one after another.
        await tx.$queryRaw`SELECT id FROM stock_items WHERE id = ${item.id}::uuid FOR UPDATE`;
        const locked = await tx.stockItem.findUniqueOrThrow({ where: { id: item.id } });
        if (locked.quantity + delta < 0) {
          throw conflict('insufficient_stock', `Only ${locked.quantity} sheet(s) of ${material.name} in stock.`, { available: locked.quantity });
        }
        await tx.inventoryTxn.create({ data: { orgId: a.orgId, stockItemId: item.id, delta, reason, note: note ?? null, projectId: projectId ?? null, createdBy: a.userId } });
        const updated = await tx.stockItem.update({ where: { id: item.id }, data: { quantity: { increment: delta } } });
        await audit(tx, { orgId: a.orgId, actorId: a.userId, action: `inventory.${reason}`, entity: 'stock_item', entityId: item.id, detail: { delta } });
        return { quantity: updated.quantity };
      });
      return reply.status(201).send(result);
    },
  );

  r.get('/offcuts', { schema: { tags, querystring: z.object({ materialId: z.uuid().optional(), status: z.enum(['available', 'reserved', 'consumed', 'scrapped']).optional() }) } }, async (req) => {
    const a = requireInventory(req);
    return withOrg(ctx.prisma, a.orgId, (tx) =>
      tx.offcut.findMany({
        where: { ...(req.query.materialId ? { materialId: req.query.materialId } : {}), ...(req.query.status ? { status: req.query.status } : {}) },
        include: { reservation: true, material: { select: { name: true, code: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    );
  });

  r.post(
    '/offcuts',
    { schema: { tags, body: z.object({ materialId: z.uuid(), lengthMm: z.number().positive().max(6000), widthMm: z.number().positive().max(3000), note: z.string().trim().max(300).optional() }) } },
    async (req, reply) => {
      const a = requireInventory(req, 'full');
      const offcut = await withOrg(ctx.prisma, a.orgId, async (tx) => {
        if (!(await tx.material.findUnique({ where: { id: req.body.materialId } }))) throw notFound('Material');
        const o = await tx.offcut.create({ data: { orgId: a.orgId, ...req.body, note: req.body.note ?? null } });
        await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'offcut.added', entity: 'offcut', entityId: o.id });
        return o;
      });
      return reply.status(201).send(offcut);
    },
  );

  /** One offcut, one project: the reservation's primary key is the offcut id. */
  r.post('/offcuts/:id/reserve', { schema: { tags, params: z.object({ id: z.uuid() }), body: z.object({ projectId: z.uuid() }) } }, async (req, reply) => {
    const a = requireInventory(req, 'full');
    try {
      await withOrg(ctx.prisma, a.orgId, async (tx) => {
        const o = await tx.offcut.findUnique({ where: { id: req.params.id } });
        if (!o) throw notFound('Offcut');
        if (o.status !== 'available') throw conflict('offcut_unavailable', `This offcut is ${o.status}.`);
        if (!(await tx.project.findFirst({ where: { id: req.body.projectId, deletedAt: null } }))) throw notFound('Project');
        await tx.offcutReservation.create({ data: { offcutId: o.id, orgId: a.orgId, projectId: req.body.projectId, reservedBy: a.userId } });
        // Conditional update guards against a concurrent reservation that passed the check above.
        const moved = await tx.offcut.updateMany({ where: { id: o.id, status: 'available' }, data: { status: 'reserved' } });
        if (moved.count === 0) throw conflict('offcut_unavailable', 'This offcut was just reserved by another project.');
        await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'offcut.reserved', entity: 'offcut', entityId: o.id, detail: { projectId: req.body.projectId } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw conflict('offcut_unavailable', 'This offcut is already reserved by another project.');
      }
      throw e;
    }
    return reply.status(204).send();
  });

  r.delete('/offcuts/:id/reserve', { schema: { tags, params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const a = requireInventory(req, 'full');
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const res = await tx.offcutReservation.findUnique({ where: { offcutId: req.params.id } });
      if (!res) throw notFound('Reservation');
      await tx.offcutReservation.delete({ where: { offcutId: req.params.id } });
      await tx.offcut.update({ where: { id: req.params.id }, data: { status: 'available' } });
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'offcut.released', entity: 'offcut', entityId: req.params.id });
    });
    return reply.status(204).send();
  });

  r.post('/offcuts/:id/consume', { schema: { tags, params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const a = requireInventory(req, 'full');
    await withOrg(ctx.prisma, a.orgId, async (tx) => {
      const moved = await tx.offcut.updateMany({ where: { id: req.params.id, status: { in: ['available', 'reserved'] } }, data: { status: 'consumed' } });
      if (moved.count === 0) throw conflict('offcut_unavailable', 'This offcut is already used or scrapped.');
      await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'offcut.consumed', entity: 'offcut', entityId: req.params.id });
    });
    return reply.status(204).send();
  });
}
