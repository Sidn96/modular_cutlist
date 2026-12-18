import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import type { AppContext } from '../src/context.js';
import { createMailer } from '../src/lib/email.js';
import { createStorage } from '../src/lib/storage.js';
import type { PaymentProvider } from '../src/modules/billing/provider.js';

const APP_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://panelura_app:panelura_app@localhost:5433/panelura_test';
const OWNER_DB = process.env.TEST_DATABASE_URL_MIGRATE ?? 'postgresql://panelura:panelura@localhost:5433/panelura_test';

export interface TestApp {
  app: FastifyInstance;
  ctx: AppContext;
  /** Owner-role client that bypasses RLS: only for arranging test state. */
  admin: PrismaClient;
  close(): Promise<void>;
}

export async function makeApp(payments: PaymentProvider | null = null, envOverrides: Record<string, string> = {}): Promise<TestApp> {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: APP_DB,
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'panelura-test-')),
    EMAIL_DRIVER: 'memory',
    AUTH_RATE_LIMIT_PER_MIN: '10000',
    ...envOverrides,
  });
  const prisma = new PrismaClient({ datasourceUrl: APP_DB });
  const ctx: AppContext = { env, prisma, storage: createStorage(env), mailer: createMailer(env, () => {}), payments };
  const app = await buildApp(ctx);
  const admin = new PrismaClient({ datasourceUrl: OWNER_DB });
  return {
    app, ctx, admin,
    close: async () => {
      await app.close();
      await prisma.$disconnect();
      await admin.$disconnect();
    },
  };
}

let seq = 0;
export const uniqueEmail = (p = 'user') => `${p}-${Date.now()}-${seq++}@example.com`;

/** A browser-like client: keeps the session cookie and sends the CSRF header. */
export class Client {
  cookie = '';
  constructor(private readonly t: TestApp) {}

  async req(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<LightMyRequestResponse> {
    const res = await this.t.app.inject({
      method: method as 'GET',
      url,
      payload: body === undefined ? undefined : (body as object),
      headers: { 'x-panelura-csrf': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
    });
    const set = res.headers['set-cookie'];
    const sid = (Array.isArray(set) ? set : set ? [set] : []).find((c) => c.startsWith('sid='));
    if (sid) this.cookie = sid.split(';')[0]!;
    return res;
  }

  get = (url: string) => this.req('GET', url);
  post = (url: string, body?: unknown, headers?: Record<string, string>) => this.req('POST', url, body ?? {}, headers);
  put = (url: string, body: unknown, headers?: Record<string, string>) => this.req('PUT', url, body, headers);
  patch = (url: string, body: unknown) => this.req('PATCH', url, body);
  del = (url: string) => this.req('DELETE', url);

  async register(name = 'Asha', workspaceName = 'Asha Interiors') {
    const email = uniqueEmail(name.toLowerCase());
    const res = await this.post('/v1/auth/register', { name, email, password: 'correct horse battery', workspaceName });
    if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
    return { email, me: res.json() as { org: { id: string }; user: { id: string } } };
  }
}

export async function setPlan(t: TestApp, orgId: string, plan: 'free' | 'basic' | 'starter' | 'professional' | 'workshop', status = 'active') {
  await t.admin.subscription.update({ where: { orgId }, data: { plan, status: status as 'active' } });
}

export function tokenFrom(t: TestApp, to: string): string {
  const mail = [...(t.ctx.mailer.sent ?? [])].reverse().find((m) => m.to === to);
  const m = mail?.text.match(/token=([A-Za-z0-9_-]+)/);
  if (!m) throw new Error(`no token mailed to ${to}`);
  return m[1]!;
}
