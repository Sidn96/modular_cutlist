import { PrismaClient, type Prisma } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

export function createPrisma(url?: string): PrismaClient {
  return new PrismaClient(url ? { datasourceUrl: url } : undefined);
}

/**
 * Run `fn` in a transaction scoped to one tenant. Row-level security in
 * PostgreSQL limits every query to rows of this organisation.
 */
export function withOrg<T>(prisma: PrismaClient, orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.org_id', ${orgId}, true)`;
    return fn(tx);
  });
}

/**
 * Run `fn` with row-level security bypassed. Only for code paths that must
 * cross tenants: registration, login org lookup, invite acceptance, share
 * links and payment webhooks. Keep every use small and reviewed.
 */
export function withSystem<T>(prisma: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return fn(tx);
  });
}
