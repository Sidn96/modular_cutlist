import { hmacSha256Hex, safeEqualHex } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { BillingEvent, PaidPlan, PaymentProvider } from './provider.js';

const API = 'https://api.razorpay.com/v1';

interface RzpSubscription {
  id: string;
  plan_id: string;
  current_end?: number | null;
  notes?: Record<string, string>;
  short_url?: string;
}

/**
 * Razorpay Subscriptions over its REST API. Not yet exercised against a live
 * Razorpay account: see docs/PROJECT_STATUS.md.
 */
export class RazorpayProvider implements PaymentProvider {
  readonly name = 'razorpay';
  private readonly planByRzpId: Map<string, PaidPlan>;

  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    private readonly planIds: Record<PaidPlan, string>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.planByRzpId = new Map(Object.entries(planIds).map(([plan, id]) => [id, plan as PaidPlan]));
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${API}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new AppError(502, 'payment_provider_error', `Payment provider error (${res.status}).`, text.slice(0, 500));
    }
    return (await res.json()) as T;
  }

  async createSubscription({ orgId, plan }: { orgId: string; plan: PaidPlan; email: string }) {
    const sub = await this.call<RzpSubscription>('POST', '/subscriptions', {
      plan_id: this.planIds[plan],
      total_count: 120, // monthly for up to 10 years; customer can cancel any time
      customer_notify: 1,
      notes: { org_id: orgId, plan },
    });
    if (!sub.short_url) throw new AppError(502, 'payment_provider_error', 'Payment provider did not return a checkout link.');
    return { subscriptionId: sub.id, checkoutUrl: sub.short_url };
  }

  async cancelSubscription(subscriptionId: string, atPeriodEnd: boolean) {
    await this.call('POST', `/subscriptions/${subscriptionId}/cancel`, { cancel_at_cycle_end: atPeriodEnd ? 1 : 0 });
  }

  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): BillingEvent {
    const signature = String(headers['x-razorpay-signature'] ?? '');
    const eventId = String(headers['x-razorpay-event-id'] ?? '');
    if (!signature || !safeEqualHex(hmacSha256Hex(this.webhookSecret, rawBody), signature)) {
      throw new AppError(400, 'bad_signature', 'Webhook signature is not valid.');
    }
    if (!eventId) throw new AppError(400, 'missing_event_id', 'Webhook has no event id.');

    const event = JSON.parse(rawBody) as {
      event: string;
      payload: { subscription?: { entity: RzpSubscription }; payment?: { entity: { id: string; amount: number } } };
    };
    const sub = event.payload.subscription?.entity;
    if (!sub) return { kind: 'ignored', eventId };
    const base = {
      eventId,
      subscriptionId: sub.id,
      orgId: sub.notes?.org_id ?? null,
      plan: this.planByRzpId.get(sub.plan_id) ?? null,
      periodEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
    };
    const pay = event.payload.payment?.entity;
    switch (event.event) {
      case 'subscription.activated':
        return { kind: 'activated', ...base, payment: null };
      case 'subscription.charged':
        return { kind: 'charged', ...base, payment: pay ? { id: pay.id, amountPaise: pay.amount } : null };
      case 'subscription.pending':
        return { kind: 'past_due', ...base, payment: null };
      case 'subscription.halted':
        return { kind: 'halted', ...base, payment: null };
      case 'subscription.cancelled':
      case 'subscription.completed':
        return { kind: 'cancelled', ...base, payment: null };
      default:
        return { kind: 'ignored', eventId };
    }
  }
}
