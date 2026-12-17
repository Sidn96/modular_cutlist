import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp, setPlan, type TestApp } from './helpers.js';

let t: TestApp;
let c: Client;
let orgId: string;
let plyId: string;
let p1: string;
let p2: string;

beforeAll(async () => {
  t = await makeApp();
  c = new Client(t);
  orgId = (await c.register()).me.org.id;
  await setPlan(t, orgId, 'professional');
  plyId = (await c.get('/v1/materials')).json().find((m: { id: string }) => m.id === 'ply-18').dbId;
  p1 = (await c.post('/v1/projects', { name: 'Kitchen A' })).json().id;
  p2 = (await c.post('/v1/projects', { name: 'Kitchen B' })).json().id;
});
afterAll(async () => t.close());

describe('inventory', () => {
  it('gates stock changes by plan on the server (reading stays allowed)', async () => {
    await setPlan(t, orgId, 'basic');
    expect((await c.get('/v1/stock')).statusCode).toBe(200);
    expect((await c.post(`/v1/stock/${plyId}/transactions`, { delta: 1, reason: 'receive' })).statusCode).toBe(402);
    await setPlan(t, orgId, 'starter');
    expect((await c.post('/v1/offcuts', { materialId: plyId, lengthMm: 500, widthMm: 300 })).statusCode).toBe(402);
    await setPlan(t, orgId, 'professional');
  });

  it('keeps a ledger and refuses to consume more than is in stock', async () => {
    expect((await c.post(`/v1/stock/${plyId}/transactions`, { delta: 10, reason: 'receive' })).json()).toEqual({ quantity: 10 });
    expect((await c.post(`/v1/stock/${plyId}/transactions`, { delta: -4, reason: 'consume', projectId: p1 })).json()).toEqual({ quantity: 6 });
    const tooMuch = await c.post(`/v1/stock/${plyId}/transactions`, { delta: -7, reason: 'consume' });
    expect(tooMuch.statusCode).toBe(409);
    expect(tooMuch.json().error.code).toBe('insufficient_stock');
    const ledger = (await c.get(`/v1/stock/${plyId}/transactions`)).json();
    expect(ledger.map((x: { delta: number }) => x.delta)).toEqual([-4, 10]);
  });

  it('applies concurrent consumption one at a time (never below zero)', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => c.post(`/v1/stock/${plyId}/transactions`, { delta: -1, reason: 'consume' })));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(6);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(2);
    const stock = (await c.get('/v1/stock')).json().find((s: { materialId: string }) => s.materialId === plyId);
    expect(stock.quantity).toBe(0);
  });

  it('lets an offcut be reserved by only one project', async () => {
    const o = (await c.post('/v1/offcuts', { materialId: plyId, lengthMm: 900, widthMm: 400 })).json();
    expect((await c.post(`/v1/offcuts/${o.id}/reserve`, { projectId: p1 })).statusCode).toBe(204);
    const second = await c.post(`/v1/offcuts/${o.id}/reserve`, { projectId: p2 });
    expect(second.statusCode).toBe(409);
    expect((await c.del(`/v1/offcuts/${o.id}/reserve`)).statusCode).toBe(204);
    expect((await c.post(`/v1/offcuts/${o.id}/reserve`, { projectId: p2 })).statusCode).toBe(204);
  });

  it('resolves simultaneous reservations of the same offcut to exactly one winner', async () => {
    const o = (await c.post('/v1/offcuts', { materialId: plyId, lengthMm: 700, widthMm: 300 })).json();
    const [a, b] = await Promise.all([
      c.post(`/v1/offcuts/${o.id}/reserve`, { projectId: p1 }),
      c.post(`/v1/offcuts/${o.id}/reserve`, { projectId: p2 }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([204, 409]);
  });

  it('does not consume an offcut twice', async () => {
    const o = (await c.post('/v1/offcuts', { materialId: plyId, lengthMm: 500, widthMm: 200 })).json();
    expect((await c.post(`/v1/offcuts/${o.id}/consume`)).statusCode).toBe(204);
    expect((await c.post(`/v1/offcuts/${o.id}/consume`)).statusCode).toBe(409);
  });
});
