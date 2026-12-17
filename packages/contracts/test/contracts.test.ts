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
