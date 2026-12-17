import { loadEnv } from './config/env.js';
import { createPrisma } from './db.js';
import { createMailer } from './lib/email.js';
import { createStorage } from './lib/storage.js';
import { createPaymentProvider } from './modules/billing/provider.js';
import { buildApp } from './app.js';

const env = loadEnv();
const prisma = createPrisma();
const app = await buildApp({
  env,
  prisma,
  storage: createStorage(env),
  mailer: createMailer(env, (m) => console.log(m)),
  payments: createPaymentProvider(env),
});

const shutdown = async () => {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: env.PORT, host: '0.0.0.0' });
