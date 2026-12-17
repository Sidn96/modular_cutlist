// Test-state arrangement for end-to-end tests ONLY: sets a workspace's plan directly, the way the
// API integration tests do. It is not a payment path and refuses to run outside development/test.
import { PrismaClient } from '@prisma/client';
import { PLAN_CODES, type PlanCode } from '@panelura/contracts';

if (process.env.NODE_ENV === 'production' || ['staging', 'production'].includes(process.env.APP_ENV ?? '')) {
  console.error('e2e-set-plan refuses to run in staging or production.');
  process.exit(1);
}
const [email, plan] = process.argv.slice(2);
if (!email || !PLAN_CODES.includes(plan as PlanCode)) {
  console.error(`Usage: e2e-set-plan <email> <${PLAN_CODES.join('|')}>`);
  process.exit(1);
}
const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_MIGRATE });
const m = await prisma.membership.findFirst({ where: { user: { email: email.toLowerCase() }, role: 'owner' } });
if (!m) { console.error('No owner workspace for that email.'); process.exit(1); }
await prisma.subscription.update({ where: { orgId: m.orgId }, data: { plan: plan as PlanCode, status: 'active' } });
await prisma.$disconnect();
console.log(`set ${email} -> ${plan}`);
