import type { ApiErrorBody } from '@panelura/contracts';
import { ENC_CONTENT_TYPE, ENC_HEADER, payloadSession, requestAad, resetPayloadSession, responseAad, type Envelope } from './payload-crypto';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/**
 * JSON fetch against the same-origin API. Sends the CSRF header and the session cookie.
 * When the server offers payload encryption, the body and the reply are end-to-end
 * encrypted on top of TLS (see payload-crypto.ts); callers see plain JSON either way.
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, retried = false): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const session = await payloadSession();
  // The AAD uses the path exactly as the browser sends it (percent-encoded), which is what the server sees.
  const target = new URL(path, globalThis.location?.origin ?? 'http://localhost');
  const wirePath = target.pathname + target.search;
  const headers: Record<string, string> = { 'x-panelura-csrf': '1', ...init.headers };
  let body: string | undefined;
  if (init.body !== undefined) {
    if (session) {
      const ts = Date.now();
      body = JSON.stringify(await session.seal(JSON.stringify(init.body), requestAad(method, wirePath, ts), ts));
      headers['content-type'] = ENC_CONTENT_TYPE;
    } else {
      body = JSON.stringify(init.body);
      headers['content-type'] = 'application/json';
    }
  }
  if (session) headers[ENC_HEADER] = session.header;

  let res: Response;
  try {
    res = await fetch(path, { method, credentials: 'same-origin', headers, body });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  let text = await res.text();
  if (session && text && (res.headers.get('content-type') ?? '').startsWith(ENC_CONTENT_TYPE)) {
    try {
      const envelope = JSON.parse(text) as Envelope;
      text = await session.open(envelope, responseAad(method, wirePath, res.status, envelope.ts));
    } catch {
      throw new ApiError(res.status, 'bad_encryption', 'The server reply could not be decrypted. Reload the page and try again.');
    }
  }
  const data = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const err = (data as ApiErrorBody | undefined)?.error;
    // The server rotated its key (or restarted with a new development key): fetch it again once.
    if (err?.code === 'payload_key_changed' && !retried) {
      resetPayloadSession();
      return api<T>(path, init, true);
    }
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Request failed (${res.status}).`, err?.details);
  }
  return data as T;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong.');
