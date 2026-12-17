import type { PlanCode } from '@cutlist/contracts';
import type { Env } from '../../config/env.js';
import { RazorpayProvider } from './razorpay.js';

export type PaidPlan = Exclude<PlanCode, 'free'>;

/** Provider-neutral subscription events the billing module understands. */
export type BillingEvent =
  | { kind: 'activated' | 'charged'; eventId: string; subscriptionId: string; orgId: string | null; plan: PaidPlan | null; periodEnd: Date | null; payment: { id: string; amountPaise: number } | null }
  | { kind: 'past_due' | 'halted' | 'cancelled'; eventId: string; subscriptionId: string; orgId: string | null; plan: PaidPlan | null; periodEnd: Date | null; payment: null }
  | { kind: 'ignored'; eventId: string };

export interface PaymentProvider {
  readonly name: string;
  createSubscription(input: { orgId: string; plan: PaidPlan; email: string }): Promise<{ subscriptionId: string; checkoutUrl: string }>;
  cancelSubscription(subscriptionId: string, atPeriodEnd: boolean): Promise<void>;
  /** Throws if the signature is not valid. */
  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): BillingEvent;
}

export function createPaymentProvider(env: Env): PaymentProvider | null {
  const plans = { starter: env.RAZORPAY_PLAN_STARTER, professional: env.RAZORPAY_PLAN_PROFESSIONAL, workshop: env.RAZORPAY_PLAN_WORKSHOP };
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET || !plans.starter || !plans.professional || !plans.workshop) {
    return null;
  }
  return new RazorpayProvider(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET, plans as Record<PaidPlan, string>);
}
