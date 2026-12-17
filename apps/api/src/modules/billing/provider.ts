import type { PaidPlanCode } from '@panelura/contracts';
import type { Env } from '../../config/env.js';
import { RazorpayProvider } from './razorpay.js';

/** Provider subscription statuses (Razorpay names). */
export type ProviderSubStatus = 'created' | 'authenticated' | 'active' | 'pending' | 'halted' | 'paused' | 'cancelled' | 'completed' | 'expired';

export interface ProviderSubscription {
  id: string;
  planId: string;
  /** Internal plan for planId, or null when the id is not one of ours. */
  plan: PaidPlanCode | null;
  status: ProviderSubStatus;
  currentEnd: Date | null;
  /** Hosted page where the customer can authorise / update payment. */
  shortUrl: string | null;
  notes: Record<string, string>;
}

/** A verified provider event, normalised. */
export interface BillingEvent {
  eventId: string;
  /** Provider event name, e.g. subscription.charged. */
  name: string;
  /** Provider time of the event (for ordering). */
  createdAt: Date;
  subscription: ProviderSubscription | null;
  payment: { id: string; amountPaise: number } | null;
}

export interface ProviderPlan {
  id: string;
  amountPaise: number;
  currency: string;
  period: string;
  interval: number;
}

export interface PaymentProvider {
  readonly name: string;
  /** Public key id for Checkout. Never the secret. */
  readonly keyId: string;
  readonly mode: 'test' | 'live';
  planIdFor(plan: PaidPlanCode): string;
  fetchPlan(planId: string): Promise<ProviderPlan>;
  createSubscription(input: { orgId: string; checkoutId: string; plan: PaidPlanCode }): Promise<ProviderSubscription>;
  fetchSubscription(id: string): Promise<ProviderSubscription>;
  cancelSubscription(id: string, atCycleEnd: boolean): Promise<ProviderSubscription>;
  changePlan(id: string, plan: PaidPlanCode, when: 'now' | 'cycle_end'): Promise<ProviderSubscription>;
  /** Checkout handler signature check. */
  verifyCheckoutSignature(input: { paymentId: string; subscriptionId: string; signature: string }): boolean;
  /** Throws AppError(400) if the signature is not valid. */
  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): BillingEvent;
}

export function createPaymentProvider(env: Env): PaymentProvider | null {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) return null;
  // loadEnv guarantees all plan ids are present when the keys are.
  return new RazorpayProvider(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET, {
    basic: env.RAZORPAY_PLAN_BASIC!,
    starter: env.RAZORPAY_PLAN_STARTER!,
    professional: env.RAZORPAY_PLAN_PROFESSIONAL!,
    workshop: env.RAZORPAY_PLAN_WORKSHOP!,
  });
}
