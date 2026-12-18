import { cabinetsOf, MAX_CABINETS, WALL_UNIT_ELEVATION_MM, type CabinetConfig, type CabinetPlacement, type PlanInput } from '@panelura/contracts';

/** Pure helpers for editing the list of cabinets in a project. */

const withCabinets = (input: PlanInput, list: CabinetConfig[]): PlanInput => {
  const [first, ...rest] = list;
  const next: PlanInput = { ...input, cabinet: first! };
  if (rest.length) next.extraCabinets = rest;
  else delete next.extraCabinets;
  return next;
};

export const cabinetAt = (input: PlanInput, index: number): CabinetConfig => {
  const list = cabinetsOf(input);
  return list[Math.min(Math.max(index, 0), list.length - 1)]!;
};

export function updateCabinet(input: PlanInput, index: number, update: (c: CabinetConfig) => CabinetConfig): PlanInput {
  const list = cabinetsOf(input);
  if (!list[index]) return input;
  return withCabinets(input, list.map((c, i) => (i === index ? update(c) : c)));
}

export const canAddCabinet = (input: PlanInput): boolean => cabinetsOf(input).length < MAX_CABINETS;

/** Where a new cabinet goes in a room: after the last cabinet's wall; wall units hang. */
function placementFor(input: PlanInput, cabinet: CabinetConfig, like?: CabinetPlacement): CabinetPlacement {
  const layout = input.layout!;
  const back = Math.max(0, layout.walls.findIndex((w) => w.side === 'back'));
  const wall = like?.wall ?? layout.placements.at(-1)?.wall ?? back;
  const hangs = cabinet.toeKickHeightMm === 0 && cabinet.heightMm <= 1000;
  return { wall, elevationMm: like?.elevationMm ?? (hangs ? WALL_UNIT_ELEVATION_MM : 0) };
}

/** Append a cabinet; returns the input unchanged at the cap. */
export function addCabinet(input: PlanInput, cabinet: CabinetConfig, like?: CabinetPlacement): PlanInput {
  if (!canAddCabinet(input)) return input;
  const next = withCabinets(input, [...cabinetsOf(input), cabinet]);
  if (input.layout) next.layout = { ...input.layout, placements: [...input.layout.placements, placementFor(input, cabinet, like)] };
  return next;
}

export function duplicateCabinet(input: PlanInput, index: number): PlanInput {
  const source = cabinetsOf(input)[index];
  if (!source) return input;
  return addCabinet(input, { ...structuredClone(source), name: `${source.name} (copy)`.slice(0, 120) }, input.layout?.placements[index]);
}

/** Remove a cabinet; the last one can't be removed. */
export function removeCabinet(input: PlanInput, index: number): PlanInput {
  const list = cabinetsOf(input);
  if (list.length <= 1 || !list[index]) return input;
  const next = withCabinets(input, list.filter((_, i) => i !== index));
  if (input.layout) next.layout = { ...input.layout, placements: input.layout.placements.filter((_, i) => i !== index) };
  return next;
}
