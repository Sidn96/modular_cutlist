import { describe, expect, it } from 'vitest';
import { cabinetFromPreset, cabinetsOf, defaultPlanInput, MAX_CABINETS, normalizePlanInput, type PlanInput } from '@panelura/contracts';
import { addCabinet, cabinetAt, duplicateCabinet, removeCabinet, updateCabinet } from './cabinets';

const base = (): PlanInput => defaultPlanInput();

describe('cabinet list helpers', () => {
  it('adds, duplicates, updates and removes cabinets', () => {
    let i = addCabinet(base(), cabinetFromPreset('wall'));
    expect(cabinetsOf(i).map((c) => c.name)).toEqual(['Base cabinet 600', 'Wall cabinet 800']);
    i = duplicateCabinet(i, 1);
    expect(cabinetsOf(i)[2]!.name).toBe('Wall cabinet 800 (copy)');
    i = updateCabinet(i, 2, (c) => ({ ...c, widthMm: 900 }));
    expect(cabinetAt(i, 2).widthMm).toBe(900);
    expect(cabinetAt(i, 1).widthMm).toBe(800);
    i = removeCabinet(i, 0);
    expect(i.cabinet.name).toBe('Wall cabinet 800');
    expect(i.extraCabinets).toHaveLength(1);
    i = removeCabinet(i, 1);
    expect(i.extraCabinets).toBeUndefined();
    expect(removeCabinet(i, 0)).toBe(i);
  });

  it('stops at the cabinet cap', () => {
    let i = base();
    for (let n = 1; n < MAX_CABINETS + 5; n++) i = addCabinet(i, cabinetFromPreset('base'));
    expect(cabinetsOf(i)).toHaveLength(MAX_CABINETS);
  });

  it('presets keep the construction and materials of the cabinet they copy', () => {
    const like = { ...base().cabinet, doorGapMm: 2, carcassMaterial: { ...base().cabinet.carcassMaterial, id: 'mine' } };
    const w = cabinetFromPreset('wardrobe', like);
    expect(w).toMatchObject({ widthMm: 1800, partitionCount: 2, hangingRail: true, doorGapMm: 2 });
    expect(w.carcassMaterial.id).toBe('mine');
  });

  it('normalizes designs saved before the new cabinet fields', () => {
    const old = base();
    const c = old.cabinet as Partial<typeof old.cabinet>;
    delete c.partitionCount; delete c.drawerCount; delete c.hardware; delete c.hangingRail;
    const n = normalizePlanInput(old);
    expect(n.cabinet).toMatchObject({ partitionCount: 0, drawerCount: 0, hangingRail: false, drawerFrontHeightMm: 150 });
    expect(n.cabinet.hardware.hinge).toBe(80);
  });
});
