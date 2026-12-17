import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp, setPlan, type TestApp } from './helpers.js';

let t: TestApp;
let c: Client;
beforeAll(async () => {
  t = await makeApp();
  c = new Client(t);
  const { me } = await c.register();
  await setPlan(t, me.org.id, 'professional'); // unlimited projects for these tests
});
afterAll(async () => t.close());

async function create(name = 'Kitchen') {
  const res = await c.post('/v1/projects', { name });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; currentRevision: number };
}

describe('projects', () => {
  it('creates a project with default inputs at revision 1 and reloads it unchanged', async () => {
    const p = await create();
    expect(p.currentRevision).toBe(1);
    const d = (await c.get(`/v1/projects/${p.id}`)).json();
    expect(d.inputs.cabinet.widthMm).toBe(600);
    expect(d.inputs.contractVersion).toBe(1);
  });

  it('saves drafts with If-Match and detects conflicting saves', async () => {
    const p = await create();
    const d = (await c.get(`/v1/projects/${p.id}`)).json();
    const inputs = { ...d.inputs, cabinet: { ...d.inputs.cabinet, widthMm: 650 } };
    expect((await c.put(`/v1/projects/${p.id}/draft`, { inputs })).statusCode).toBe(428);
    const ok = await c.put(`/v1/projects/${p.id}/draft`, { inputs }, { 'if-match': '"1"' });
    expect(ok.json()).toEqual({ currentRevision: 2 });
    // A second tab still thinks it is on revision 1.
    const stale = await c.put(`/v1/projects/${p.id}/draft`, { inputs }, { 'if-match': '1' });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.details).toEqual({ currentRevision: 2 });
    expect((await c.get(`/v1/projects/${p.id}`)).json().inputs.cabinet.widthMm).toBe(650);
  });

  it('allows saving an unfinished (invalid) design as a draft', async () => {
    const p = await create();
    const d = (await c.get(`/v1/projects/${p.id}`)).json();
    const inputs = { ...d.inputs, cabinet: { ...d.inputs.cabinet, widthMm: 5 } };
    expect((await c.put(`/v1/projects/${p.id}/draft`, { inputs }, { 'if-match': '1' })).statusCode).toBe(200);
  });

  it('rejects inputs with the wrong shape', async () => {
    const p = await create();
    const res = await c.put(`/v1/projects/${p.id}/draft`, { inputs: { contractVersion: 1, cabinet: { widthMm: 'wide' } } }, { 'if-match': '1' });
    expect(res.statusCode).toBe(400);
  });

  it('keeps only the newest autosave after the last named revision, then restores', async () => {
    const p = await create();
    const base = (await c.get(`/v1/projects/${p.id}`)).json().inputs;
    let rev = 1;
    for (const w of [610, 620, 630]) {
      rev = (await c.put(`/v1/projects/${p.id}/draft`, { inputs: { ...base, cabinet: { ...base.cabinet, widthMm: w } } }, { 'if-match': String(rev) })).json().currentRevision;
    }
    rev = (await c.put(`/v1/projects/${p.id}/draft`, { inputs: { ...base, cabinet: { ...base.cabinet, widthMm: 640 } }, label: 'Client approved' }, { 'if-match': String(rev) })).json().currentRevision;
    const revs = (await c.get(`/v1/projects/${p.id}/revisions`)).json() as { number: number; kind: string; label: string | null }[];
    expect(revs.map((r) => [r.number, r.kind])).toEqual([[5, 'named'], [1, 'named']]);

    const restored = await c.post(`/v1/projects/${p.id}/revisions/1/restore`, {}, { 'if-match': String(rev) });
    expect(restored.json().currentRevision).toBe(6);
    expect((await c.get(`/v1/projects/${p.id}`)).json().inputs.cabinet.widthMm).toBe(600);
  });

  it('duplicates, archives and soft-deletes', async () => {
    const p = await create('Wardrobe');
    const copy = (await c.post(`/v1/projects/${p.id}/duplicate`)).json();
    expect(copy.name).toBe('Wardrobe (copy)');
    await c.patch(`/v1/projects/${copy.id}`, { archived: true });
    const active = (await c.get('/v1/projects')).json().items.map((x: { id: string }) => x.id);
    const archived = (await c.get('/v1/projects?archived=true')).json().items.map((x: { id: string }) => x.id);
    expect(active).not.toContain(copy.id);
    expect(archived).toContain(copy.id);
    expect((await c.del(`/v1/projects/${copy.id}`)).statusCode).toBe(204);
    expect((await c.get(`/v1/projects/${copy.id}`)).statusCode).toBe(404);
  });

  it('shares a read-only link that can be revoked', async () => {
    const p = await create('Shared');
    const link = (await c.post(`/v1/projects/${p.id}/share-links`, { expiresInDays: 7 })).json();
    const token = link.url.split('/shared/')[1];
    const anon = new Client(t);
    const shared = await anon.get(`/v1/shared/${token}`);
    expect(shared.statusCode).toBe(200);
    expect(shared.json().name).toBe('Shared');
    expect((await anon.put(`/v1/projects/${p.id}/draft`, { inputs: shared.json().inputs }, { 'if-match': '1' })).statusCode).toBe(401);
    expect((await c.del(`/v1/share-links/${link.id}`)).statusCode).toBe(204);
    expect((await anon.get(`/v1/shared/${token}`)).statusCode).toBe(404);
  });

  it('enforces the free plan project limit on the server', async () => {
    const fresh = new Client(t);
    await fresh.register('Free', 'Free shop');
    for (let i = 0; i < 3; i++) expect((await fresh.post('/v1/projects', { name: `P${i}` })).statusCode).toBe(201);
    const res = await fresh.post('/v1/projects', { name: 'one too many' });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.code).toBe('plan_limit');
  });

  it('pages through projects', async () => {
    const p1 = (await c.get('/v1/projects?limit=2')).json();
    expect(p1.items).toHaveLength(2);
    const p2 = (await c.get(`/v1/projects?limit=2&cursor=${p1.nextCursor}`)).json();
    expect(p2.items[0].id).not.toBe(p1.items[0].id);
  });
});
