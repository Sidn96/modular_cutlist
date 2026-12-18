// Every plan's limits, checked through the API (the authority), not the UI.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import DxfParserDefault, { type IDxf } from 'dxf-parser';
// The CommonJS build exposes the class as the default export.
const DxfParser = DxfParserDefault as unknown as new () => { parseSync(text: string): IDxf | null };
import { PLAN_CODES, PLANS, FAIR_USE, type PlanCode } from '@panelura/contracts';
import { Client, makeApp, setPlan, uniqueEmail, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => t.close());

async function workspace(plan: PlanCode) {
  const c = new Client(t);
  const { me } = await c.register('Plan', `${plan} shop`);
  await setPlan(t, me.org.id, plan);
  return { c, orgId: me.org.id, userId: me.user.id };
}

const EXPECT = {
  //            projects  csv    pdf    dxf     stock  offcuts members level
  free:         [1,       false, false, false,  false, false,  1,      'basic'],
  basic:        [3,       true,  true,  false,  false, false,  1,      'basic'],
  starter:      [10,      true,  true,  true,   true,  false,  1,      'standard'],
  professional: [null,    true,  true,  true,   true,  true,   3,      'advanced'],
  workshop:     [null,    true,  true,  true,   true,  true,   10,     'advanced'],
} as const;

describe.each(PLAN_CODES)('%s plan', (plan) => {
  const [maxProjects, csv, pdf, dxf, stock, offcuts, members, level] = EXPECT[plan];
  let w: Awaited<ReturnType<typeof workspace>>;
  let pid: string;
  beforeAll(async () => {
    w = await workspace(plan);
    pid = (await w.c.post('/v1/projects', { name: 'First' })).json().id;
  });

  it('reports the configured entitlements', async () => {
    const me = (await w.c.get('/v1/me')).json();
    expect(me.plan).toBe(plan);
    expect(me.entitlements).toEqual(PLANS[plan].entitlements);
    expect(me.entitlements.view3d).toBe(plan !== 'free');
    expect(me.entitlements.prioritySupport).toBe(plan === 'professional' || plan === 'workshop');
  });

  it('enforces the project limit', async () => {
    const ceiling = maxProjects ?? FAIR_USE.maxProjects;
    // Arrange up to the limit directly, then ask the API for one more.
    const have = await t.admin.project.count({ where: { orgId: w.orgId, deletedAt: null } });
    await t.admin.project.createMany({ data: Array.from({ length: ceiling - have }, (_, i) => ({ orgId: w.orgId, name: `Filler ${i}`, createdBy: w.userId })) });
    const res = await w.c.post('/v1/projects', { name: 'Over' });
    expect(res.statusCode).toBe(402);
    if (maxProjects === null) expect(res.json().error.message).toContain('Fair-use');
    await t.admin.project.deleteMany({ where: { orgId: w.orgId, name: { startsWith: 'Filler' } } });
  });

  it('allows exactly the export formats of the plan, with the plan nesting level', async () => {
    for (const [format, allowed] of [['cutlist.csv', csv], ['bom.csv', csv], ['pdf', pdf], ['layout.dxf', dxf]] as const) {
      const res = await w.c.post(`/v1/projects/${pid}/exports`, { format });
      expect(res.statusCode, `${plan} ${format}`).toBe(allowed ? 201 : 402);
      if (allowed) expect(res.json().nestingLevel).toBe(level);
    }
  });

  it('gates inventory changes', async () => {
    const ply = (await w.c.get('/v1/materials')).json().find((m: { id: string }) => m.id === 'ply-18').dbId;
    expect((await w.c.get('/v1/stock')).statusCode).toBe(200);
    expect((await w.c.post(`/v1/stock/${ply}/transactions`, { delta: 2, reason: 'receive' })).statusCode).toBe(stock ? 201 : 402);
    expect((await w.c.post('/v1/offcuts', { materialId: ply, lengthMm: 400, widthMm: 300 })).statusCode).toBe(offcuts ? 201 : 402);
  });

  it('enforces the team size', async () => {
    for (let i = 1; i < members; i++) expect((await w.c.post('/v1/org/invites', { email: uniqueEmail('m'), role: 'designer' })).statusCode).toBe(201);
    const res = await w.c.post('/v1/org/invites', { email: uniqueEmail('m'), role: 'designer' });
    expect(res.statusCode).toBe(402);
  });
});

