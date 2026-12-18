import { describe, expect, it } from 'vitest';
import {
  CABINET_PRESETS, cabinetErrorField, cabinetFromPreset, cabinetsOf, DEFAULT_CABINET, DEFAULT_HARDWARE, defaultPlanInput,
  MAX_CABINETS, normalizePlanInput, PLANS, PAID_PLAN_CODES, planInputSchema, projectMaterials,
} from '../src/index.js';

describe('plan input schema', () => {
  it('fills fields added after contract 1 with the engine defaults', () => {
    const old = structuredClone(defaultPlanInput()) as unknown as { cabinet: Record<string, unknown> };
    for (const k of ['partitionCount', 'hangingRail', 'drawerCount', 'drawerFrontHeightMm', 'drawerSideClearanceMm', 'hardware']) delete old.cabinet[k];
    const parsed = planInputSchema.parse(old);
    expect(parsed.cabinet).toMatchObject({ partitionCount: 0, hangingRail: false, drawerCount: 0, drawerFrontHeightMm: 150, drawerSideClearanceMm: 12.5 });
    expect(parsed.cabinet.hardware).toEqual(DEFAULT_HARDWARE);
    expect(parsed.extraCabinets).toBeUndefined();
  });

  it('caps a project at MAX_CABINETS cabinets', () => {
    const ok = { ...defaultPlanInput(), extraCabinets: Array.from({ length: MAX_CABINETS - 1 }, () => DEFAULT_CABINET) };
    expect(planInputSchema.safeParse(ok).success).toBe(true);
    expect(planInputSchema.safeParse({ ...ok, extraCabinets: [...ok.extraCabinets, DEFAULT_CABINET] }).success).toBe(false);
  });

  it('every preset passes the schema', () => {
    for (const p of CABINET_PRESETS) expect(planInputSchema.safeParse({ ...defaultPlanInput(), cabinet: cabinetFromPreset(p.id) }).success, p.id).toBe(true);
  });
});

describe('project helpers', () => {
  it('lists cabinets and distinct materials in order', () => {
    const wall = cabinetFromPreset('wall');
    const input = { ...defaultPlanInput(), extraCabinets: [wall, { ...wall, backMaterial: { ...wall.backMaterial, id: 'mdf-6' } }] };
    expect(cabinetsOf(input)).toHaveLength(3);
    expect(projectMaterials(input).map((m) => m.id)).toEqual(['ply-18', 'ply-8', 'mdf-6']);
  });

  it('prefixes error fields only in multi-cabinet projects', () => {
    expect(cabinetErrorField(0, 1, 'widthMm')).toBe('widthMm');
    expect(cabinetErrorField(2, 3, 'widthMm')).toBe('cabinets.2.widthMm');
  });

  it('normalizePlanInput keeps saved values and fills only what is missing', () => {
    const input = defaultPlanInput();
    input.cabinet.hardware = { ...input.cabinet.hardware, hinge: 120 };
    expect(normalizePlanInput(input).cabinet.hardware.hinge).toBe(120);
  });
});

describe('plans', () => {
  it('keeps the five-tier prices the business set', () => {
    expect(PAID_PLAN_CODES.map((c) => PLANS[c].pricePaise)).toEqual([39_900, 99_900, 249_900, 599_900]);
    expect(PLANS.free.pricePaise).toBe(0);
  });
});

describe('finish, blind corner and room layout fields', () => {
  it('fills the new fields for designs saved before them', async () => {
    const { normalizePlanInput, defaultPlanInput, planInputSchema, projectMaterials, STARTER_MATERIALS, cabinetFromPreset, defaultLayout } = await import('../src/index.js');
    const old = defaultPlanInput() as unknown as Record<string, Record<string, unknown>>;
    delete old.cabinet!.finish;
    delete old.cabinet!.blindWidthMm;
    const n = normalizePlanInput(old as never);
    expect(n.cabinet.finish).toEqual({ exterior: null, interior: null, exposedSides: 'both', overhangMm: 5 });
    expect(n.cabinet.blindWidthMm).toBe(0);
    const parsed = planInputSchema.parse(old);
    expect(parsed.cabinet.blindSide).toBe('left');

    const lam = STARTER_MATERIALS.find((m) => m.id === 'lam-1')!;
    const withLam = { ...defaultPlanInput(), cabinet: { ...defaultPlanInput().cabinet, finish: { exterior: lam, interior: null, exposedSides: 'both' as const, overhangMm: 5 } } };
    expect(projectMaterials(withLam).map((m) => m.id)).toContain('lam-1');
    expect(cabinetFromPreset('blindCorner').blindWidthMm).toBe(600);

    const layout = defaultLayout([cabinetFromPreset('base'), cabinetFromPreset('wall')], 'u');
    expect(layout.walls.map((w) => w.side)).toEqual(['left', 'back', 'right']);
    expect(layout.placements).toEqual([{ wall: 1, elevationMm: 0 }, { wall: 1, elevationMm: 1450 }]);
    expect(planInputSchema.safeParse({ ...defaultPlanInput(), layout }).success).toBe(true);
  });
});
