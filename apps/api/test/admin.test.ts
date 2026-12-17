import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp, type TestApp } from './helpers.js';

let t: TestApp;
let op: Client;
let user: Client;
let userEmail: string;
let userId: string;
let userOrg: string;

beforeAll(async () => {
  t = await makeApp();
  op = new Client(t);
  const o = await op.register('Operator', 'Panelura Ops');
  await t.admin.user.update({ where: { id: o.me.user.id }, data: { platformAdmin: true } });
  user = new Client(t);
  const u = await user.register('Customer', 'Customer shop');
  userEmail = u.email;
  userId = u.me.user.id;
  userOrg = u.me.org.id;
});
afterAll(async () => t.close());

describe('admin', () => {
  it('is invisible to ordinary users', async () => {
    for (const url of ['/v1/admin/overview', '/v1/admin/users', '/v1/admin/webhooks', '/v1/admin/emails', '/v1/admin/health']) {
      expect((await user.get(url)).statusCode, url).toBe(404);
    }
    expect((await user.post(`/v1/admin/users/${userId}/suspend`, { reason: 'test' })).statusCode).toBe(404);
  });

  it('shows the overview, health, users and workspaces', async () => {
    const o = (await op.get('/v1/admin/overview')).json();
    expect(o.users).toBeGreaterThanOrEqual(2);
    expect(o.subscriptionsByPlan.free).toBeGreaterThanOrEqual(2);
    expect((await op.get('/v1/admin/health')).json()).toMatchObject({ database: { ok: true }, email: { provider: 'memory', delivers: false }, payments: null });
    const users = (await op.get(`/v1/admin/users?q=${encodeURIComponent(userEmail)}`)).json();
    expect(users).toHaveLength(1);
    const ws = (await op.get('/v1/admin/workspaces?q=Customer')).json();
    expect(ws[0]).toMatchObject({ id: userOrg, effectivePlan: 'free', members: 1 });
    expect((await op.get('/v1/admin/emails')).json().length).toBeGreaterThan(0);
  });

  it('suspends a user: sessions end, sign-in is refused, and the action is logged', async () => {
    expect((await op.post(`/v1/admin/users/${userId}/suspend`, { reason: 'Chargeback investigation' })).statusCode).toBe(204);
    expect((await user.get('/v1/me')).statusCode).toBe(401);
    const login = await new Client(t).post('/v1/auth/login', { email: userEmail, password: 'correct horse battery' });
    expect(login.json().error.code).toBe('account_suspended');
    const audit = (await op.get('/v1/admin/audit')).json();
    expect(audit.adminActions[0]).toMatchObject({ action: 'user.suspend', targetId: userId, reason: 'Chargeback investigation' });
    await op.post(`/v1/admin/users/${userId}/unsuspend`, { reason: 'Resolved' });
    expect((await user.post('/v1/auth/login', { email: userEmail, password: 'correct horse battery' })).statusCode).toBe(204);
  });

  it('makes a suspended workspace read-only', async () => {
    await op.post(`/v1/admin/workspaces/${userOrg}/suspend`, { reason: 'Abuse report' });
    expect((await user.get('/v1/projects')).statusCode).toBe(200);
    expect((await user.post('/v1/projects', { name: 'Blocked' })).statusCode).toBe(423);
    await op.post(`/v1/admin/workspaces/${userOrg}/unsuspend`, { reason: 'Cleared' });
    expect((await user.post('/v1/projects', { name: 'Allowed' })).statusCode).toBe(201);
  });

  it('cannot suspend itself', async () => {
    const me = (await op.get('/v1/me')).json();
    expect((await op.post(`/v1/admin/users/${me.user.id}/suspend`, { reason: 'oops' })).statusCode).toBe(400);
  });

  it('reprocesses a webhook event that was stored but never processed', async () => {
    await t.admin.webhookEvent.create({ data: { id: 'evt_stuck', provider: 'razorpay', type: 'subscription.charged', status: 'received', payload: { name: 'subscription.charged', createdAt: new Date().toISOString(), subscription: null, payment: null } } });
    const res = await op.post('/v1/admin/webhooks/evt_stuck/reprocess');
    expect(res.json()).toEqual({ outcome: 'ignored' });
    expect((await op.post('/v1/admin/webhooks/evt_stuck/reprocess')).statusCode).toBe(409);
  });
});
