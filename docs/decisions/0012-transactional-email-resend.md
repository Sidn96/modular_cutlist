# 0012 — Resend for transactional email, truthful delivery states

**Status:** accepted.

## Context
The product previously told users "we sent you a link" even when no email provider was configured. Users need to know
what really happened, and operators need to see failures.

## Decision
- A provider-neutral `Mailer` with drivers `resend` (HTTP API + Svix-signed delivery webhooks), `smtp`, and dev/test-only
  `log`/`memory`. Production refuses the dev drivers.
- Every send is recorded in `email_messages` (no body, no token) with a status that only moves forward:
  logged → accepted → delivered/delayed/bounced/complained, or failed.
- The UI wording is derived from that status, never assumed.

## Consequences
- Delivery events need the Resend webhook configured; with SMTP the status stops at *accepted*.
- Templates are plain TypeScript (no template engine, no runtime AI).
