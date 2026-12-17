# 0011 — Plans and entitlements defined in code, prices GST-inclusive

**Status:** accepted (prices need owner confirmation of GST treatment).

## Context
Five tiers (Free, Basic ₹399, Starter ₹999, Professional ₹2,499, Workshop ₹5,999) with feature and quantity limits that the
frontend must display and the backend must enforce. Limits shown to users must match limits enforced.

## Decision
- One table, `packages/contracts/src/plans.ts`, defines codes, prices (paise), entitlements and fair-use ceilings. The API
  enforces from it and the web displays from it, so they cannot drift.
- The workspace's *effective* plan is computed on the server from the subscription status (`active`/`past_due` → paid plan,
  anything else → Free). The client never sends a plan, price or entitlement.
- Displayed prices are **GST-inclusive** (18%); invoices split out the GST. The Razorpay plan amount must equal the table
  amount; the API checks this before every checkout.
- "Unlimited" projects/exports carry published fair-use ceilings (1,000 projects; 3,000 exports per month) to stop abuse
  without silent throttling.
- Downgrades and expiry never delete data. Over-limit workspaces keep everything readable and editable but cannot create
  more projects or members until under the limit.

## Consequences
- Changing a price means a code release *and* new Razorpay plans (Razorpay plan amounts are immutable).
- If the business decides prices are GST-exclusive, change `gstOfInclusive` usage and the price labels; the amounts charged would then need to be 118% of the list price.
