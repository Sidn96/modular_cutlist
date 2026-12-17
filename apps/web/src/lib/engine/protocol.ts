import type { EngineResult, PlanInput, PlanOutput } from '@panelura/contracts';

export type EngineRequest = { id: number; input: PlanInput };
export type EngineResponse = { id: number; result: EngineResult<PlanOutput>; ms: number };
