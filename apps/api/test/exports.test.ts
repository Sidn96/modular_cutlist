import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FAIR_USE } from '@panelura/contracts';
import { Client, makeApp, setPlan, type TestApp } from './helpers.js';

let t: TestApp;
let c: Client;
let orgId: string;
let projectId: string;

beforeAll(async () => {
  t = await makeApp();
  c = new Client(t);
  orgId = (await c.register()).me.org.id;
  await setPlan(t, orgId, 'basic');
  projectId = (await c.post('/v1/projects', { name: 'Base 600' })).json().id;
});
afterAll(async () => t.close());

describe('exports', () => {
  it('builds the cut list CSV on the server from the saved revision', async () => {
    const res = await c.post(`/v1/projects/${projectId}/exports`, { format: 'cutlist.csv' });
    expect(res.statusCode).toBe(201);
    const e = res.json();
    expect(e.revision).toBe(1);
    expect(e.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    const file = await c.get(e.downloadUrl);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.headers['content-disposition']).toContain('Base-600-r1-cutlist.csv');
    const lines = file.body.trim().split('\n');
    expect(lines[1]).toBe('P01,Side,2,18 mm BWP plywood,18,720,560,720,559,Along length,L1,"Groove 8.5 wide x 8 deep, 12 from rear edge"');
    expect(lines).toHaveLength(8);
  });

  it('gives byte-identical files for the same revision', async () => {
    const a = await c.get((await c.post(`/v1/projects/${projectId}/exports`, { format: 'bom.csv' })).json().downloadUrl);
    const b = await c.get((await c.post(`/v1/projects/${projectId}/exports`, { format: 'bom.csv' })).json().downloadUrl);
    expect(a.body).toBe(b.body);
    expect(a.body).toContain('Sheet goods and banding,,,7594.03');
    expect(a.body).toContain('Grand total,,,8042.03');
  });

  // Regression: user-typed names went into CSV cells unescaped, so a material named
  // "=HYPERLINK(...)" became a live formula when the shop opened the file in Excel.
  it('neutralises spreadsheet formulas in user-typed names', async () => {
    const c = new Client(t);
    await setPlan(t, (await c.register('Inj', 'Inject shop')).me.org.id, 'basic');
    const pid = (await c.post('/v1/projects', { name: 'Inject' })).json().id;
    const d = (await c.get(`/v1/projects/${pid}`)).json();
    const evil = '=HYPERLINK("http://evil.example","open")';
    const inputs = { ...d.inputs, cabinet: { ...d.inputs.cabinet, carcassMaterial: { ...d.inputs.cabinet.carcassMaterial, name: evil } } };
    expect((await c.put(`/v1/projects/${pid}/draft`, { inputs }, { 'if-match': String(d.currentRevision) })).statusCode).toBeLessThan(300);
    for (const format of ['cutlist.csv', 'bom.csv'] as const) {
      const body = (await c.get((await c.post(`/v1/projects/${pid}/exports`, { format })).json().downloadUrl)).body as string;
      expect(body, format).toContain(`"'=HYPERLINK(`);
      // No cell may start with a formula trigger once CSV quoting is removed.
      for (const line of body.trim().split('\n')) {
        for (const cell of line.match(/("([^"]|"")*"|[^,]*)/g)!.filter(Boolean)) {
          expect(cell.replace(/^"|"$/g, ''), `${format}: ${line}`).not.toMatch(/^[=+@\t\r]|^-(?!\d)/);
        }
      }
    }
  });

  it('does not allow any export on the free plan, even if the client asks', async () => {
    const f = new Client(t);
    await f.register('Free', 'Free shop');
    const pid = (await f.post('/v1/projects', { name: 'F' })).json().id;
    for (const format of ['pdf', 'cutlist.csv', 'bom.csv', 'layout.dxf']) {
      const res = await f.post(`/v1/projects/${pid}/exports`, { format });
      expect(res.statusCode, format).toBe(402);
      expect(res.json().error.code).toBe('plan_limit');
    }
  });

  it('produces a deterministic multi-page PDF on Basic', async () => {
    const first = await c.get((await c.post(`/v1/projects/${projectId}/exports`, { format: 'pdf' })).json().downloadUrl);
    const second = await c.get((await c.post(`/v1/projects/${projectId}/exports`, { format: 'pdf' })).json().downloadUrl);
    expect(first.headers['content-type']).toBe('application/pdf');
    expect(first.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(first.rawPayload.equals(second.rawPayload)).toBe(true);
    const pages = (first.rawPayload.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(6); // summary, cut list, 3 sheets, labels, assembly
  });

  it('refuses to export a design with errors and says why', async () => {
    const d = (await c.get(`/v1/projects/${projectId}`)).json();
    await c.put(`/v1/projects/${projectId}/draft`, { inputs: { ...d.inputs, cabinet: { ...d.inputs.cabinet, shelfCount: 9 } } }, { 'if-match': String(d.currentRevision) });
    const res = await c.post(`/v1/projects/${projectId}/exports`, { format: 'cutlist.csv' });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details[0].field).toBe('shelfCount');
  });

  it('can still export an earlier valid revision', async () => {
    expect((await c.post(`/v1/projects/${projectId}/exports`, { format: 'cutlist.csv', revision: 1 })).statusCode).toBe(201);
  });

  it('lists exports for the project', async () => {
    const list = (await c.get(`/v1/projects/${projectId}/exports`)).json();
    expect(list.length).toBeGreaterThanOrEqual(5);
    expect(list[0].downloadUrl).toMatch(/^\/v1\/exports\/.+\/download$/);
  });

  it('enforces the fair-use monthly export ceiling on paid plans', async () => {
    const f = new Client(t);
    const { me } = await f.register('Quota', 'Quota shop');
    await setPlan(t, me.org.id, 'workshop');
    const pid = (await f.post('/v1/projects', { name: 'Q' })).json().id;
    const userId = me.user.id;
    await t.admin.export.createMany({
      data: Array.from({ length: FAIR_USE.monthlyExports }, () => ({ orgId: me.org.id, projectId: pid, revisionNumber: 1, format: 'cutlist_csv' as const, status: 'ready' as const, engineVersion: 'x', inputHash: 'x', createdBy: userId })),
    });
    const res = await f.post(`/v1/projects/${pid}/exports`, { format: 'cutlist.csv' });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.message).toContain('Fair-use');
  });
});
