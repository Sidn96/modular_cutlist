/// <reference lib="webworker" />
import init, { plan } from '@panelura/engine-wasm/web';
import type { EngineRequest, EngineResponse } from './protocol';

const ready = init();

self.onmessage = async (e: MessageEvent<EngineRequest>) => {
  await ready;
  const t0 = performance.now();
  const result = JSON.parse(plan(JSON.stringify(e.data.input)));
  const msg: EngineResponse = { id: e.data.id, result, ms: performance.now() - t0 };
  (self as unknown as Worker).postMessage(msg);
};