describe('limited DXF on Starter', () => {
  it('stops after the monthly DXF allowance', async () => {
    const w = await workspace('starter');
    const pid = (await w.c.post('/v1/projects', { name: 'D' })).json().id;
    const limit = PLANS.starter.entitlements.dxfMonthlyLimit!;
    await t.admin.export.createMany({
      data: Array.from({ length: limit }, () => ({ orgId: w.orgId, projectId: pid, revisionNumber: 1, format: 'layout_dxf' as const, status: 'ready' as const, engineVersion: 'x', inputHash: 'x', createdBy: w.userId })),
    });
    const res = await w.c.post(`/v1/projects/${pid}/exports`, { format: 'layout.dxf' });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.message).toContain(`${limit} DXF exports a month`);
    // Other formats are unaffected.
    expect((await w.c.post(`/v1/projects/${pid}/exports`, { format: 'cutlist.csv' })).statusCode).toBe(201);
  });

  // Regression: the limit was counted under a lock in one transaction and the export
  // inserted in another after the file was built, so a burst of parallel requests
  // all saw the last free slot and all succeeded.
  it('gives the last DXF slot to exactly one of many parallel requests', async () => {
    const w = await workspace('starter');
    const pid = (await w.c.post('/v1/projects', { name: 'Race' })).json().id;
    const limit = PLANS.starter.entitlements.dxfMonthlyLimit!;
    await t.admin.export.createMany({
      data: Array.from({ length: limit - 1 }, () => ({ orgId: w.orgId, projectId: pid, revisionNumber: 1, format: 'layout_dxf' as const, status: 'ready' as const, engineVersion: 'x', inputHash: 'x', createdBy: w.userId })),
    });
    const results = await Promise.all(Array.from({ length: 8 }, () => w.c.post(`/v1/projects/${pid}/exports`, { format: 'layout.dxf' })));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 402, 402, 402, 402, 402, 402, 402]);
    expect(await t.admin.export.count({ where: { orgId: w.orgId, format: 'layout_dxf', status: 'ready' } })).toBe(limit);
  });
});

describe('nesting level cap', () => {
  it('caps a saved "advanced" level to the plan level on the server', async () => {
    const w = await workspace('basic');
    const pid = (await w.c.post('/v1/projects', { name: 'N' })).json().id;
    const d = (await w.c.get(`/v1/projects/${pid}`)).json();
    await w.c.put(`/v1/projects/${pid}/draft`, { inputs: { ...d.inputs, nest: { ...d.inputs.nest, level: 'advanced' } } }, { 'if-match': String(d.currentRevision) });
    const res = await w.c.post(`/v1/projects/${pid}/exports`, { format: 'cutlist.csv' });
    expect(res.json().nestingLevel).toBe('basic');
  });
});

describe('DXF export', () => {
  it('parses with an independent DXF library: mm units, closed cut outlines inside each sheet', async () => {
    const w = await workspace('professional');
    const pid = (await w.c.post('/v1/projects', { name: 'Base 600' })).json().id;
    const res = await w.c.post(`/v1/projects/${pid}/exports`, { format: 'layout.dxf' });
    expect(res.statusCode, res.body).toBe(201);
    const file = await w.c.get(res.json().downloadUrl);
    expect(file.headers['content-disposition']).toContain('Base-600-r1-layout.dxf');

    const dxf = new DxfParser().parseSync(file.body)!;
    expect(dxf.header.$INSUNITS).toBe(4);
    expect(Object.keys(dxf.tables.layer.layers).sort()).toEqual(['CUT', 'LABEL', 'SHEET']);
    type Poly = { type: string; layer: string; shape?: boolean; vertices: { x: number; y: number }[] };
    const polys = dxf.entities.filter((e: { type: string }) => e.type === 'POLYLINE') as unknown as Poly[];
    const sheets = polys.filter((p) => p.layer === 'SHEET');
    const cuts = polys.filter((p) => p.layer === 'CUT');

    // Compare with the engine's own plan for the same revision.
    const plan = (await w.c.get(`/v1/projects/${pid}`)).json();
    const { plan: run } = await import('../src/lib/engine.js');
    const out = run(plan.inputs);
    if (!out.ok) throw new Error('plan failed');
    const placements = out.value.nest.sheets.flatMap((s) => s.placements);
    expect(sheets).toHaveLength(out.value.nest.sheets.length);
    expect(cuts).toHaveLength(placements.length);
    for (const p of cuts) {
      expect(p.shape).toBe(true);
      expect(p.vertices).toHaveLength(4);
    }
    const box = (p: Poly) => ({ x0: Math.min(...p.vertices.map((v) => v.x)), y0: Math.min(...p.vertices.map((v) => v.y)), x1: Math.max(...p.vertices.map((v) => v.x)), y1: Math.max(...p.vertices.map((v) => v.y)) });
    const sheetBoxes = sheets.map(box);
    for (const c of cuts.map(box)) {
      expect(sheetBoxes.some((s) => c.x0 >= s.x0 && c.x1 <= s.x1 && c.y0 >= s.y0 && c.y1 <= s.y1)).toBe(true);
    }
    // Outline sizes are the placement sizes in mm (engine stores tenths).
    const sizes = cuts.map(box).map((b) => `${(b.x1 - b.x0).toFixed(1)}x${(b.y1 - b.y0).toFixed(1)}`).sort();
    const expected = placements.map((p) => `${(p.w / 10).toFixed(1)}x${(p.h / 10).toFixed(1)}`).sort();
    expect(sizes).toEqual(expected);
  });
});
