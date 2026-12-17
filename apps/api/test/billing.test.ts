import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hmacSha256Hex } from '../src/lib/crypto.js';
import { RazorpayProvider } from '../src/modules/billing/razorpay.js';
import { financialYear, gstOfInclusive } from '../src/modules/billing/routes.js';
import { Client, makeApp, type TestApp } from './helpers.js';

const SECRET = 'whsec_test';
const calls: { url: string; body: unknown }[] = [];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
  return new Response(JSON.stringify({ id: 'sub_TEST1', plan_id: 'plan_pro', short_url: 'https://rzp.io/i/test' }), { status: 200 });
}) as unknown as typeof fetch;

const provider = new RazorpayProvider('rzp_test_key', 'rzp_test_secret', SECRET, { starter: 'plan_starter', professional: 'plan_pro', workshop: 'plan_ws' }, fakeFetch);

let t: TestApp;
let owner: Client;
let orgId: string;

beforeAll(async () => {
  t = await makeApp(provider);
  owner = new Client(t);
  orgId = (await owner.register()).me.org.id;
});
afterAll(async () => t.close());

let n = 0;
function webhook(event: string, extra: Record<string, unknown> = {}, opts: { eventId?: string; badSig?: boolean } = {}) {
  const body = JSON.stringify({
    event,
    payload: {
      subscription: { entity: { id: 'sub_TEST1', plan_id: 'plan_pro', current_end: 1_800_000_000, notes: { org_id: orgId } } },
      ...extra,
    },
  });
  return t.app.inject({
    method: 'POST',
    url: '/v1/webhooks/razorpay',
    payload: body,
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': opts.badSig ? 'deadbeef' : hmacSha256Hex(SECRET, body),
      'x-razorpay-event-id': opts.eventId ?? `evt_${n++}`,
    },
  });
}

describe('billing', () => {
  it('starts checkout with the provider but does not change the plan until payment is confirmed', async () => {
    const res = await owner.post('/v1/billing/checkout', { plan: 'professional' });
    expect(res.json()).toEqual({ checkoutUrl: 'https://rzp.io/i/test' });
    expect(calls[0]!.body).toMatchObject({ plan_id: 'plan_pro', notes: { org_id: orgId, plan: 'professional' } });
    expect((await owner.get('/v1/me')).json().plan).toBe('free');
  });

  it('rejects webhooks with a bad signature', async () => {
    expect((await webhook('subscription.activated', {}, { badSig: true })).statusCode).toBe(400);
    expect((await owner.get('/v1/me')).json().plan).toBe('free');
  });

  it('activates the plan from a signed webhook', async () => {
    expect((await webhook('subscription.activated')).statusCode).toBe(200);
    const me = (await owner.get('/v1/me')).json();
    expect(me.plan).toBe('professional');
    expect(me.entitlements.dxfExport).toBe(true);
  });

  it('issues one gap-free GST invoice per payment, even when the webhook is replayed', async () => {
    const pay = { payment: { entity: { id: 'pay_1', amount: 249_900 } } };
    await webhook('subscription.charged', pay, { eventId: 'evt_charge_1' });
    await webhook('subscription.charged', pay, { eventId: 'evt_charge_1' }); // replay
    await webhook('subscription.charged', pay, { eventId: 'evt_charge_1b' }); // same payment, new event id
    await webhook('subscription.charged', { payment: { entity: { id: 'pay_2', amount: 249_900 } } }, { eventId: 'evt_charge_2' });
    const invoices = (await owner.get('/v1/billing')).json().invoices as { number: string; taxPaise: number }[];
    expect(invoices).toHaveLength(2);
    const seqs = invoices.map((i) => Number(i.number.split('/').pop())).sort((a, b) => a - b);
    expect(seqs[1]! - seqs[0]!).toBe(1);
    expect(invoices[0]!.taxPaise).toBe(38_120);
  });

  it('keeps paid features during a payment retry, removes them when halted', async () => {
    await webhook('subscription.pending');
    expect((await owner.get('/v1/me')).json().plan).toBe('professional');
    await webhook('subscription.halted');
    expect((await owner.get('/v1/me')).json().plan).toBe('free');
  });

  it('only the owner can start checkout', async () => {
    await t.admin.membership.updateMany({ where: { orgId }, data: { role: 'designer' } });
    expect((await owner.post('/v1/billing/checkout', { plan: 'starter' })).statusCode).toBe(403);
    await t.admin.membership.updateMany({ where: { orgId }, data: { role: 'owner' } });
  });

  it('says clearly when billing is not configured', async () => {
    const t2 = await makeApp(null);
    const c = new Client(t2);
    await c.register();
    const res = await c.post('/v1/billing/checkout', { plan: 'starter' });
    expect(res.statusCode).toBe(503);
    expect((await c.get('/v1/billing')).json().configured).toBe(false);
    await t2.close();
  });

  it('computes Indian financial years and inclusive GST', () => {
    expect(financialYear(new Date('2026-12-16'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31'))).toBe('2026-27');
    expect(financialYear(new Date('2027-04-01'))).toBe('2027-28');
    expect(gstOfInclusive(118_00)).toBe(18_00);
  });
});
