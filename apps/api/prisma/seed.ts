/**
 * Local development seed: one workspace on the Professional plan with a sample project.
 * Goes through the real API so every invariant (RLS, revisions, starter catalog) holds.
 * The password is generated per run and printed once; nothing is hard-coded.
 */
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createMailer } from '../src/lib/email.js';
import { createStorage } from '../src/lib/storage.js';
import { CSRF_HEADER } from '../src/app.js';

const env = loadEnv();
if (env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database.');

const email = process.env.SEED_EMAIL ?? 'demo@panelura.local';
const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString('base64url');
const prisma = new PrismaClient();
const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_MIGRATE });
const app = await buildApp({ env, prisma, storage: createStorage(env), mailer: createMailer(env, () => {}), payments: null });

const reg = await app.inject({
  method: 'POST', url: '/v1/auth/register', headers: { [CSRF_HEADER]: '1' },
  payload: { name: 'Demo Owner', email, password, workspaceName: 'Demo Workshop' },
});
if (reg.statusCode === 409) {
  console.log(`${email} already exists; nothing to do.`);
} else if (reg.statusCode !== 201 && reg.statusCode !== 200) {
  throw new Error(`Register failed: ${reg.statusCode} ${reg.body}`);
} else {
  const cookie = reg.headers['set-cookie']!.toString().split(';')[0]!;
  const me = (await app.inject({ url: '/v1/me', headers: { cookie } })).json() as { org: { id: string } };
  await owner.subscription.update({ where: { orgId: me.org.id }, data: { plan: 'professional', status: 'active' } });
  const p = await app.inject({ method: 'POST', url: '/v1/projects', headers: { cookie, [CSRF_HEADER]: '1' }, payload: { name: 'Sample — 600 mm base unit' } });
  if (p.statusCode >= 300) throw new Error(`Project create failed: ${p.body}`);
  console.log(`Seeded workspace "Demo Workshop" (Professional plan).\n  email:    ${email}\n  password: ${password}  (shown once)`);
}
await app.close();
await owner.$disconnect();
