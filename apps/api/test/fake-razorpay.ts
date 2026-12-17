// An in-memory stand-in for the Razorpay REST API, used through RazorpayProvider's fetch hook.
// Field names follow https://razorpay.com/docs/api/payments/subscriptions/ . It is not proof that
// the real API behaves the same: see docs/RAZORPAY_SETUP.md for the test-mode run still required.
import { PLANS, type PaidPlanCode } from '@panelura/contracts';
import { hmacSha256Hex } from '../src/lib/crypto.js';
import { RazorpayProvider } from '../src/modules/billing/razorpay.js';

export const KEY_SECRET = 'rzp_test_secret_value';
export const WEBHOOK_SECRET = 'rzp_webhook_secret_value';
export const PLAN_IDS: Record<PaidPlanCode, string> = { basic: 'plan_basic', starter: 'plan_starter', professional: 'plan_pro', workshop: 'plan_ws' };

export interface FakeSub { id: string; plan_id: string; status: string; current_end: number | null; short_url: string; notes: Record<string, string> }

export class FakeRazorpay {
  subs = new Map<string, FakeSub>();
  calls: { method: string; path: string; body: unknown }[] = [];
  /** Override plan amounts to simulate a misconfigured dashboard plan. */
  planAmounts: Record<string, number> = Object.fromEntries(Object.entries(PLAN_IDS).map(([code, id]) => [id, PLANS[code as PaidPlanCode].pricePaise]));
  /** Make PATCH fail like a UPI-authorised subscription. */
  refuseUpdates = false;
  private n = 0;

  fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = url.replace('https://api.razorpay.com/v1', '');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    this.calls.push({ method, path, body });
    const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
    let m: RegExpMatchArray | null;
    if (method === 'GET' && (m = path.match(/^\/plans\/(.+)$/))) {
      const amount = this.planAmounts[m[1]!];
      return amount === undefined ? json(400, { error: { description: 'The id provided does not exist' } }) : json(200, { id: m[1], period: 'monthly', interval: 1, item: { amount, currency: 'INR' } });
    }
    if (method === 'POST' && path === '/subscriptions') {
      const id = `sub_FAKE${++this.n}`;
      const sub: FakeSub = { id, plan_id: body.plan_id, status: 'created', current_end: null, short_url: `https://rzp.io/i/${id}`, notes: body.notes };
      this.subs.set(id, sub);
      return json(200, sub);
    }
    if ((m = path.match(/^\/subscriptions\/([^/]+)(\/cancel)?$/))) {
      const sub = this.subs.get(m[1]!);
      if (!sub) return json(400, { error: { description: 'The id provided does not exist' } });
      if (method === 'GET') return json(200, sub);
      if (method === 'POST' && m[2]) {
        if (!body.cancel_at_cycle_end) sub.status = 'cancelled';
        return json(200, sub);
      }
      if (method === 'PATCH') {
        if (this.refuseUpdates) return json(400, { error: { description: 'subscriptions cannot be updated when payment mode is UPI' } });
        if (body.schedule_change_at === 'now') sub.plan_id = body.plan_id;
        return json(200, sub);
      }
    }
    return json(404, { error: { description: `fake: no route ${method} ${path}` } });
  }) as unknown as typeof fetch;

  provider() {
    return new RazorpayProvider('rzp_test_FAKEKEY', KEY_SECRET, WEBHOOK_SECRET, PLAN_IDS, this.fetch);
  }

  /** What the customer completing Checkout produces. */
  completeCheckout(subId: string, status: 'active' | 'authenticated' = 'active') {
    const sub = this.subs.get(subId)!;
    sub.status = status;
    sub.current_end = Math.floor(Date.now() / 1000) + 30 * 86_400;
    const paymentId = `pay_FAKE${++this.n}`;
    return { razorpay_payment_id: paymentId, razorpay_subscription_id: subId, razorpay_signature: hmacSha256Hex(KEY_SECRET, `${paymentId}|${subId}`) };
  }

  /** A signed webhook request body + headers for the current state of a subscription. */
  webhook(event: string, subId: string, opts: { payment?: { id: string; amount: number }; createdAt?: number; eventId?: string; badSignature?: boolean; status?: string } = {}) {
    const sub = { ...this.subs.get(subId)!, ...(opts.status ? { status: opts.status } : {}) };
    const body = JSON.stringify({
      entity: 'event', account_id: 'acc_FAKE', event,
      contains: opts.payment ? ['subscription', 'payment'] : ['subscription'],
      payload: { subscription: { entity: sub }, ...(opts.payment ? { payment: { entity: { id: opts.payment.id, amount: opts.payment.amount, currency: 'INR', status: 'captured' } } } : {}) },
      created_at: opts.createdAt ?? Math.floor(Date.now() / 1000),
    });
    return {
      payload: body,
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': opts.badSignature ? 'ab'.repeat(32) : hmacSha256Hex(WEBHOOK_SECRET, body),
        'x-razorpay-event-id': opts.eventId ?? `evt_${++this.n}`,
      },
    };
  }
}
