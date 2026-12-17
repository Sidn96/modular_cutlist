import { createRequire } from 'node:module';
import type { EngineResult, ExportFormat, PlanInput, PlanOutput } from '@panelura/contracts';

interface WasmEngine {
  plan(input: string): string;
  exportFile(input: string): string;
  engineVersion(): string;
}

// wasm-pack's nodejs target is CommonJS and loads the .wasm synchronously.
const require = createRequire(import.meta.url);
const wasm = require('@panelura/engine-wasm/node') as WasmEngine;

export const engineVersion = (): string => wasm.engineVersion();

export function plan(input: PlanInput): EngineResult<PlanOutput> {
  return JSON.parse(wasm.plan(JSON.stringify(input))) as EngineResult<PlanOutput>;
}

export function exportFile(input: PlanInput, format: ExportFormat): EngineResult<string> {
  return JSON.parse(wasm.exportFile(JSON.stringify({ plan: input, format }))) as EngineResult<string>;
}
