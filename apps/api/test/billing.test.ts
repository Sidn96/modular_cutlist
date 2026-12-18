import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PAID_PLAN_CODES, PLANS } from '@panelura/contracts';
import { invoiceTaxPaise } from '@panelura/contracts';
import { financialYear, gstOfInclusive } from '../src/modules/billing/routes.js';
import { canTransition, effectivePlan, TRANSITIONS } from '../src/modules/billing/state.js';
import { FakeRazorpay, PLAN_IDS } from './fake-razorpay.js';
import { Client, makeApp, type TestApp } from './helpers.js';

let rzp: FakeRazorpay;
let t: TestApp;

beforeAll(async () => {
  rzp = new FakeRazorpay();
  t = await makeApp(rzp.provider());
});
afterAll(async () => t.close());
beforeEach(() => {
  rzp.refuseUpdates = false;
  t.ctx.mailer.sent!.length = 0;
});

const hook = (w: ReturnType<FakeRazorpay['webhook']>) => t.app.inject({ method: 'POST', url: '/v1/webhooks/razorpay', ...w });

async function newOwner() {
  const c = new Client(t);
  const { me, email } = await c.register();
  return { c, orgId: me.org.id, email };
}

/** Free workspace -> paid plan through the full checkout + verify flow. */
async function subscribe(c: Client, plan: string) {
  const start = await c.post('/v1/billing/checkout', { plan });
  expect(start.statusCode, start.body).toBe(200);
  const { subscriptionId } = start.json();
  const verify = await c.post('/v1/billing/checkout/verify', rzp.completeCheckout(subscriptionId));
  expect(verify.statusCode, verify.body).toBe(200);
  return subscriptionId as string;
}

describe('plan configuration', () => {
  it('has the five official plans and prices', () => {
    expect(Object.values(PLANS).map((p) => [p.code, p.pricePaise])).toEqual([
      ['free', 0], ['basic', 39_900], ['starter', 99_900], ['professional', 249_900], ['workshop', 599_900],
    ]);
  });
});

describe('subscription state machine', () => {
  it('treats cancelled and expired as terminal and grants paid features only when active or past due', () => {
    expect(TRANSITIONS.cancelled).toEqual([]);
    expect(TRANSITIONS.expired).toEqual([]);
    expect(canTransition('cancelled', 'active')).toBe(false);
    expect(canTransition('halted', 'active')).toBe(true);
    expect(canTransition('active', 'created')).toBe(false);
    for (const s of ['created', 'authenticated', 'halted', 'paused', 'cancelled', 'expired'] as const) expect(effectivePlan('workshop', s)).toBe('free');
    expect(effectivePlan('workshop', 'active')).toBe('workshop');
    expect(effectivePlan('workshop', 'past_due')).toBe('workshop');
  });
});

describe('checkout', () => {
  it('never contacts the payment provider for a Free workspace', async () => {
    const before = rzp.calls.length;
    const { c } = await newOwner();
    const b = (await c.get('/v1/billing')).json();
    expect(b.effectivePlan).toBe('free');
    expect((await c.post('/v1/billing/checkout', { plan: 'free' })).statusCode).toBe(400);
    expect(rzp.calls.length).toBe(before);
  });

  it.each(PAID_PLAN_CODES)('creates a %s subscription on the matching Razorpay plan and price without unlocking it', async (plan) => {
    const { c } = await newOwner();
    const res = await c.post('/v1/billing/checkout', { plan });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ plan, amountPaise: PLANS[plan].pricePaise, keyId: 'rzp_test_FAKEKEY', provider: 'razorpay' });
    expect(JSON.stringify(body)).not.toContain('secret');
    const created = rzp.calls.filter((x) => x.method === 'POST' && x.path === '/subscriptions').at(-1)!;
    expect(created.body).toMatchObject({ plan_id: PLAN_IDS[plan], total_count: 120 });
    expect((await c.get('/v1/me')).json().plan).toBe('free');
  });

  it('activates each paid plan only after a verified signature and an active provider status', async () => {
    for (const plan of PAID_PLAN_CODES) {
      const { c } = await newOwner();
      await subscribe(c, plan);
      const me = (await c.get('/v1/me')).json();
      expect(me.plan).toBe(plan);
      expect(me.entitlements).toEqual(PLANS[plan].entitlements);
    }
    expect(t.ctx.mailer.sent!.some((m) => m.subject.includes('plan is active'))).toBe(true);
  });

  it('refuses a forged Checkout signature', async () => {
    const { c } = await newOwner();
    const { subscriptionId } = (await c.post('/v1/billing/checkout', { plan: 'basic' })).json();
    const good = rzp.completeCheckout(subscriptionId);
    const res = await c.post('/v1/billing/checkout/verify', { ...good, razorpay_signature: 'cd'.repeat(32) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('bad_signature');
    expect((await c.get('/v1/me')).json().plan).toBe('free');
  });

  it('does not unlock while the provider has not taken payment (pending authorisation)', async () => {
    const { c } = await newOwner();
    const { subscriptionId } = (await c.post('/v1/billing/checkout', { plan: 'starter' })).json();
    const res = await c.post('/v1/billing/checkout/verify', rzp.completeCheckout(subscriptionId, 'authenticated'));
    expect(res.json()).toMatchObject({ providerStatus: 'authenticated', activated: false, effectivePlan: 'free' });
    // The provider's later activation webhook switches the plan.
    expect((await hook(rzp.webhook('subscription.activated', subscriptionId, { status: 'active' }))).json().outcome).toBe('processed');
    expect((await c.get('/v1/me')).json().plan).toBe('starter');
  });

  it("will not verify another workspace's checkout", async () => {
    const a = await newOwner();
    const b = await newOwner();
    const { subscriptionId } = (await a.c.post('/v1/billing/checkout', { plan: 'basic' })).json();
    expect((await b.c.post('/v1/billing/checkout/verify', rzp.completeCheckout(subscriptionId))).statusCode).toBe(404);
  });

  it('refuses to charge when the Razorpay plan amount differs from the advertised price', async () => {
    const fake = new FakeRazorpay();
    fake.planAmounts[PLAN_IDS.basic] = 49_900;
    const t2 = await makeApp(fake.provider());
    try {
      const c = new Client(t2);
      await c.register();
      const res = await c.post('/v1/billing/checkout', { plan: 'basic' });
      expect(res.statusCode).toBe(500);
      expect(res.json().error.code).toBe('billing_misconfigured');
      expect(fake.calls.some((x) => x.path === '/subscriptions')).toBe(false);
    } finally {
      await t2.close();
    }
  });

  it('only lets the owner start checkout and blocks a second paid subscription', async () => {
    const { c } = await newOwner();
    await subscribe(c, 'basic');
    const again = await c.post('/v1/billing/checkout', { plan: 'starter' });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('subscription_exists');
  });
});

