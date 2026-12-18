// Loads Razorpay Standard Checkout (https://checkout.razorpay.com/v1/checkout.js) on demand.
// The browser only ever receives the public key id; the secret stays on the server.

export interface CheckoutSuccess { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string }
interface RazorpayInstance { open(): void; on(event: 'payment.failed', cb: (r: { error?: { description?: string } }) => void): void }
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<RazorpayCtor> | null = null;

export function loadRazorpay(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Razorpay Checkout did not load.')));
    s.onerror = () => { loading = null; reject(new Error('Could not load Razorpay Checkout. Check your connection or ad blocker and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export interface CheckoutStart {
  keyId: string; subscriptionId: string; planName: string; amountPaise: number; prefill: { name: string; email: string };
}

/**
 * Opens Checkout; resolves with the handler payload, or null if the customer closed it without trying to pay.
 * A failed attempt does not settle the promise: Checkout stays open so the customer can retry, and a later
 * success must still reach the handler. The last failure is reported only if they then close Checkout.
 */
export async function openCheckout(start: CheckoutStart): Promise<CheckoutSuccess | null> {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    let lastFailure: string | null = null;
    const rzp = new Razorpay({
      key: start.keyId,
      subscription_id: start.subscriptionId,
      name: 'Panelura',
      description: `${start.planName} plan, monthly`,
      prefill: start.prefill,
      theme: { color: '#7865FF' },
      handler: (r: CheckoutSuccess) => resolve(r),
      modal: { ondismiss: () => (lastFailure ? reject(new Error(lastFailure)) : resolve(null)), confirm_close: true },
    });
    rzp.on('payment.failed', (r) => { lastFailure = r.error?.description ?? 'The payment failed. You have not been charged.'; });
    rzp.open();
  });
}
