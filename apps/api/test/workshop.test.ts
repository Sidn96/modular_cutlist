import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cabinetFromPreset, defaultLayout, defaultPlanInput, STARTER_MATERIALS, type PlanInput } from '@panelura/contracts';
import { Client, makeApp, setPlan, type TestApp } from './helpers.js';

let t: TestApp;
let c: Client;
let orgId: string;

beforeAll(async () => {
  t = await makeApp();
  c = new Client(t);
  orgId = (await c.register()).me.org.id;
  await setPlan(t, orgId, 'professional');
});
afterAll(async () => t.close());

async function project(name: string, inputs: PlanInput) {
  const p = (await c.post('/v1/projects', { name })).json();
  const saved = await c.put(`/v1/projects/${p.id}/draft`, { inputs }, { 'if-match': String(p.currentRevision) });
  expect(saved.statusCode, saved.body).toBe(200);
  return { id: p.id as string, revision: saved.json().currentRevision as number };
}

const materialId = async (code: string) => ((await c.get('/v1/materials')).json() as { id: string; dbId: string }[]).find((m) => m.id === code)!.dbId;

describe('part labels', () => {
  it('prints every label format as a PDF with one label per part', async () => {
    const p = await project('Labels', defaultPlanInput());
    for (const labelFormat of ['a4-24', 'a4-65', 'thermal-100x50']) {
      const res = await c.post(`/v1/projects/${p.id}/exports`, { format: 'labels.pdf', labelFormat });
      expect(res.statusCode, res.body).toBe(201);
      const file = await c.get(res.json().downloadUrl);
      expect(file.headers['content-type']).toContain('application/pdf');
      expect(file.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    }
    // Thermal = one page per part (11 parts in the reference base cabinet with a plinth).
    const thermal = await c.get((await c.post(`/v1/projects/${p.id}/exports`, { format: 'labels.pdf', labelFormat: 'thermal-100x50' })).json().downloadUrl);
    const pages = (thermal.rawPayload.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThan(5);
    const bad = await c.post(`/v1/projects/${p.id}/exports`, { format: 'labels.pdf', labelFormat: 'a4-99' });
    expect(bad.statusCode).toBe(400);
  });

  it('labels need a plan with PDF export', async () => {
    const p = await project('Free labels', defaultPlanInput());
    await setPlan(t, orgId, 'free');
    const res = await c.post(`/v1/projects/${p.id}/exports`, { format: 'labels.pdf' });
    expect(res.statusCode).toBe(402);
    await setPlan(t, orgId, 'professional');
  });
});

describe('room layout, laminate and blind corner projects', () => {
  it('saves and exports a laminated L kitchen with a countertop', async () => {
    const lam = STARTER_MATERIALS.find((m) => m.id === 'lam-1')!;
    const liner = STARTER_MATERIALS.find((m) => m.id === 'liner-08')!;
    const corner = cabinetFromPreset('blindCorner');
    const base = { ...cabinetFromPreset('base'), finish: { exterior: lam, interior: liner, exposedSides: 'none' as const, overhangMm: 5 } };
    const cabinets = [corner, base, base];
    const layout = { ...defaultLayout(cabinets, 'l'), countertopPricePerMeter: 2500 };
    layout.walls[0]!.lengthMm = 2300;
    layout.placements[2] = { wall: 1, elevationMm: 0 };
    const p = await project('L kitchen', { ...defaultPlanInput(), cabinet: corner, extraCabinets: [base, base], layout });
    const bom = await c.get((await c.post(`/v1/projects/${p.id}/exports`, { format: 'bom.csv' })).json().downloadUrl);
    expect(bom.body).toContain('1 mm decorative laminate');
    expect(bom.body).toContain('0.8 mm liner laminate');
    // Back wall: 1050 + 600 of 2300 -> 650 open (over the 150 filler limit); left wall 600.
    expect(bom.body).toContain('Countertop,2.25,m,5625.00');
    const csv = await c.get((await c.post(`/v1/projects/${p.id}/exports`, { format: 'cutlist.csv' })).json().downloadUrl);
    expect(csv.body).toContain('C1-P13,Blind panel');
    expect(csv.body).toContain('C2-L-P06-E,Door laminate (outer)');
    const pdf = await c.post(`/v1/projects/${p.id}/exports`, { format: 'pdf' });
    expect(pdf.statusCode).toBe(201);
  });

  it('refuses a layout that does not fit its wall', async () => {
    const cabinets = [cabinetFromPreset('base'), cabinetFromPreset('base')];
    const layout = defaultLayout(cabinets);
    layout.walls[0]!.lengthMm = 1000;
    const p = await project('Too long', { ...defaultPlanInput(), extraCabinets: [cabinets[1]!], layout });
    const res = await c.post(`/v1/projects/${p.id}/exports`, { format: 'pdf' });
    expect(res.statusCode).toBe(422);
    expect(JSON.stringify(res.json())).toContain('layout.walls.0.lengthMm');
  });
});

describe('cutting from offcuts and recording the cut', () => {
  it('uses a stock offcut, then records the cut once and stocks the new offcuts', async () => {
    const ply = await materialId('ply-18');
    const offcut = (await c.post('/v1/offcuts', { materialId: ply, lengthMm: 1200, widthMm: 900 })).json();
    const inputs = defaultPlanInput();
    inputs.nest.stockOffcuts = [{ id: offcut.id, materialId: 'ply-18', lengthMm: 1200, widthMm: 900 }];
    const p = await project('From offcut', inputs);

    const before = ((await c.get('/v1/offcuts?status=available')).json() as unknown[]).length;
    const cut = await c.post(`/v1/projects/${p.id}/cut`, {});
    expect(cut.statusCode, cut.body).toBe(201);
    const body = cut.json();
    expect(body.offcutsUsed).toBe(1);
    expect(body.offcutsAdded).toBeGreaterThan(0);
    expect(body.offcutValue).toBeGreaterThan(0);

    const used = (await c.get('/v1/offcuts?status=consumed')).json() as { id: string }[];
    expect(used.map((o) => o.id)).toContain(offcut.id);
    const after = ((await c.get('/v1/offcuts?status=available')).json() as unknown[]).length;
    expect(after).toBe(before - 1 + body.offcutsAdded);
    expect((await c.get(`/v1/projects/${p.id}`)).json().cutRevision).toBe(p.revision);

    const again = await c.post(`/v1/projects/${p.id}/cut`, {});
    expect(again.statusCode).toBe(409);
    expect(again.body).toContain('already_cut');
  });

  it('refuses a plan whose offcut is already used, and stock that would go negative', async () => {
    const ply = await materialId('ply-18');
    const offcut = (await c.post('/v1/offcuts', { materialId: ply, lengthMm: 1000, widthMm: 600 })).json();
    await c.post(`/v1/offcuts/${offcut.id}/consume`, {});
    const inputs = defaultPlanInput();
    inputs.nest.stockOffcuts = [{ id: offcut.id, materialId: 'ply-18', lengthMm: 1000, widthMm: 600 }];
    const p = await project('Stale offcut', inputs);
    const res = await c.post(`/v1/projects/${p.id}/cut`, {});
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('offcut_unavailable');

    const q = await project('No stock', defaultPlanInput());
    const low = await c.post(`/v1/projects/${q.id}/cut`, { consumeSheets: true });
    expect(low.statusCode).toBe(409);
    expect(low.body).toContain('insufficient_stock');
  });

  it('needs the plan with offcut tracking', async () => {
    const p = await project('Starter cut', defaultPlanInput());
    await setPlan(t, orgId, 'starter');
    expect((await c.post(`/v1/projects/${p.id}/cut`, {})).statusCode).toBe(402);
    await setPlan(t, orgId, 'professional');
  });
});
