import type { EngineResult, PlanInput, PlanOutput } from '@cutlist/contracts';

export type EngineRequest = { id: number; input: PlanInput };
export type EngineResponse = { id: number; result: EngineResult<PlanOutput>; ms: number };
