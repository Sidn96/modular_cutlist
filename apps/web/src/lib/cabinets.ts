import { cabinetsOf, MAX_CABINETS, type CabinetConfig, type PlanInput } from '@panelura/contracts';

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

/** Append a cabinet; returns the input unchanged at the cap. */
export function addCabinet(input: PlanInput, cabinet: CabinetConfig): PlanInput {
  if (!canAddCabinet(input)) return input;
  return withCabinets(input, [...cabinetsOf(input), cabinet]);
}

export function duplicateCabinet(input: PlanInput, index: number): PlanInput {
  const source = cabinetsOf(input)[index];
  if (!source) return input;
  return addCabinet(input, { ...structuredClone(source), name: `${source.name} (copy)`.slice(0, 120) });
}

/** Remove a cabinet; the last one can't be removed. */
export function removeCabinet(input: PlanInput, index: number): PlanInput {
  const list = cabinetsOf(input);
  if (list.length <= 1 || !list[index]) return input;
  return withCabinets(input, list.filter((_, i) => i !== index));
}
