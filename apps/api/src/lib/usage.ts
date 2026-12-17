import type { Tx } from '../db.js';

const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Current usage of the workspace bound to tx (RLS scoped). */
export async function usageOf(tx: Tx) {
  const since = monthStart();
  const [projects, members, exportsThisMonth, dxfThisMonth] = await Promise.all([
    tx.project.count({ where: { deletedAt: null } }),
    tx.membership.count(),
    tx.export.count({ where: { createdAt: { gte: since }, status: 'ready' } }),
    tx.export.count({ where: { createdAt: { gte: since }, status: 'ready', format: 'layout_dxf' } }),
  ]);
  return { projects, members, exportsThisMonth, dxfThisMonth, periodStart: since.toISOString() };
}
