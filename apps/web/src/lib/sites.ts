import { defaultLayout, defaultPlanInput, type Opening, type PlanInput, type Wall } from '@panelura/contracts';

/** Site measurements live on this device only (localStorage) until turned into a project. */
export const SITES_KEY = 'panelura.sites.v1';

export type RoomShape = 'straight' | 'l' | 'u';

export interface MeasuredRoom {
  id: string;
  name: string;
  shape: RoomShape;
  walls: Wall[];
  notes: string;
  /** Set once a project was created from this room. */
  projectId?: string;
}

export interface Site {
  id: string;
  name: string;
  createdAt: string;
  rooms: MeasuredRoom[];
}

const id = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function loadSites(storage: Pick<Storage, 'getItem'> = localStorage): Site[] {
  try {
    const raw = storage.getItem(SITES_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as Site[]) : [];
  } catch {
    return [];
  }
}

export function saveSites(sites: Site[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(SITES_KEY, JSON.stringify(sites));
}

export const newSite = (name: string): Site => ({ id: id(), name, createdAt: new Date().toISOString(), rooms: [] });

export function newRoom(name: string, shape: RoomShape = 'l'): MeasuredRoom {
  return { id: id(), name, shape, walls: defaultLayout([], shape).walls, notes: '' };
}

/** Change shape, keeping measured walls that exist in both shapes. */
export function reshapeRoom(room: MeasuredRoom, shape: RoomShape): MeasuredRoom {
  const fresh = defaultLayout([], shape).walls;
  return { ...room, shape, walls: fresh.map((w) => room.walls.find((o) => o.side === w.side) ?? w) };
}

export const newOpening = (): Opening => ({ kind: 'Window', fromLeftMm: 0, widthMm: 900, fromFloorMm: 1000, heightMm: 1200 });

/** Wall problems to fix before leaving the site (the engine checks the same limits). */
export function roomProblems(room: MeasuredRoom): string[] {
  const out: string[] = [];
  for (const w of room.walls) {
    if (!Number.isFinite(w.lengthMm) || w.lengthMm < 300 || w.lengthMm > 10_000) out.push(`${w.name}: length must be 300–10000 mm.`);
    if (!Number.isFinite(w.heightMm) || w.heightMm < 0 || w.heightMm > 6000) out.push(`${w.name}: height must be 0–6000 mm.`);
    w.openings.forEach((o, i) => {
      const nums = [o.fromLeftMm, o.widthMm, o.fromFloorMm, o.heightMm];
      if (nums.some((n) => !Number.isFinite(n) || n < 0)) out.push(`${w.name}: ${o.kind.toLowerCase()} ${i + 1} needs every size.`);
      else if (o.fromLeftMm + o.widthMm > w.lengthMm) out.push(`${w.name}: ${o.kind.toLowerCase()} ${i + 1} runs past the end of the wall.`);
    });
  }
  return out;
}

/** Project inputs for a measured room: one base cabinet on the back wall to start from. */
export function roomToInputs(room: MeasuredRoom): PlanInput {
  const base = defaultPlanInput();
  const layout = defaultLayout([base.cabinet], room.shape);
  return { ...base, layout: { ...layout, walls: structuredClone(room.walls) } };
}
