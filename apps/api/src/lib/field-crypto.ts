import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { Env } from '../config/env.js';

/**
 * Application-level encryption of sensitive database columns (AES-256-GCM).
 *
 * Stored form: `enc:v1:<keyId>:<base64url(iv | ciphertext | tag)>`.
 * - The column name is bound as additional authenticated data, so a value copied
 *   into another column (or another row type) fails to decrypt.
 * - Several keys may be configured; the last one encrypts, every one decrypts, so
 *   keys rotate without a big-bang migration.
 * - Values written before encryption was enabled (no `enc:` prefix) are returned as-is.
 *
 * Columns that must be looked up by value also store a blind index: an HMAC of the
 * normalised value under a separate key that never rotates with the encryption keys.
 */

const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface FieldCipher {
  encrypt(value: string, column: string): string;
  decrypt(stored: string, column: string): string;
  encryptJson(value: unknown, column: string): { enc: string };
  decryptJson<T>(stored: unknown, column: string): T;
  /** Deterministic lookup hash of a value (case-folded and trimmed). */
  blindIndex(value: string, column: string): string;
  readonly activeKeyId: string;
}

export const isEncrypted = (v: unknown): v is string => typeof v === 'string' && v.startsWith(PREFIX);

/** Parse `id:base64,id:base64`. Exported for env validation. */
export function parseKeyRing(spec: string): Map<string, Buffer> {
  const ring = new Map<string, Buffer>();
  for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    const id = idx > 0 ? part.slice(0, idx) : '';
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(id)) throw new Error(`key id "${id}" must be 1-16 letters, digits, _ or -`);
    const key = Buffer.from(part.slice(idx + 1), 'base64');
    if (key.length !== 32) throw new Error(`key "${id}" must be 32 bytes, base64-encoded (got ${key.length})`);
    if (ring.has(id)) throw new Error(`key id "${id}" appears twice`);
    ring.set(id, key);
  }
  if (ring.size === 0) throw new Error('no keys given');
  return ring;
}

const derive = (secret: string, info: string) => Buffer.from(hkdfSync('sha256', secret, 'panelura-dev-keys', info, 32));

export function createFieldCipher(keys: Map<string, Buffer>, indexKey: Buffer): FieldCipher {
  const ids = [...keys.keys()];
  const activeKeyId = ids[ids.length - 1]!;
  const active = keys.get(activeKeyId)!;

  const encrypt = (value: string, column: string): string => {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', active, iv);
    cipher.setAAD(Buffer.from(column));
    const ct = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return `${PREFIX}${activeKeyId}:${Buffer.concat([iv, ct, cipher.getAuthTag()]).toString('base64url')}`;
  };

  const decrypt = (stored: string, column: string): string => {
    if (!isEncrypted(stored)) return stored; // legacy plaintext row
    const rest = stored.slice(PREFIX.length);
    const sep = rest.indexOf(':');
    const keyId = rest.slice(0, sep);
    const key = keys.get(keyId);
    if (!key) throw new Error(`No decryption key "${keyId}" for ${column}`);
    const raw = Buffer.from(rest.slice(sep + 1), 'base64url');
    if (raw.length < IV_BYTES + TAG_BYTES) throw new Error(`Corrupt encrypted value in ${column}`);
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(column));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString('utf8');
  };

  return {
    activeKeyId,
    encrypt,
    decrypt,
    encryptJson: (value, column) => ({ enc: encrypt(JSON.stringify(value), column) }),
    decryptJson: <T>(stored: unknown, column: string): T => {
      const enc = stored && typeof stored === 'object' && 'enc' in stored ? (stored as { enc: unknown }).enc : undefined;
      return (isEncrypted(enc) ? JSON.parse(decrypt(enc, column)) : stored) as T; // legacy plaintext JSON
    },
    blindIndex: (value, column) => createHmac('sha256', indexKey).update(`${column}\0${value.trim().toLowerCase()}`).digest('hex'),
  };
}

const cache = new WeakMap<Env, FieldCipher>();

/**
 * The cipher for this environment. Production and staging must set
 * FIELD_ENCRYPTION_KEYS and FIELD_INDEX_KEY (enforced in loadEnv); development and
 * tests derive stable keys from SESSION_SECRET so no setup is needed.
 */
export function fieldCipher(env: Env): FieldCipher {
  let c = cache.get(env);
  if (!c) {
    const keys = env.FIELD_ENCRYPTION_KEYS ? parseKeyRing(env.FIELD_ENCRYPTION_KEYS) : new Map([['dev', derive(env.SESSION_SECRET, 'field-encryption')]]);
    const indexKey = env.FIELD_INDEX_KEY ? Buffer.from(env.FIELD_INDEX_KEY, 'base64') : derive(env.SESSION_SECRET, 'field-index');
    c = createFieldCipher(keys, indexKey);
    cache.set(env, c);
  }
  return c;
}

/** Column names used as AAD and blind-index domains. Never rename one: old rows would stop decrypting. */
export const COLUMNS = {
  emailTo: 'email_messages.to_address',
  inviteEmail: 'invites.email',
  webhookPayload: 'webhook_events.payload',
} as const;
