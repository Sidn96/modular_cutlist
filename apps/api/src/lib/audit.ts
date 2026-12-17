import type { Prisma } from '@prisma/client';
import type { Tx } from '../db.js';

export function audit(
  tx: Tx,
  e: { orgId: string; actorId: string | null; action: string; entity: string; entityId?: string; detail?: Prisma.InputJsonValue },
) {
  return tx.auditLog.create({
    data: { orgId: e.orgId, actorId: e.actorId, action: e.action, entity: e.entity, entityId: e.entityId ?? null, detail: e.detail },
  });
}
