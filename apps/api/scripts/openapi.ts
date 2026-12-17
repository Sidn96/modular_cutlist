/** Writes docs/api/openapi.json from the live route schemas (no database connection needed). */
import { writeFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createMailer } from '../src/lib/email.js';
import { createStorage } from '../src/lib/storage.js';

const env = loadEnv({
  NODE_ENV: 'development',
  APP_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://unused@localhost:1/unused',
  SESSION_SECRET: 'openapi-generation-only-not-a-secret-000',
  STORAGE_DRIVER: 'local',
  EMAIL_DRIVER: 'memory',
});
const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
const app = await buildApp({ env, prisma, storage: createStorage(env), mailer: createMailer(env, () => {}), payments: null });
await app.ready();
const out = new URL('../../../docs/api/openapi.json', import.meta.url);
writeFileSync(out, JSON.stringify(app.swagger(), null, 2) + '\n');
console.log(`Wrote ${out.pathname}`);
await app.close();
