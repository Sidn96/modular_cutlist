import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp, setPlan, tokenFrom, uniqueEmail, type TestApp } from './helpers.js';

let t: TestApp;
let owner: Client;
let orgId: string;

beforeAll(async () => {
  t = await makeApp();
  owner = new Client(t);
  orgId = (await owner.register('Owner', 'Team shop')).me.org.id;
});
afterAll(async () => t.close());

describe('workspace members', () => {
  it('free plan is single-user', async () => {
    const res = await owner.post('/v1/org/invites', { email: uniqueEmail('x'), role: 'designer' });
    expect(res.statusCode).toBe(402);
  });

  it('invites a new person who joins with their own account', async () => {
    await setPlan(t, orgId, 'workshop');
    const email = uniqueEmail('designer');
    expect((await owner.post('/v1/org/invites', { email, role: 'designer' })).statusCode).toBe(201);
    const invited = new Client(t);
    expect((await invited.post('/v1/invites/accept', { token: tokenFrom(t, email), name: 'Dev', password: 'designer password 1' })).statusCode).toBe(204);
    const me = (await invited.get('/v1/me')).json();
    expect(me.org.id).toBe(orgId);
    expect(me.role).toBe('designer');
    expect(me.user.emailVerified).toBe(true);
    // Shares the workspace's projects.
    const pid = (await owner.post('/v1/projects', { name: 'Team project' })).json().id;
    expect((await invited.get(`/v1/projects/${pid}`)).statusCode).toBe(200);
  });

  it('an invite token works once', async () => {
    const email = uniqueEmail('once');
    await owner.post('/v1/org/invites', { email, role: 'workshop' });
    const token = tokenFrom(t, email);
    expect((await new Client(t).post('/v1/invites/accept', { token, name: 'A', password: 'long enough pw' })).statusCode).toBe(204);
    expect((await new Client(t).post('/v1/invites/accept', { token, name: 'B', password: 'long enough pw' })).statusCode).toBe(400);
  });

  it('roles limit what members can do', async () => {
    const email = uniqueEmail('ws');
    await owner.post('/v1/org/invites', { email, role: 'workshop' });
    const ws = new Client(t);
    await ws.post('/v1/invites/accept', { token: tokenFrom(t, email), name: 'Shop floor', password: 'shop floor pass' });
    expect((await ws.post('/v1/projects', { name: 'nope' })).statusCode).toBe(403);
    expect((await ws.post('/v1/org/invites', { email: uniqueEmail('y'), role: 'designer' })).statusCode).toBe(403);
    expect((await ws.post('/v1/materials', { code: 'x', name: 'x', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 1 })).statusCode).toBe(403);
  });

  it('protects the last owner', async () => {
    const ownerId = (await owner.get('/v1/me')).json().user.id;
    const res = await owner.patch(`/v1/org/members/${ownerId}`, { role: 'admin' });
    expect(res.statusCode).toBe(409);
    expect((await owner.del(`/v1/org/members/${ownerId}`)).statusCode).toBe(409);
  });

  it('removing a member ends their sessions in that workspace', async () => {
    const email = uniqueEmail('leaver');
    await owner.post('/v1/org/invites', { email, role: 'designer' });
    const leaver = new Client(t);
    await leaver.post('/v1/invites/accept', { token: tokenFrom(t, email), name: 'Leaver', password: 'leaver password' });
    const id = (await leaver.get('/v1/me')).json().user.id;
    expect((await owner.del(`/v1/org/members/${id}`)).statusCode).toBe(204);
    expect((await leaver.get('/v1/me')).statusCode).toBe(401);
  });

  it('lists members and records an audit trail', async () => {
    const list = (await owner.get('/v1/org/members')).json();
    expect(list.members.length).toBeGreaterThanOrEqual(3);
    const actions = (await t.admin.auditLog.findMany({ where: { orgId } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['workspace.created', 'member.invited', 'member.joined', 'member.removed', 'project.created']));
  });
});

describe('materials', () => {
  it('creates, edits and archives a custom material', async () => {
    const m = await owner.post('/v1/materials', { code: 'hdhmr-18', name: '18 mm HDHMR', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 2899.5, supplier: 'Local depot' });
    expect(m.statusCode).toBe(201);
    const id = m.json().dbId;
    expect((await owner.patch(`/v1/materials/${id}`, { pricePerSheet: 3000 })).json().pricePerSheet).toBe(3000);
    expect((await owner.post('/v1/materials', { code: 'hdhmr-18', name: 'dup', thicknessMm: 18, sheetLengthMm: 2440, sheetWidthMm: 1220, hasGrain: false, pricePerSheet: 1 })).statusCode).toBe(409);
    expect((await owner.del(`/v1/materials/${id}`)).statusCode).toBe(204);
    expect((await owner.get('/v1/materials')).json().find((x: { dbId: string }) => x.dbId === id)).toBeUndefined();
  });
});
