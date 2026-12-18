import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { ExportFormat as DbFormat } from '@prisma/client';
import { z } from 'zod';
import { capNestLevel, exportCeiling, FAIR_USE, type Entitlements, type PlanInput } from '@panelura/contracts';
import type { AppContext } from '../../context.js';
import { withOrg, type Tx } from '../../db.js';
import { audit } from '../../lib/audit.js';
import * as engine from '../../lib/engine.js';
import { AppError, notFound, paymentRequired } from '../../lib/errors.js';
import { LABEL_FORMAT_IDS, labelsPdf } from '../../lib/labels.js';
import { manufacturingPdf } from '../../lib/pdf.js';
import { entitlementsOf, requireAuth, requireRole } from '../../plugins/auth.js';

const FORMATS = {
  'cutlist.csv': { db: 'cutlist_csv', mime: 'text/csv; charset=utf-8', ext: 'cutlist.csv', needs: 'csvExport' },
  'bom.csv': { db: 'bom_csv', mime: 'text/csv; charset=utf-8', ext: 'bom.csv', needs: 'csvExport' },
  pdf: { db: 'pdf', mime: 'application/pdf', ext: 'manufacturing.pdf', needs: 'pdfExport' },
  'layout.dxf': { db: 'layout_dxf', mime: 'application/dxf', ext: 'layout.dxf', needs: 'dxfExport' },
  'labels.pdf': { db: 'labels_pdf', mime: 'application/pdf', ext: 'labels.pdf', needs: 'pdfExport' },
} as const;

/** Server-side gate for one export format. The client hides what is not allowed; this decides. */
export function allowedFormat(ent: Entitlements, format: Format): string | null {
  const need = FORMATS[format].needs;
  if (need === 'dxfExport') return ent.dxfExport === 'none' ? 'DXF export is part of the Starter plan and above.' : null;
  if (!ent[need]) return `${need === 'pdfExport' ? 'PDF' : 'CSV'} export is part of the Basic plan and above.`;
  return null;
}
type Format = keyof typeof FORMATS;
const formatByDb = Object.fromEntries(Object.entries(FORMATS).map(([k, v]) => [v.db, k])) as Record<DbFormat, Format>;

const safeName = (s: string) => s.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'project';