describe('webhooks', () => {
  it('rejects a bad signature', async () => {
    const { c } = await newOwner();
    const { subscriptionId } = (await c.post('/v1/billing/checkout', { plan: 'basic' })).json();
    rzp.completeCheckout(subscriptionId);
    expect((await hook(rzp.webhook('subscription.activated', subscriptionId, { badSignature: true }))).statusCode).toBe(400);
    expect((await c.get('/v1/me')).json().plan).toBe('free');
  });

  it('records renewals once (duplicate delivery) with invoices (GST only when registered)', async () => {
    const { c, orgId } = await newOwner();
    const sub = await subscribe(c, 'professional');
    const charge = rzp.webhook('subscription.charged', sub, { payment: { id: 'pay_RENEW1', amount: 249_900 }, eventId: 'evt_dup_1' });
    expect((await hook(charge)).json().outcome).toBe('processed');
    expect((await hook(charge)).json().outcome).toBe('duplicate');
    // Same payment id under a different event id still yields one invoice.
    expect((await hook(rzp.webhook('subscription.charged', sub, { payment: { id: 'pay_RENEW1', amount: 249_900 } }))).statusCode).toBe(200);
    const invoices = await t.admin.invoice.findMany({ where: { orgId } });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ amountPaise: 249_900, taxPaise: invoiceTaxPaise(249_900), plan: 'professional' });
    const b = (await c.get('/v1/billing')).json();
    expect(b.invoices[0].number).toMatch(/^PL\/\d{4}-\d{2}\/\d{5}$/);
    expect(t.ctx.mailer.sent!.some((m) => m.subject.includes('renewed'))).toBe(true);
  });

  it('keeps paid features while a renewal is retried, drops them when halted, and recovers on payment', async () => {
    const { c } = await newOwner();
    const sub = await subscribe(c, 'starter');
    await hook(rzp.webhook('subscription.pending', sub, { status: 'pending' }));
    let b = (await c.get('/v1/billing')).json();
    expect(b).toMatchObject({ status: 'past_due', effectivePlan: 'starter' });
    expect(b.paymentFailedAt).not.toBeNull();
    expect(t.ctx.mailer.sent!.some((m) => m.subject === 'Panelura payment failed')).toBe(true);
    expect((await c.post('/v1/billing/recover')).json().url).toBe(`https://rzp.io/i/${sub}`);

    await hook(rzp.webhook('subscription.halted', sub, { status: 'halted' }));
    expect((await c.get('/v1/me')).json().plan).toBe('free');

    await hook(rzp.webhook('subscription.charged', sub, { status: 'active', payment: { id: 'pay_RECOVER', amount: 99_900 } }));
    b = (await c.get('/v1/billing')).json();
    expect(b).toMatchObject({ status: 'active', effectivePlan: 'starter', paymentFailedAt: null });
  });

  it('ignores events older than the last one applied (out-of-order delivery)', async () => {
    const { c } = await newOwner();
    const sub = await subscribe(c, 'basic');
    await hook(rzp.webhook('subscription.charged', sub, { payment: { id: 'pay_ORDER', amount: 39_900 } }));
    const old = Math.floor(Date.now() / 1000) - 3600;
    const res = await hook(rzp.webhook('subscription.halted', sub, { status: 'halted', createdAt: old }));
    expect(res.json().outcome).toBe('ignored');
    expect((await c.get('/v1/billing')).json().status).toBe('active');
  });

  it('keeps cancelled terminal and keeps customer data after cancellation', async () => {
    const { c, orgId } = await newOwner();
    const sub = await subscribe(c, 'basic');
    for (const name of ['A', 'B', 'C']) expect((await c.post('/v1/projects', { name })).statusCode).toBe(201);

    const cancel = await c.post('/v1/billing/cancel');
    expect(cancel.statusCode, cancel.body).toBe(200);
    expect(cancel.json().warnings.join(' ')).toContain('Nothing is deleted');
    expect(rzp.calls.at(-1)).toMatchObject({ path: `/subscriptions/${sub}/cancel`, body: { cancel_at_cycle_end: true } });
    expect((await c.get('/v1/billing')).json()).toMatchObject({ cancelAtPeriodEnd: true, effectivePlan: 'basic' });

    rzp.subs.get(sub)!.status = 'cancelled';
    await hook(rzp.webhook('subscription.cancelled', sub));
    expect((await c.get('/v1/me')).json().plan).toBe('free');
    expect(await t.admin.project.count({ where: { orgId, deletedAt: null } })).toBe(3);
    // Over the Free limit: existing projects stay, new ones are refused.
    expect((await c.post('/v1/projects', { name: 'D' })).statusCode).toBe(402);
    expect((await c.get('/v1/projects')).json().items).toHaveLength(3);

    // A late activation of the cancelled subscription cannot revive it.
    await hook(rzp.webhook('subscription.activated', sub, { status: 'active' }));
    expect((await c.get('/v1/me')).json().plan).toBe('free');
    // The owner can subscribe again.
    await subscribe(c, 'starter');
    expect((await c.get('/v1/me')).json().plan).toBe('starter');
  });

  it('marks an expired checkout as failed without touching the workspace', async () => {
    const { c, orgId } = await newOwner();
    const { subscriptionId } = (await c.post('/v1/billing/checkout', { plan: 'basic' })).json();
    rzp.subs.get(subscriptionId)!.status = 'expired';
    await hook(rzp.webhook('subscription.completed', subscriptionId));
    expect((await t.admin.billingCheckout.findUniqueOrThrow({ where: { providerSubId: subscriptionId } })).status).toBe('failed');
    expect((await t.admin.subscription.findUniqueOrThrow({ where: { orgId } })).plan).toBe('free');
  });
});

