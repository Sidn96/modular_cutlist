// Grant or revoke Panelura operator (/admin) access. Command line only, with the owner database role:
//   pnpm --filter @panelura/api admin:grant someone@example.com
//   pnpm --filter @panelura/api admin:grant someone@example.com --revoke
import { PrismaClient } from '@prisma/client';

const [email, flag] = process.argv.slice(2);
if (!email) {
  console.error('Usage: admin:grant <email> [--revoke]');
  process.exit(1);
}
const url = process.env.DATABASE_URL_MIGRATE;
if (!url) {
  console.error('DATABASE_URL_MIGRATE (owner role) is required.');
  process.exit(1);
}
const prisma = new PrismaClient({ datasourceUrl: url });
const revoke = flag === '--revoke';
const res = await prisma.user.updateMany({ where: { email: email.toLowerCase() }, data: { platformAdmin: !revoke } });
console.log(res.count === 1 ? `${revoke ? 'Revoked' : 'Granted'} operator access for ${email}.` : `No user with email ${email}.`);
await prisma.$disconnect();
process.exit(res.count === 1 ? 0 : 1);
