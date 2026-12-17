import { describe, expect, it } from 'vitest';
import { defaultPlanInput } from '@panelura/contracts';
import type { EngineRequest, EngineResponse } from './protocol';
import { EngineClient, type PlanResult } from './client';

class FakeWorker {
  sent: EngineRequest[] = [];
  onmessage: ((e: MessageEvent<EngineResponse>) => void) | null = null;
  postMessage(m: EngineRequest) { this.sent.push(m); }
  terminate() {}
  reply(id: number) {
    this.onmessage?.({ data: { id, ms: 1, result: { ok: false, errors: [{ field: 'x', message: String(id) }] } } } as MessageEvent<EngineResponse>);
  }
}

describe('EngineClient', () => {
  it('skips obsolete inputs and drops stale results', () => {
    const w = new FakeWorker();
    const results: PlanResult[] = [];
    const c = new EngineClient((r) => results.push(r), () => w);
    c.request(defaultPlanInput()); // gen 1 sent
    c.request(defaultPlanInput()); // gen 2 queued
    c.request(defaultPlanInput()); // gen 3 replaces gen 2
    expect(w.sent.map((m) => m.id)).toEqual([1]);
    w.reply(1); // stale: gen 3 is latest
    expect(results).toHaveLength(0);
    expect(w.sent.map((m) => m.id)).toEqual([1, 3]);
    w.reply(3);
    expect(results.map((r) => r.gen)).toEqual([3]);
  });
});
