# Email setup

Panelura sends verification, password reset, invitation, welcome and billing emails. Two real drivers exist:
**Resend** (recommended, has delivery events) and **SMTP** (any provider, no delivery events). `log` and `memory`
are for development and tests and are refused when `NODE_ENV=production`.

## What the product promises
- The UI never says an email was sent unless a send was actually attempted. The banner and profile page show the real
  state from the `email_messages` table: *not configured (dev)*, *could not send*, *accepted by the provider*,
  *delivered to the mail server*, *bounced/complained*.
- "Accepted" means the provider took the message. "Delivered" means the recipient's mail server accepted it. **Neither
  proves it reached the inbox** — spam filtering happens after that.
- Bodies, tokens and verification URLs are never stored or logged; `email_messages` keeps recipient, template, provider id and status only.

## Resend (recommended)
1. Create a Resend account and add the sending subdomain `mail.panelura.com`. Use the subdomain, not `panelura.com`: the root domain's MX records belong to Cloudflare Email Routing (`hello@`/`support@` forwarding), and a separate subdomain keeps the two from clashing.
2. Add the DNS records Resend shows (below), wait until the domain is **Verified**.
3. Create an API key with *sending access* for that domain only.
4. Create a webhook in Resend → Webhooks: URL `https://<host>/v1/webhooks/email/resend`, events
   `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`. Copy the signing secret (`whsec_…`).
5. Set in the API env file (never in git):
   ```
   EMAIL_DRIVER=resend
   RESEND_API_KEY=<from Resend>
   RESEND_WEBHOOK_SECRET=<whsec_… from Resend>
   EMAIL_FROM=Panelura <no-reply@mail.panelura.com>
   ```
6. Restart and register a test account with an address you control (Gmail and Outlook). Check: the email arrives, links
   work, the admin **Email log** moves from `accepted` to `delivered`. Check the Gmail "Show original" view for
   `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.

## SMTP (alternative)
`EMAIL_DRIVER=smtp`, `SMTP_URL=smtps://user:pass@smtp.provider.com:465`. Status stops at `accepted`; bounces are not tracked.

## DNS for deliverability
Exact values come from your provider's dashboard; do not copy example values.

| Record | Purpose | Typical form |
|---|---|---|
| SPF (TXT on the sending subdomain or bounce domain) | Authorises the provider's servers | `v=spf1 include:<provider> ~all` |
| DKIM (TXT/CNAME, provider-given selector) | Signs messages | `<selector>._domainkey` → provider key |
| DMARC (TXT `_dmarc.panelura.com`) | Policy and reports | start with `v=DMARC1; p=none; rua=mailto:hello@panelura.com`, move to `p=quarantine` once reports are clean |
| MX / return-path (if the provider asks) | Bounce handling | provider-given |

Use a subdomain for transactional mail so marketing mail (if any) cannot hurt it. Keep `EMAIL_FROM` on the verified domain.

## Operational checks
- Admin → **Email log** shows failures; Admin overview shows failed emails in the last 24 h.
- A user whose last send failed can request a new link immediately; otherwise resend has a 60-second cooldown.
- Verification links expire after 72 hours and password reset links after 1 hour; each is single-use, and sending a new one invalidates older unused links.
