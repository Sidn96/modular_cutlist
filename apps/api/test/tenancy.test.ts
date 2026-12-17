import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { withOrg } from '../src/db.js';
import { Client, makeApp, setPlan, type TestApp } from './helpers.js';

let t: TestApp;
let a: Client;
let b: Client;
let aOrg: string;
let aProject: string;

beforeAll(async () => {
  t = await makeApp();
  a = new Client(t);
  b = new Client(t);
  aOrg = (await a.register('Asha', 'Workshop A')).me.org.id;
  const bOrg = (await b.register('Bilal', 'Workshop B')).me.org.id;
  // Paid on both sides so plan gates do not mask the isolation checks.
  await setPlan(t, aOrg, 'professional');
  await setPlan(t, bOrg, 'professional');
  aProject = (await a.post('/v1/projects', { name: 'Secret kitchen' })).json().id;
});
afterAll(async () => t.close());

describe('tenant isolation (API)', () => {
  it('does not list another workspace’s projects', async () => {
    const items = (await b.get('/v1/projects')).json().items as { id: string }[];
    expect(items.find((p) => p.id === aProject)).toBeUndefined();
  });

  it.each([
    ['GET', () => `/v1/projects/${aProject}`],
    ['PATCH', () => `/v1/projects/${aProject}`],
    ['DELETE', () => `/v1/projects/${aProject}`],
    ['GET', () => `/v1/projects/${aProject}/revisions`],
    ['POST', () => `/v1/projects/${aProject}/duplicate`],
    ['POST', () => `/v1/projects/${aProject}/exports`],
    ['GET', () => `/v1/projects/${aProject}/exports`],
    ['GET', () => `/v1/projects/${aProject}/share-links`],
    ['POST', () => `/v1/projects/${aProject}/share-links`],
  ])('%s %s returns 404 for another workspace', async (method, url) => {
    const body = method === 'PATCH' ? { name: 'pwned' } : method === 'POST' && url().endsWith('exports') ? { format: 'cutlist.csv' } : method === 'POST' ? {} : undefined;
    const res = await b.req(method, url(), body);
    expect(res.statusCode).toBe(404);
  });

  it('does not let a draft save cross workspaces', async () => {
    const detail = (await a.get(`/v1/projects/${aProject}`)).json();
    const res = await b.put(`/v1/projects/${aProject}/draft`, { inputs: detail.inputs }, { 'if-match': '1' });
    expect(res.statusCode).toBe(404);
  });

  it('cannot download another workspace’s export', async () => {
    const e = (await a.post(`/v1/projects/${aProject}/exports`, { format: 'cutlist.csv' })).json();
    expect((await b.get(e.downloadUrl)).statusCode).toBe(404);
    expect((await a.get(e.downloadUrl)).statusCode).toBe(200);
  });

  it('cannot switch into a workspace it is not a member of', async () => {
    expect((await b.post('/v1/auth/switch-workspace', { orgId: aOrg })).statusCode).toBe(403);
  });
});

describe('tenant isolation (database row-level security)', () => {
  it('returns no rows without a tenant context, even with no WHERE clause', async () => {
    const rows = await t.ctx.prisma.$queryRaw<unknown[]>`SELECT id FROM projects`;
    expect(rows).toHaveLength(0);
  });

  it('only returns the current tenant’s rows inside withOrg', async () => {
    const bOrg = (await b.get('/v1/me')).json().org.id as string;
    const seen = await withOrg(t.ctx.prisma, bOrg, (tx) => tx.$queryRaw<{ org_id: string }[]>`SELECT org_id::text FROM projects`);
    expect(seen.every((r) => r.org_id === bOrg)).toBe(true);
    const total = await t.admin.project.count({ where: { orgId: aOrg } });
    expect(total).toBeGreaterThan(0);
  });

  it('refuses to insert a row for another tenant', async () => {
    const bOrg = (await b.get('/v1/me')).json().org.id as string;
    await expect(
      withOrg(t.ctx.prisma, bOrg, (tx) => tx.$executeRaw`INSERT INTO audit_logs (org_id, action, entity) VALUES (${aOrg}::uuid, 'x', 'y')`),
    ).rejects.toThrow(/row-level security/);
  });

  it('keeps the audit log append-only for the app role', async () => {
    await expect(
      withOrg(t.ctx.prisma, aOrg, (tx) => tx.$executeRaw`DELETE FROM audit_logs`),
    ).rejects.toThrow(/permission denied/);
  });

  it('the app role is not the table owner (so RLS cannot be skipped by ownership)', async () => {
    const app = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL ?? 'postgresql://panelura_app:panelura_app@localhost:5433/panelura_test' });
    const [row] = await app.$queryRaw<{ owner: boolean }[]>`SELECT tableowner = current_user AS owner FROM pg_tables WHERE tablename = 'projects'`;
    expect(row!.owner).toBe(false);
    await app.$disconnect();
  });
});
