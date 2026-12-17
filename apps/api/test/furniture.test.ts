import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CABINET_PRESETS, cabinetFromPreset, defaultPlanInput, type PlanInput } from '@panelura/contracts';
import * as engine from '../src/lib/engine.js';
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

describe('cabinet types, hardware and multi-cabinet projects', () => {
  it('every preset is a buildable cabinet with priced hardware', () => {
    for (const p of CABINET_PRESETS) {
      const input: PlanInput = { ...defaultPlanInput(), cabinet: cabinetFromPreset(p.id) };
      const out = engine.plan(input);
      expect(out.ok, `${p.id}: ${JSON.stringify(out.ok ? '' : out.errors)}`).toBe(true);
      if (out.ok) {
        expect(out.value.bom.grandTotal).toBe(out.value.bom.totalCost + out.value.bom.hardwareCost);
        expect(out.value.bom.hardware.length, p.id).toBeGreaterThan(0);
      }
    }
  });

  it('saves, reloads and exports a project with several cabinets', async () => {
    const project = (await c.post('/v1/projects', { name: 'Kitchen' })).json();
    const inputs: PlanInput = {
      ...defaultPlanInput(),
      extraCabinets: (['baseDrawer', 'wall', 'wardrobe'] as const).map((id) => cabinetFromPreset(id)),
    };
    const saved = await c.put(`/v1/projects/${project.id}/draft`, { inputs }, { 'if-match': '1' });
    expect(saved.statusCode).toBe(200);
    const loaded = (await c.get(`/v1/projects/${project.id}`)).json();
    expect(loaded.inputs.extraCabinets).toHaveLength(3);
    expect(loaded.inputs.extraCabinets[2].partitionCount).toBe(2);

    const csv = await c.get((await c.post(`/v1/projects/${project.id}/exports`, { format: 'cutlist.csv' })).json().downloadUrl);
    for (const prefix of ['C1-P01', 'C2-P09', 'C3-P01', 'C4-P08']) expect(csv.body).toContain(`${prefix},`);
    const bom = await c.get((await c.post(`/v1/projects/${project.id}/exports`, { format: 'bom.csv' })).json().downloadUrl);
    expect(bom.body).toContain('Drawer runner (500 mm side-mount),1,pairs');
    expect(bom.body).toContain('Hanging rail (576 mm with 2 end sockets),1,pcs,86.40');
    const pdf = await c.post(`/v1/projects/${project.id}/exports`, { format: 'pdf' });
    expect(pdf.statusCode).toBe(201);
    const dxf = await c.post(`/v1/projects/${project.id}/exports`, { format: 'layout.dxf' });
    expect(dxf.statusCode).toBe(201);
  });

  it('rejects more cabinets than a project can hold', async () => {
    const project = (await c.post('/v1/projects', { name: 'Too big' })).json();
    const inputs = { ...defaultPlanInput(), extraCabinets: Array.from({ length: 50 }, () => cabinetFromPreset('wall')) };
    const res = await c.put(`/v1/projects/${project.id}/draft`, { inputs }, { 'if-match': '1' });
    expect(res.statusCode).toBe(400);
  });

  it('opens designs saved before the new cabinet fields with their defaults', async () => {
    const project = (await c.post('/v1/projects', { name: 'Old design' })).json();
    const rev = await t.admin.projectRevision.findFirstOrThrow({ where: { projectId: project.id, number: 1 } });
    const old = structuredClone(rev.inputs) as unknown as { cabinet: Record<string, unknown> };
    for (const k of ['partitionCount', 'hangingRail', 'drawerCount', 'drawerFrontHeightMm', 'drawerSideClearanceMm', 'hardware']) delete old.cabinet[k];
    await t.admin.projectRevision.update({ where: { id: rev.id }, data: { inputs: old as object } });

    const loaded = (await c.get(`/v1/projects/${project.id}`)).json();
    expect(loaded.inputs.cabinet).toMatchObject({ partitionCount: 0, drawerCount: 0, hangingRail: false });
    expect(loaded.inputs.cabinet.hardware.hinge).toBe(80);
    const csv = await c.post(`/v1/projects/${project.id}/exports`, { format: 'bom.csv' });
    expect(csv.statusCode).toBe(201);
  });
});
