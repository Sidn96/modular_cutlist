/**
 * Client half of encrypted API payloads (server: apps/api/src/lib/payload-crypto.ts).
 *
 * One ephemeral ECDH P-256 key pair per page load; its private key is non-extractable.
 * The shared AES-256-GCM key comes from ECDH -> HKDF-SHA256 with salt = client point | server point.
 */

export const ENC_CONTENT_TYPE = 'application/vnd.panelura.enc+json';
export const ENC_HEADER = 'x-panelura-enc';
const KEY_URL = '/v1/crypto/payload-key';
const INFO = new TextEncoder().encode('panelura-payload-v1');

export interface Envelope { ts: number; iv: string; ct: string }

export interface PayloadSession {
  /** Value for the x-panelura-enc header. */
  header: string;
  /** `aad` must be built with the same `ts`. */
  seal(plaintext: string, aad: string, ts: number): Promise<Envelope>;
  open(envelope: Envelope, aad: string): Promise<string>;
}

export const requestAad = (method: string, url: string, ts: number) => `req:${method.toUpperCase()}:${url}:${ts}`;
export const responseAad = (method: string, url: string, status: number, ts: number) => `res:${method.toUpperCase()}:${url}:${status}:${ts}`;

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Build a session from the server's published key. Exported for tests. */
export async function createSession(server: { kid: string; publicKey: string }, subtle: SubtleCrypto = crypto.subtle): Promise<PayloadSession> {
  const serverRaw = fromB64url(server.publicKey);
  const serverKey = await subtle.importKey('raw', serverRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const clientRaw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
  const shared = await subtle.deriveBits({ name: 'ECDH', public: serverKey }, pair.privateKey, 256);
  const hkdf = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array(clientRaw.length + serverRaw.length);
  salt.set(clientRaw);
  salt.set(serverRaw, clientRaw.length);
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: INFO }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

  return {
    header: `${server.kid}.${b64url(clientRaw)}`,
    async seal(plaintext, aad, ts) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(plaintext));
      return { ts, iv: b64url(iv), ct: b64url(new Uint8Array(ct)) };
    },
    async open(envelope, aad) {
      const pt = await subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(envelope.iv), additionalData: new TextEncoder().encode(aad) }, key, fromB64url(envelope.ct));
      return new TextDecoder().decode(pt);
    },
  };
}

let pending: Promise<{ session: PayloadSession | null; final: boolean }> | null = null;

/**
 * The page's session, or null when the server has encryption off or this browser cannot
 * do it (WebCrypto needs a secure context: https or localhost). Never throws: if the key
 * cannot be fetched, requests go out unencrypted and a server in `required` mode refuses them.
 */
export function payloadSession(): Promise<PayloadSession | null> {
  pending ??= (async () => {
    if (typeof crypto === 'undefined' || !crypto.subtle) return { session: null, final: true };
    try {
      const res = await fetch(KEY_URL, { credentials: 'same-origin' });
      if (!res.ok) return { session: null, final: false };
      const info = (await res.json()) as { mode: string; kid?: string; publicKey?: string };
      if (info.mode === 'off' || !info.kid || !info.publicKey) return { session: null, final: true };
      return { session: await createSession({ kid: info.kid, publicKey: info.publicKey }), final: true };
    } catch {
      return { session: null, final: false };
    }
  })();
  const p = pending;
  return p.then((r) => {
    // A failed attempt (network, server error) is retried on the next request instead of sticking.
    if (!r.final && pending === p) pending = null;
    return r.session;
  });
}

/** Forget the session (the server key rotated); the next request fetches it again. */
export function resetPayloadSession() {
  pending = null;
}
