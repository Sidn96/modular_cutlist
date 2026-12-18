import { cabinetsOf, defaultLayout, type PlanInput, type RoomLayout, type Wall } from '@panelura/contracts';


export type RoomShape = 'none' | 'straight' | 'l' | 'u';

export const ROOM_SHAPES: [RoomShape, string][] = [
  ['none', 'No room (cabinets side by side)'],
  ['straight', 'Straight (one wall)'],
  ['l', 'L-shaped (back + left wall)'],
  ['u', 'U-shaped (left, back, right)'],
];

export function shapeOf(layout: RoomLayout | null | undefined): RoomShape {
  if (!layout) return 'none';
  return layout.walls.length >= 3 ? 'u' : layout.walls.length === 2 ? 'l' : 'straight';
}

/**
 * Switch room shape. Walls that exist in both shapes keep their measurements;
 * cabinets on a wall that goes away move to the back wall.
 */
export function setShape(input: PlanInput, shape: RoomShape): PlanInput {
  if (shape === 'none') {
    const next = { ...input };
    delete next.layout;
    return next;
  }
  const fresh = defaultLayout(cabinetsOf(input), shape);
  const old = input.layout;
  if (!old) return { ...input, layout: fresh };
  const walls: Wall[] = fresh.walls.map((w) => old.walls.find((o) => o.side === w.side) ?? w);
  const back = walls.findIndex((w) => w.side === 'back');
  const placements = old.placements.map((p) => {
    const side = old.walls[p.wall]?.side;
    const i = walls.findIndex((w) => w.side === side);
    return { ...p, wall: i >= 0 ? i : back };
  });
  return { ...input, layout: { ...old, walls, placements } };
}

export function updateLayout(input: PlanInput, update: (l: RoomLayout) => RoomLayout): PlanInput {
  return input.layout ? { ...input, layout: update(input.layout) } : input;
}

export function updateWall(input: PlanInput, wall: number, update: (w: Wall) => Wall): PlanInput {
  return updateLayout(input, (l) => ({ ...l, walls: l.walls.map((w, i) => (i === wall ? update(w) : w)) }));
}

/**
 * Corner clashes the engine does not refuse: a side-wall run stands in front of
 * the end of the back-wall run, so the corner cabinet there needs a blind panel
 * at least as wide as that run is deep (plus the door gap) on that side.
 */
export function cornerWarnings(input: PlanInput): string[] {
  const l = input.layout;
  if (!l) return [];
  const cabinets = cabinetsOf(input);
  const back = l.walls.findIndex((w) => w.side === 'back');
  const out: string[] = [];
  for (const upper of [false, true]) {
    const tier = (i: number) => (l.placements[i]?.elevationMm ?? 0) > 0 === upper;
    const run = cabinets.map((_, i) => i).filter((i) => l.placements[i]?.wall === back && tier(i));
    if (run.length === 0) continue;
    for (const side of ['left', 'right'] as const) {
      const wi = l.walls.findIndex((w) => w.side === side);
      if (wi < 0) continue;
      const sideRun = cabinets.map((_, i) => i).filter((i) => l.placements[i]?.wall === wi && tier(i));
      if (sideRun.length === 0) continue;
      const depth = Math.max(...sideRun.map((i) => cabinets[i]!.depthMm));
      const ci = side === 'left' ? run[0]! : run[run.length - 1]!;
      const c = cabinets[ci]!;
      const need = depth + c.doorGapMm;
      const covered = c.blindWidthMm > 0 && c.blindSide === side ? c.blindWidthMm : 0;
      if (covered < need && (c.doorCount > 0 || c.drawerCount > 0)) {
        out.push(`C${ci + 1} ${c.name}: the ${l.walls[wi]!.name.toLowerCase()} ${upper ? 'wall units' : 'base units'} (${depth} mm deep) stand in front of its ${side} end. Make it a blind corner unit with a blind panel of at least ${need} mm on the ${side}.`);
      }
    }
  }
  return out;
}
