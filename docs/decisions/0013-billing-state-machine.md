# 0013 — Subscription state machine driven by verified provider state

**Status:** accepted.

## Decision
- Local subscription status mirrors Razorpay's subscription status through a fixed mapping and an explicit transition table;
  `cancelled` and `expired` are terminal (a new checkout creates a new Razorpay subscription).
- Access changes only after the server has **fetched or received a signed webhook for** the provider subscription. The
  Checkout signature proves the browser came back from Razorpay; it does not by itself grant a plan.
- Webhooks are stored before processing, deduplicated by event id, applied in a transaction, and ignored when older than the
  last applied event. Invoices are deduplicated by payment id.
- Each checkout is a `billing_checkouts` row linking our workspace to the Razorpay subscription, so a late webhook for an
  abandoned or superseded checkout cannot change the workspace's plan.

## Consequences
- Refund and dispute events are not handled (documented gap).
- Operators can reprocess a failed webhook from the admin console; processing is idempotent.