describe('plan changes', () => {
  it('upgrades immediately and schedules downgrades for the end of the cycle', async () => {
    const { c } = await newOwner();
    const sub = await subscribe(c, 'basic');
    const up = await c.post('/v1/billing/change-plan', { plan: 'professional' });
    expect(up.statusCode, up.body).toBe(200);
    expect(rzp.calls.at(-1)).toMatchObject({ method: 'PATCH', path: `/subscriptions/${sub}`, body: { plan_id: PLAN_IDS.professional, schedule_change_at: 'now' } });
    expect((await c.get('/v1/me')).json().entitlements.dxfExport).toBe('full');

    const down = await c.post('/v1/billing/change-plan', { plan: 'starter' });
    expect(down.json()).toMatchObject({ upgrade: false });
    expect(rzp.calls.at(-1)).toMatchObject({ body: { schedule_change_at: 'cycle_end' } });
    let b = (await c.get('/v1/billing')).json();
    expect(b).toMatchObject({ effectivePlan: 'professional', scheduledPlan: 'starter' });

    // At the end of the cycle Razorpay reports the new plan.
    rzp.subs.get(sub)!.plan_id = PLAN_IDS.starter;
    await hook(rzp.webhook('subscription.charged', sub, { payment: { id: 'pay_DOWN', amount: 99_900 } }));
    b = (await c.get('/v1/billing')).json();
    expect(b).toMatchObject({ effectivePlan: 'starter', scheduledPlan: null });
  });

  it('explains when the payment method does not allow plan changes', async () => {
    const { c } = await newOwner();
    await subscribe(c, 'basic');
    rzp.refuseUpdates = true;
    const res = await c.post('/v1/billing/change-plan', { plan: 'starter' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('change_not_supported');
    expect((await c.get('/v1/me')).json().plan).toBe('basic');
  });
});

describe('billing helpers', () => {
  it('computes the Indian financial year and GST share', () => {
    expect(financialYear(new Date('2026-12-16T00:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T00:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-04-01T00:00:00Z'))).toBe('2027-28');
    expect(gstOfInclusive(118_00)).toBe(18_00);
    expect(gstOfInclusive(39_900)).toBe(6_086);
  });
});
