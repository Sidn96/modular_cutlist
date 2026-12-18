import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError } from '../lib/errors.js';
import {
  ENC_CONTENT_TYPE, ENC_HEADER, PAYLOAD_ALG, PayloadKeyError, loadPayloadCipher, requestAad, responseAad, type Envelope,
} from '../lib/payload-crypto.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Session key derived from x-panelura-enc; responses to this request are encrypted with it. */
    payloadKey: Buffer | null;
    /** True when the body arrived encrypted. */
    payloadEncrypted: boolean;
  }
}

/**
 * Paths that never need encryption: signed provider webhooks, the key endpoint itself,
 * and file downloads (opened as plain browser navigations, which cannot add headers).
 */
const EXEMPT = [/^\/v1\/webhooks\//, /^\/v1\/crypto\//, /^\/v1\/exports\/[^/]+\/download(\?|$)/];
const isProtected = (url: string) => url.startsWith('/v1/') && !EXEMPT.some((re) => re.test(url));

const toAppError = (err: unknown) =>
  err instanceof PayloadKeyError
    ? new AppError(err.code === 'payload_key_changed' ? 409 : 400, err.code, err.message)
    : err;

/** Register on the root instance before the routes. See lib/payload-crypto.ts for the protocol. */
export function installPayloadEncryption(app: FastifyInstance, ctx: AppContext) {
  const mode = ctx.env.PAYLOAD_ENCRYPTION;
  const cipher = mode === 'off' ? null : loadPayloadCipher(ctx.env);

  app.decorateRequest('payloadKey', null);
  app.decorateRequest('payloadEncrypted', false);

  app.get('/v1/crypto/payload-key', { schema: { tags: ['crypto'] } }, async (_req, reply) => {
    reply.header('cache-control', 'no-cache');
    return cipher ? { mode, alg: PAYLOAD_ALG, kid: cipher.kid, publicKey: cipher.publicKey } : { mode };
  });

  if (!cipher) return;

  app.addHook('onRequest', async (req) => {
    const header = req.headers[ENC_HEADER];
    if (typeof header === 'string' && header) {
      try {
        req.payloadKey = cipher.keyFromHeader(header);
      } catch (err) {
        throw toAppError(err);
      }
    } else if (mode === 'required' && isProtected(req.url)) {
      throw new AppError(400, 'encryption_required', 'This server only accepts encrypted requests. Reload the app.');
    }
  });

  app.addContentTypeParser(ENC_CONTENT_TYPE, { parseAs: 'string' }, (req: FastifyRequest, body: string | Buffer, done) => {
    try {
      if (!req.payloadKey) throw new AppError(400, 'bad_encryption', `Encrypted bodies need the ${ENC_HEADER} header.`);
      let envelope: Envelope;
      try {
        envelope = JSON.parse(String(body)) as Envelope;
      } catch {
        throw new AppError(400, 'bad_encryption', 'Encrypted body is not JSON.');
      }
      const plain = cipher.open(req.payloadKey, envelope, requestAad(req.method, req.url, envelope?.ts));
      req.payloadEncrypted = true;
      done(null, plain ? JSON.parse(plain) : undefined);
    } catch (err) {
      done(toAppError(err) as Error, undefined);
    }
  });

  if (mode === 'required') {
    app.addHook('preValidation', async (req) => {
      if (req.body !== undefined && !req.payloadEncrypted && isProtected(req.url)) {
        throw new AppError(400, 'encryption_required', 'Request bodies must be encrypted.');
      }
    });
  }

  app.addHook('onSend', async (req, reply, payload) => {
    if (!req.payloadKey || typeof payload !== 'string' || payload.length === 0) return payload;
    const type = String(reply.getHeader('content-type') ?? '');
    if (!type.includes('json')) return payload;
    const ts = Date.now();
    const sealed = cipher.seal(req.payloadKey, payload, responseAad(req.method, req.url, reply.statusCode, ts), ts);
    reply.header('content-type', ENC_CONTENT_TYPE);
    reply.header('vary', 'x-panelura-enc');
    reply.header('cache-control', 'private, no-store');
    return JSON.stringify(sealed);
  });
}
