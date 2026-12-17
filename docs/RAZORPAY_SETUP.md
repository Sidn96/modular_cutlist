# Razorpay setup

Panelura sells monthly subscriptions through **Razorpay Subscriptions** and the official Standard Checkout script.
This guide covers test mode and, separately, live mode. **Never put keys in git, docs, chat or the frontend build.**
Only `RAZORPAY_KEY_ID` (public) ever reaches the browser, and only through the `/v1/billing/checkout` response.

## 1. What the code expects

| Variable | Where it comes from | Notes |
|---|---|---|
| `RAZORPAY_KEY_ID` | Dashboard → Account & Settings → API Keys | `rzp_test_…` in development/staging, `rzp_live_…` only when `APP_ENV=production` |
| `RAZORPAY_KEY_SECRET` | Same screen, shown once | Server only. Used for REST calls and Checkout signature checks |
| `RAZORPAY_WEBHOOK_SECRET` | You choose it when creating the webhook | Server only. Different value for test and live |
| `RAZORPAY_PLAN_BASIC` / `_STARTER` / `_PROFESSIONAL` / `_WORKSHOP` | Plan ids (`plan_…`) | One plan per paid tier, per mode |

The API refuses to start when only some of these are set, when a live key is used outside `APP_ENV=production`,
when `APP_ENV=production` has a test key, or when `APP_ENV=staging` has a live key (`apps/api/src/config/env.ts`).
It never switches between modes by itself.

## 2. Test mode (do this first)

1. In the Razorpay Dashboard switch to **Test Mode**.
2. Generate test API keys. Put them in the API's env file on the server (`/etc/panelura/api.env`) or your local `apps/api/.env`.
3. Enable **Subscriptions** for the account (Products → Subscriptions). Razorpay also requires *Flash Checkout* to be enabled for card subscriptions; check under Account & Settings if card authentication fails.
4. Create the four plans. The prices are GST-inclusive monthly amounts in paise, defined once in `packages/contracts/src/plans.ts`:

   | Tier | Amount (paise) | Shown as |
   |---|---|---|
   | Basic | 39 900 | ₹399/month |
   | Starter | 99 900 | ₹999/month |
   | Professional | 249 900 | ₹2,499/month |
   | Workshop | 599 900 | ₹5,999/month |

   Either create them in the Dashboard (period *monthly*, interval *1*, currency INR) or run:
   ```bash
   pnpm --filter @panelura/api razorpay:plans --create
   ```
   The script prints the plan ids to copy into `RAZORPAY_PLAN_*`. Without `--create` it only **checks** the configured
   ids against the expected amount, currency and period. It refuses live keys unless you pass `--live`.
5. Create a webhook: Account & Settings → Webhooks → Add.
   - URL: `https://<your-host>/v1/webhooks/razorpay` (for local testing use a tunnel to port 4000)
   - Secret: a long random value → `RAZORPAY_WEBHOOK_SECRET`
   - Events: `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`,
     `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `subscription.updated`,
     `subscription.paused`, `subscription.resumed`
6. Restart the API. `GET /v1/admin/health` (as an operator) shows `Razorpay (test)`. The API also verifies each plan's
   amount when a checkout starts and refuses (`billing_misconfigured`) on a mismatch, so a wrong plan id cannot charge a wrong price.
7. Run a test subscription from **Billing** using one of Razorpay's published test cards (see Razorpay's
   *Test Card Details* page). Enter the card yourself in Razorpay's frame.
8. Check the outcome: the Billing page shows the plan as active, an invoice appears with GST split out, and the admin
   **Webhooks** tab shows `subscription.authenticated/activated/charged` as `processed`.
9. Optional automated check: `E2E_RAZORPAY_TEST=1 pnpm --filter @panelura/web exec playwright test` (pauses for you to
   enter the test card).

### Test-mode scenarios to rehearse before live
- Successful subscription (card) → active, invoice created once even if Razorpay retries the webhook.
- Checkout closed by the user → nothing changes; a reused checkout is offered for 30 minutes.
- Failed payment → `subscription.pending` → workspace shows *Payment failed* with a **Retry payment** link; access continues during Razorpay's retry window.
- Retries exhausted → `subscription.halted` → paid features stop; data stays; **Retry payment** recovers.
- Cancel at period end → keeps access until `current_end`; then Free.
- Upgrade → applied immediately (Razorpay prorates); downgrade → scheduled at cycle end. UPI/eMandate subscriptions cannot be changed by Razorpay; the user must cancel and resubscribe (the API reports `change_not_supported`).

## 3. Live mode (requires the account owner)

Only after test mode has passed every scenario above, and only by someone with access to the Razorpay account:

1. Complete Razorpay KYC and activation for live payments (business details, bank account, website review). This is an external approval that code cannot do.
2. In **Live Mode**, generate live keys, recreate the four plans (`--create --live` or Dashboard), and create a separate live webhook with a new secret.
3. Put the live values in the **production** env file only, with `APP_ENV=production`. Do not reuse test plan ids.
4. Make one real low-value subscription yourself, verify the invoice and webhook, then cancel it — *only with explicit authorization, since it is a real charge*.

## 4. How the integration works (for reviewers)
- `POST /v1/billing/checkout` creates the subscription on Razorpay **server-side** from the server's own plan table; the client never sends a price or plan id.
- Checkout returns `razorpay_payment_id`, `razorpay_subscription_id`, `razorpay_signature`. The server checks `HMAC_SHA256(payment_id + "|" + stored_subscription_id, key_secret)` against the subscription id **it stored**, then fetches the subscription from Razorpay before changing anything. A valid signature alone never grants a plan.
- Webhooks are verified on the raw body (`X-Razorpay-Signature`), deduplicated by `x-razorpay-event-id`, stored, processed in a transaction, and marked processed/ignored/failed. A failure returns 500 so Razorpay retries; operators can reprocess from Admin → Webhooks.
- Out-of-order delivery: events older than the last applied event are ignored; transitions are checked against a state machine (`apps/api/src/modules/billing/state.ts`); `cancelled` and `expired` are terminal.
- Card details never touch Panelura servers.

## 5. Not implemented (known gaps)
- Refunds and disputes are not synced from Razorpay; handle them in the Razorpay Dashboard and adjust manually.
- Invoices are records with a GST split and number `PL/<FY>/<seq>`, not PDF tax invoices. Confirm GST invoicing requirements (GSTIN, HSN/SAC, place of supply) with your accountant before charging customers.
