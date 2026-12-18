import { describe, expect, it } from 'vitest';
import { loadSites, newRoom, newSite, reshapeRoom, roomProblems, roomToInputs, saveSites, SITES_KEY } from './sites';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('site measurements', () => {
  it('round-trips through storage and survives bad data', () => {
    const s = memory();
    const site = { ...newSite('Mehta flat'), rooms: [newRoom('Kitchen', 'u')] };
    saveSites([site], s);
    expect(loadSites(s)).toEqual([site]);
    s.m.set(SITES_KEY, '{not json');
    expect(loadSites(s)).toEqual([]);
  });

  it('keeps measured walls when the shape changes', () => {
    const room = newRoom('Kitchen', 'l');
    room.walls[0]!.lengthMm = 3210;
    const u = reshapeRoom(room, 'u');
    expect(u.walls.map((w) => w.side)).toEqual(['left', 'back', 'right']);
    expect(u.walls.find((w) => w.side === 'back')!.lengthMm).toBe(3210);
  });

  it('flags impossible measurements', () => {
    const room = newRoom('Kitchen', 'straight');
    room.walls[0]!.lengthMm = Number.NaN;
    room.walls[0]!.openings.push({ kind: 'Window', fromLeftMm: 2500, widthMm: 900, fromFloorMm: 1000, heightMm: 1200 });
    expect(roomProblems(room)[0]).toContain('length');
    room.walls[0]!.lengthMm = 3000;
    expect(roomProblems(room)).toEqual(['Back wall: window 1 runs past the end of the wall.']);
  });

  it('turns a room into project inputs with its walls and one cabinet placed', () => {
    const room = newRoom('Kitchen', 'l');
    room.walls[1]!.openings.push({ kind: 'Door', fromLeftMm: 100, widthMm: 800, fromFloorMm: 0, heightMm: 2100 });
    const inputs = roomToInputs(room);
    expect(inputs.layout!.walls).toEqual(room.walls);
    expect(inputs.layout!.placements).toEqual([{ wall: 0, elevationMm: 0 }]);
  });
});
