import { describe, expect, it } from 'vitest';
import { cabinetFromPreset, defaultPlanInput } from '@panelura/contracts';
import { addCabinet, duplicateCabinet, removeCabinet } from './cabinets';
import { cornerWarnings, setShape, shapeOf, updateWall } from './layout';
import { pickOffcuts } from '../features/editor/OffcutStock';

describe('room layout editing', () => {
  it('switches shape and keeps measured walls and placements', () => {
    let input = setShape(defaultPlanInput(), 'l');
    expect(shapeOf(input.layout)).toBe('l');
    input = updateWall(input, 0, (w) => ({ ...w, lengthMm: 3333 }));
    input = addCabinet(input, cabinetFromPreset('base'));
    input = { ...input, layout: { ...input.layout!, placements: [input.layout!.placements[0]!, { wall: 1, elevationMm: 0 }] } };
    const u = setShape(input, 'u');
    expect(u.layout!.walls.find((w) => w.side === 'back')!.lengthMm).toBe(3333);
    // Cabinet on the left wall stays on the left wall, which is index 0 in a U.
    expect(u.layout!.placements[1]!.wall).toBe(0);
    const straight = setShape(u, 'straight');
    expect(straight.layout!.placements.every((p) => p.wall === 0)).toBe(true);
    expect(setShape(straight, 'none').layout).toBeUndefined();
  });

  it('keeps one placement per cabinet when cabinets are added, copied and removed', () => {
    let input = setShape(defaultPlanInput(), 'straight');
    input = addCabinet(input, cabinetFromPreset('wall'));
    expect(input.layout!.placements[1]).toEqual({ wall: 0, elevationMm: 1450 });
    input = duplicateCabinet(input, 1);
    expect(input.layout!.placements).toHaveLength(3);
    expect(input.layout!.placements[2]!.elevationMm).toBe(1450);
    input = removeCabinet(input, 0);
    expect(input.layout!.placements).toHaveLength(2);
  });

  it('picks stock offcuts in the project’s materials, free or reserved for it', () => {
    const row = (id: string, code: string, status: string, projectId?: string) => ({
      id, lengthMm: '1200.0', widthMm: '600.0', status, material: { code, name: code }, reservation: projectId ? { projectId } : null,
    });
    const picked = pickOffcuts([
      row('a', 'ply-18', 'available'),
      row('b', 'ply-18', 'reserved', 'p1'),
      row('c', 'ply-18', 'reserved', 'other'),
      row('d', 'unknown', 'available'),
    ], defaultPlanInput(), 'p1');
    expect(picked).toEqual([
      { id: 'a', materialId: 'ply-18', lengthMm: 1200, widthMm: 600 },
      { id: 'b', materialId: 'ply-18', lengthMm: 1200, widthMm: 600 },
    ]);
  });
});

describe('corner clashes', () => {
  it('asks for a blind panel where a side run blocks the corner cabinet', () => {
    let input = setShape(defaultPlanInput(), 'l');
    input = addCabinet(input, cabinetFromPreset('base'));
    input = { ...input, layout: { ...input.layout!, placements: [{ wall: 0, elevationMm: 0 }, { wall: 1, elevationMm: 0 }] } };
    expect(cornerWarnings(input)[0]).toContain('at least 563 mm on the left');
    input = { ...input, cabinet: cabinetFromPreset('blindCorner') };
    expect(cornerWarnings(input)).toEqual([]);
  });
});
