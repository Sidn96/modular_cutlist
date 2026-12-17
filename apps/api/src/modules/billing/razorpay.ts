import type { PaidPlanCode } from '@panelura/contracts';
import { hmacSha256Hex, safeEqualHex } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { BillingEvent, PaymentProvider, ProviderPlan, ProviderSubStatus, ProviderSubscription } from './provider.js';

const API = 'https://api.razorpay.com/v1';

/** Fields of the Razorpay subscription entity that Panelura reads. */
interface RzpSubscription {
  id: string;
  plan_id: string;
  status: ProviderSubStatus;
  current_end?: number | null;
  short_url?: string | null;
  notes?: Record<string, string> | unknown[];
}

/**
 * Razorpay Subscriptions over the REST API, following https://razorpay.com/docs/api/payments/subscriptions/.
 * Exercised here only against recorded payloads and a fake transport; see docs/RAZORPAY_SETUP.md
 * for the test-mode verification that still has to be run with a real account.
 */
export class RazorpayProvider implements PaymentProvider {
  readonly name = 'razorpay';
  readonly mode: 'test' | 'live';
  private readonly planByRzpId: Map<string, PaidPlanCode>;

  constructor(
    readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    private readonly planIds: Record<PaidPlanCode, string>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.mode = keyId.startsWith('rzp_live_') ? 'live' : 'test';
    this.planByRzpId = new Map(Object.entries(planIds).map(([plan, id]) => [id, plan as PaidPlanCode]));
  }

  planIdFor(plan: PaidPlanCode) {
    return this.planIds[plan];
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${API}${path}`, {
        method,
        headers: {
          authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
          'content-type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new AppError(502, 'payment_provider_unreachable', 'The payment provider could not be reached. Please try again.', (err as Error).name);
    }
    if (!res.ok) {
      const text = await res.text();
      let description = '';
      try {
        description = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? '';
      } catch { /* not JSON */ }
      throw new AppError(502, 'payment_provider_error', description || `Payment provider error (${res.status}).`, { status: res.status });
    }
    return (await res.json()) as T;
  }

  private toSub(s: RzpSubscription): ProviderSubscription {
    return {
      id: s.id,
      planId: s.plan_id,
      plan: this.planByRzpId.get(s.plan_id) ?? null,
      status: s.status,
      currentEnd: s.current_end ? new Date(s.current_end * 1000) : null,
      shortUrl: s.short_url ?? null,
      // Razorpay sends notes as [] when empty.
      notes: s.notes && !Array.isArray(s.notes) ? (s.notes as Record<string, string>) : {},
    };
  }

  async fetchPlan(planId: string): Promise<ProviderPlan> {
    const p = await this.call<{ id: string; period: string; interval: number; item: { amount: number; currency: string } }>('GET', `/plans/${encodeURIComponent(planId)}`);
    return { id: p.id, amountPaise: p.item.amount, currency: p.item.currency, period: p.period, interval: p.interval };
  }

  async createSubscription({ orgId, checkoutId, plan }: { orgId: string; checkoutId: string; plan: PaidPlanCode }) {
    const sub = await this.call<RzpSubscription>('POST', '/subscriptions', {
      plan_id: this.planIds[plan],
      total_count: 120, // monthly for up to 10 years; the customer can cancel at any time
      quantity: 1,
      customer_notify: true,
      notes: { org_id: orgId, checkout_id: checkoutId, plan },
    });
    return this.toSub(sub);
  }

  async fetchSubscription(id: string) {
    return this.toSub(await this.call<RzpSubscription>('GET', `/subscriptions/${encodeURIComponent(id)}`));
  }

  async cancelSubscription(id: string, atCycleEnd: boolean) {
    return this.toSub(await this.call<RzpSubscription>('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd }));
  }

  async changePlan(id: string, plan: PaidPlanCode, when: 'now' | 'cycle_end') {
    // Razorpay refuses updates for subscriptions authorised by UPI or eMandate; the caller explains that.
    return this.toSub(await this.call<RzpSubscription>('PATCH', `/subscriptions/${encodeURIComponent(id)}`, { plan_id: this.planIds[plan], schedule_change_at: when }));
  }

  verifyCheckoutSignature({ paymentId, subscriptionId, signature }: { paymentId: string; subscriptionId: string; signature: string }) {
    // Documented formula: hmac_sha256(razorpay_payment_id + "|" + subscription_id, key_secret).
    return safeEqualHex(hmacSha256Hex(this.keySecret, `${paymentId}|${subscriptionId}`), signature);
  }

  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): BillingEvent {
    const signature = String(headers['x-razorpay-signature'] ?? '');
    const eventId = String(headers['x-razorpay-event-id'] ?? '');
    if (!signature || !safeEqualHex(hmacSha256Hex(this.webhookSecret, rawBody), signature)) {
      throw new AppError(400, 'bad_signature', 'Webhook signature is not valid.');
    }
    if (!eventId) throw new AppError(400, 'missing_event_id', 'Webhook has no event id.');
    let event: { event: string; created_at?: number; payload?: { subscription?: { entity: RzpSubscription }; payment?: { entity: { id: string; amount: number } } } };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new AppError(400, 'bad_payload', 'Webhook body is not JSON.');
    }
    if (typeof event.event !== 'string') throw new AppError(400, 'bad_payload', 'Webhook has no event name.');
    const sub = event.payload?.subscription?.entity;
    const pay = event.payload?.payment?.entity;
    return {
      eventId,
      name: event.event,
      createdAt: event.created_at ? new Date(event.created_at * 1000) : new Date(),
      subscription: sub ? this.toSub(sub) : null,
      payment: pay ? { id: pay.id, amountPaise: pay.amount } : null,
    };
  }
}
