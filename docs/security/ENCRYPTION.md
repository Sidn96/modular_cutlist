# Application-level encryption

Two layers sit on top of TLS (Caddy, HSTS). Neither replaces it.

## 1. Encrypted database columns

`apps/api/src/lib/field-crypto.ts`, AES-256-GCM, stored as `enc:v1:<keyId>:<base64url(iv|ct|tag)>`.

| Column | Why | Lookup |
| --- | --- | --- |
| `email_messages.to_address` | recipient addresses of every email sent | blind index `to_address_hash` (exact, case-insensitive) |
| `invites.email` | addresses of people who are not users yet | by invite token id, unchanged |
| `webhook_events.payload` | Razorpay event data kept for reprocessing | by event id, unchanged; stored as `{"enc": "..."}` |

- The column name is the AAD: a value moved to another column will not decrypt.
- Rows written before this change are plaintext and are still read correctly.
- The admin email search is now an exact address match (substring search is not possible on ciphertext).
- Not encrypted: `users.email` (login lookups and a unique constraint; it would need a blind-index migration), and the email inside `audit_logs.detail` for `member.invited`.

### Keys

| Variable | Content |
| --- | --- |
| `FIELD_ENCRYPTION_KEYS` | `id:base64(32 bytes)`, comma-separated. The last key encrypts, all keys decrypt. |
| `FIELD_INDEX_KEY` | base64(32 bytes), HMAC key for blind indexes. |

Required in staging and production (`loadEnv` refuses to start without them). Development and tests derive keys from `SESSION_SECRET`.
Generate them with `pnpm --filter @panelura/api keys:generate`. **Back them up with the database credentials: lose them and the columns cannot be read.**

**Turning it on for an existing database:** deploy, then `pnpm --filter @panelura/api encrypt:existing` (dry run) and `... --apply`.

**Rotation:** append a new `id:key` to `FIELD_ENCRYPTION_KEYS`, deploy, run `encrypt:existing --apply`, and remove the old key only when it reports nothing left. Do not change `FIELD_INDEX_KEY` by itself.

## 2. Encrypted API payloads

Server: `apps/api/src/lib/payload-crypto.ts`, `apps/api/src/plugins/payload-encryption.ts`. Client: `apps/web/src/lib/payload-crypto.ts`, used by `api()` in `apps/web/src/lib/api.ts`.

- The server publishes an ECDH P-256 public key at `GET /v1/crypto/payload-key`.
- On each page load the browser makes a throwaway key pair (private key non-extractable) and derives an AES-256-GCM key (ECDH, then HKDF-SHA256).
- Requests carry `x-panelura-enc: <kid>.<client public key>`. Bodies go as `application/vnd.panelura.enc+json` `{ts, iv, ct}`. JSON replies, errors included, come back the same way.
- The AAD covers direction, method, URL, status (replies) and timestamp, so a body cannot be replayed against another endpoint or used as a reply. Bodies more than 5 minutes old are refused.
- If the key rotates, the server answers `409 payload_key_changed` and the client fetches the new key and retries once.

| `PAYLOAD_ENCRYPTION` | Behaviour |
| --- | --- |
| `off` | No key endpoint data, plain JSON only. |
| `optional` (default) | Encrypted and plain clients both work. |
| `required` | `/v1` requests without encryption get `400 encryption_required`. |

Always exempt: `/v1/webhooks/*` (signed by the provider), `/v1/crypto/*`, and `/v1/exports/:id/download` (a plain browser navigation; the file itself is not encrypted by this layer). `/healthz` and `/readyz` sit outside `/v1`.

`PAYLOAD_PRIVATE_KEY` (base64 PKCS#8 P-256) is required in staging and production when the mode is not `off`, so every replica uses the same key. Development generates one per process.

**What this does and does not protect.** It keeps request and reply bodies out of anything that terminates TLS in the middle (CDN, tunnel, load balancer, logging proxy) and out of casual capture. It does not protect against XSS or a compromised browser, because the key lives in the page. It does not hide URLs, query strings or headers. It does not replace TLS. Certificate pinning is not possible in browsers and was left out on purpose.
