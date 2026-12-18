import { afterEach, describe, expect, it } from 'vitest';
import { openCheckout, type CheckoutSuccess } from './razorpay';

type Opts = { handler: (r: CheckoutSuccess) => void; modal: { ondismiss: () => void } };
let current: { opts: Opts; failed?: (r: { error?: { description?: string } }) => void } | null = null;

class FakeRazorpay {
  constructor(opts: Opts) { current = { opts }; }
  on(_event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void) { current!.failed = cb; }
  open() {}
}
(window as unknown as { Razorpay: unknown }).Razorpay = FakeRazorpay;

const start = { keyId: 'rzp_test_x', subscriptionId: 'sub_1', planName: 'Basic', amountPaise: 39_900, prefill: { name: 'A', email: 'a@example.com' } };
const ok: CheckoutSuccess = { razorpay_payment_id: 'pay_1', razorpay_subscription_id: 'sub_1', razorpay_signature: 'sig' };
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { current = null; });

describe('openCheckout', () => {
  it('resolves with the payment when it succeeds', async () => {
    const p = openCheckout(start);
    await tick();
    current!.opts.handler(ok);
    await expect(p).resolves.toEqual(ok);
  });

  it('still resolves when a retry succeeds after a failed attempt', async () => {
    const p = openCheckout(start);
    await tick();
    current!.failed!({ error: { description: 'Card not eligible' } });
    current!.opts.handler(ok);
    await expect(p).resolves.toEqual(ok);
  });

  it('reports the last failure if the customer closes Checkout after it', async () => {
    const p = openCheckout(start);
    await tick();
    current!.failed!({ error: { description: 'Card not eligible' } });
    current!.opts.modal.ondismiss();
    await expect(p).rejects.toThrow('Card not eligible');
  });

  it('resolves null when closed without trying to pay', async () => {
    const p = openCheckout(start);
    await tick();
    current!.opts.modal.ondismiss();
    await expect(p).resolves.toBeNull();
  });
});
