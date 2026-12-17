# 0006 — Razorpay as the first payment provider, behind an interface

Status: accepted (2026-12-16)

Target customers are Indian workshops paying in INR with UPI/cards/net-banking; Razorpay Subscriptions covers that and issues mandates. Billing code depends on a `PaymentProvider` interface; Stripe can be added later.

- No card data touches our servers (hosted checkout).
- Webhooks are verified with HMAC-SHA256 and deduplicated by event id.
- Entitlements change only from verified webhooks, never from the browser redirect.
- Prices are GST-inclusive; invoices split out 18 % GST and are numbered gap-free per Indian financial year.

**Not yet exercised against a live Razorpay account.** The integration is tested with a recorded-shape fake. See PROJECT_STATUS.md.