export async function exportRoutes(app: FastifyInstance, ctx: AppContext) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ['exports'];

  /**
   * Build an export on the server from the saved revision. The server runs the
   * same Rust engine as the browser, so paid formats cannot be produced by a
   * modified client and every file is traceable to a revision + engine version.
   */
  r.post(
    '/projects/:id/exports',
    { schema: { tags, params: z.object({ id: z.uuid() }), body: z.object({
      format: z.enum(Object.keys(FORMATS) as [Format, ...Format[]]),
      revision: z.number().int().min(1).optional(),
      /** Label stock for labels.pdf. */
      labelFormat: z.enum(LABEL_FORMAT_IDS).default('a4-24'),
    }) } },
    async (req, reply) => {
      const a = requireRole(req, ['owner', 'admin', 'designer', 'workshop']);
      const spec = FORMATS[req.body.format];
      const ent = entitlementsOf(a);
      const denied = allowedFormat(ent, req.body.format);
      if (denied) throw paymentRequired(denied);

      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      /** Throws 402 when this export would go over the plan. Authoritative only under the lock below. */
      const checkLimits = async (tx: Tx) => {
        const used = await tx.export.count({ where: { createdAt: { gte: monthStart }, status: 'ready' } });
        if (used >= exportCeiling(ent)) {
          throw paymentRequired(ent.monthlyExports === null
            ? `Fair-use limit reached: ${FAIR_USE.monthlyExports} exports per workspace per month. Contact support if you need more.`
            : 'Your plan does not include exports.');
        }
        if (req.body.format === 'layout.dxf' && ent.dxfExport === 'limited' && ent.dxfMonthlyLimit !== null) {
          const dxf = await tx.export.count({ where: { createdAt: { gte: monthStart }, status: 'ready', format: 'layout_dxf' } });
          if (dxf >= ent.dxfMonthlyLimit) throw paymentRequired(`Your plan includes ${ent.dxfMonthlyLimit} DXF exports a month (used ${dxf}). Upgrade to Professional for unlimited DXF.`);
        }
      };

      const { project, rev } = await withOrg(ctx.prisma, a.orgId, async (tx) => {
        const project = await tx.project.findFirst({ where: { id: req.params.id, deletedAt: null } });
        if (!project) throw notFound('Project');
        // Cheap early refusal so over-limit workspaces do not build files; re-checked under the lock below.
        await checkLimits(tx);
        const number = req.body.revision ?? project.currentRevision;
        const rev = await tx.projectRevision.findUnique({ where: { projectId_number: { projectId: project.id, number } } });
        if (!rev) throw notFound('Revision');
        return { project, rev };
      });

      const saved = rev.inputs as unknown as PlanInput;
      // Nesting depth is a plan feature: cap whatever the saved design asks for.
      const level = capNestLevel(saved.nest.level, ent.nestingLevel);
      const inputs: PlanInput = { ...saved, nest: { ...saved.nest, level } };
      const planned = engine.plan(inputs);
      if (!planned.ok) {
        throw new AppError(422, 'invalid_design', 'This revision has design errors. Fix them before exporting.', planned.errors);
      }

      let body: Buffer;
      if (req.body.format === 'pdf') {
        body = await manufacturingPdf(inputs, planned.value, { projectName: project.name, revision: rev.number, inputHash: rev.inputHash });
      } else if (req.body.format === 'labels.pdf') {
        body = await labelsPdf(planned.value, req.body.labelFormat, {
          projectName: project.name,
          revision: rev.number,
          partUrl: (panelId) => `${ctx.env.APP_ORIGIN}/app/projects/${project.id}?part=${encodeURIComponent(panelId)}`,
        });
      } else {
        const file = engine.exportFile(inputs, req.body.format);
        if (!file.ok) throw new AppError(422, 'invalid_design', 'Export failed validation.', file.errors);
        body = Buffer.from(file.value, 'utf8');
      }

      const record = await withOrg(ctx.prisma, a.orgId, async (tx) => {
        // Serialise per workspace and count again in the same transaction that inserts the
        // export, so parallel requests cannot all take the last slot.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exports:${a.orgId}`}))`;
        await checkLimits(tx);
        const created = await tx.export.create({
          data: {
            orgId: a.orgId, projectId: project.id, revisionNumber: rev.number, format: spec.db, status: 'ready',
            engineVersion: planned.value.engineVersion, inputHash: rev.inputHash, byteSize: body.length, createdBy: a.userId,
          },
        });
        const key = `org/${a.orgId}/projects/${project.id}/exports/${created.id}.${spec.ext}`;
        await ctx.storage.put(key, body, spec.mime);
        await audit(tx, { orgId: a.orgId, actorId: a.userId, action: 'export.created', entity: 'export', entityId: created.id, detail: { format: req.body.format, revision: rev.number, nestingLevel: level, ...(req.body.format === 'labels.pdf' ? { labelFormat: req.body.labelFormat } : {}) } });
        return tx.export.update({ where: { id: created.id }, data: { storageKey: key } });
      });

      return reply.status(201).send({
        id: record.id,
        format: req.body.format,
        revision: rev.number,
        nestingLevel: level,
        engineVersion: record.engineVersion,
        byteSize: record.byteSize,
        downloadUrl: `/v1/exports/${record.id}/download`,
      });
    },
  );

  r.get('/projects/:id/exports', { schema: { tags, params: z.object({ id: z.uuid() }) } }, async (req) => {
    const a = requireAuth(req);
    const rows = await withOrg(ctx.prisma, a.orgId, async (tx) => {
      if (!(await tx.project.findFirst({ where: { id: req.params.id, deletedAt: null }, select: { id: true } }))) throw notFound('Project');
      return tx.export.findMany({ where: { projectId: req.params.id }, orderBy: { createdAt: 'desc' }, take: 50 });
    });
    return rows.map((e) => ({
      id: e.id, format: formatByDb[e.format], revision: e.revisionNumber, status: e.status, engineVersion: e.engineVersion,
      byteSize: e.byteSize, createdAt: e.createdAt.toISOString(), downloadUrl: `/v1/exports/${e.id}/download`,
    }));
  });

  // Permission is checked here on every download; storage URLs are never handed out directly.
  r.get('/exports/:id/download', { schema: { tags, params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    const a = requireAuth(req);
    const e = await withOrg(ctx.prisma, a.orgId, (tx) => tx.export.findUnique({ where: { id: req.params.id }, include: { project: true } }));
    if (!e || !e.storageKey) throw notFound('Export');
    const spec = FORMATS[formatByDb[e.format]];
    const filename = `${safeName(e.project.name)}-r${e.revisionNumber}-${spec.ext}`;
    const file = await ctx.storage.download(e.storageKey, filename);
    if (file.kind === 'redirect') return reply.redirect(file.url, 302);
    return reply
      .header('content-type', spec.mime)
      .header('content-disposition', `attachment; filename="${filename}"`)
      .header('cache-control', 'private, no-store')
      .send(file.body);
  });
}
