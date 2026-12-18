import { createCipheriv, createDecipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, type ECDH } from 'node:crypto';
import type { Env } from '../config/env.js';

/**
 * Encrypted API payloads, on top of TLS.
 *
 * The server holds a static ECDH P-256 key pair and publishes its public key at
 * GET /v1/crypto/payload-key. A client makes an ephemeral key pair, derives a shared
 * AES-256-GCM key (ECDH -> HKDF-SHA256) and sends:
 *
 *   x-panelura-enc: <server kid>.<base64url client public key (uncompressed point)>
 *   content-type:   application/vnd.panelura.enc+json
 *   body:           {"ts": <ms>, "iv": "<b64url 12 bytes>", "ct": "<b64url ciphertext|tag>"}
 *
 * The AAD binds each message to its direction, method, URL and timestamp, so a body
 * cannot be replayed against another endpoint or reused as a response. Responses to
 * a request that carried the header come back in the same envelope.
 *
 * Note: this protects bodies from TLS-terminating middleboxes, logging proxies and
 * accidental capture. It is not a substitute for TLS, and in a browser the client key
 * lives in the same page as the data, so it does not defend against XSS.
 */

export const ENC_CONTENT_TYPE = 'application/vnd.panelura.enc+json';
export const ENC_HEADER = 'x-panelura-enc';
export const PAYLOAD_ALG = 'ECDH-P256+HKDF-SHA256+A256GCM';
const INFO = Buffer.from('panelura-payload-v1');
const MAX_SKEW_MS = 5 * 60_000;
const CACHE_MAX = 10_000;

export interface Envelope {
  ts: number;
  iv: string;
  ct: string;
}

export interface PayloadCipher {
  readonly kid: string;
  /** Server public key, uncompressed point, base64url. */
  readonly publicKey: string;
  /** Derive the session key from an x-panelura-enc header. Throws PayloadKeyError. */
  keyFromHeader(header: string): Buffer;
  open(key: Buffer, envelope: unknown, aad: string, now?: number): string;
  seal(key: Buffer, plaintext: string, aad: string, now?: number): Envelope;
}

export class PayloadKeyError extends Error {
  constructor(public readonly code: 'payload_key_changed' | 'bad_encryption', message: string) {
    super(message);
  }
}

export const requestAad = (method: string, url: string, ts: number) => `req:${method.toUpperCase()}:${url}:${ts}`;
export const responseAad = (method: string, url: string, status: number, ts: number) => `res:${method.toUpperCase()}:${url}:${status}:${ts}`;

export function createPayloadCipher(ecdh: ECDH): PayloadCipher {
  const serverPub = ecdh.getPublicKey();
  const kid = createHash('sha256').update(serverPub).digest('hex').slice(0, 16);
  const cache = new Map<string, Buffer>();

  return {
    kid,
    publicKey: serverPub.toString('base64url'),

    keyFromHeader(header) {
      const dot = header.indexOf('.');
      if (dot <= 0) throw new PayloadKeyError('bad_encryption', 'Malformed encryption header.');
      if (header.slice(0, dot) !== kid) throw new PayloadKeyError('payload_key_changed', 'The server encryption key has changed. Fetch it again.');
      const epkText = header.slice(dot + 1);
      const hit = cache.get(epkText);
      if (hit) return hit;
      const epk = Buffer.from(epkText, 'base64url');
      if (epk.length !== 65 || epk[0] !== 0x04) throw new PayloadKeyError('bad_encryption', 'Client key must be an uncompressed P-256 point.');
      let shared: Buffer;
      try {
        shared = ecdh.computeSecret(epk); // throws if the point is not on the curve
      } catch {
        throw new PayloadKeyError('bad_encryption', 'Client key is not a valid P-256 point.');
      }
      const key = Buffer.from(hkdfSync('sha256', shared, Buffer.concat([epk, serverPub]), INFO, 32));
      if (cache.size >= CACHE_MAX) cache.clear();
      cache.set(epkText, key);
      return key;
    },

    open(key, envelope, aad, now = Date.now()) {
      const e = envelope as Partial<Envelope> | null;
      if (!e || typeof e.ts !== 'number' || typeof e.iv !== 'string' || typeof e.ct !== 'string') {
        throw new PayloadKeyError('bad_encryption', 'Encrypted body must be {ts, iv, ct}.');
      }
      if (Math.abs(now - e.ts) > MAX_SKEW_MS) throw new PayloadKeyError('bad_encryption', 'Encrypted body is too old. Check your device clock.');
      const iv = Buffer.from(e.iv, 'base64url');
      const raw = Buffer.from(e.ct, 'base64url');
      if (iv.length !== 12 || raw.length < 16) throw new PayloadKeyError('bad_encryption', 'Malformed encrypted body.');
      try {
        const d = createDecipheriv('aes-256-gcm', key, iv);
        d.setAAD(Buffer.from(aad));
        d.setAuthTag(raw.subarray(raw.length - 16));
        return Buffer.concat([d.update(raw.subarray(0, raw.length - 16)), d.final()]).toString('utf8');
      } catch {
        throw new PayloadKeyError('bad_encryption', 'Encrypted body could not be decrypted.');
      }
    },

    seal(key, plaintext, aad, now = Date.now()) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(Buffer.from(aad));
      const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final(), c.getAuthTag()]);
      return { ts: now, iv: iv.toString('base64url'), ct: ct.toString('base64url') };
    },
  };
}

/** Load the server key from PAYLOAD_PRIVATE_KEY (base64 PKCS#8 DER), or make a throwaway one. */
export function loadPayloadCipher(env: Env): PayloadCipher {
  const ecdh = createECDH('prime256v1');
  if (env.PAYLOAD_PRIVATE_KEY) {
    const jwk = createPrivateKey({ key: Buffer.from(env.PAYLOAD_PRIVATE_KEY, 'base64'), format: 'der', type: 'pkcs8' }).export({ format: 'jwk' });
    if (jwk.crv !== 'P-256' || !jwk.d) throw new Error('PAYLOAD_PRIVATE_KEY must be a P-256 private key');
    ecdh.setPrivateKey(Buffer.from(jwk.d, 'base64url'));
  } else {
    // Development and tests only (loadEnv requires the variable in production); one key per process.
    ecdh.generateKeys();
  }
  return createPayloadCipher(ecdh);
}
