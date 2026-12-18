import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EmailSendError, resendMailer } from '../src/lib/email.js';
import { templates } from '../src/lib/email-templates.js';
import { verifySvix } from '../src/modules/email/routes.js';
import { loadEnv } from '../src/config/env.js';
import { COLUMNS, fieldCipher } from '../src/lib/field-crypto.js';
import { Client, makeApp, tokenFrom, type TestApp } from './helpers.js';

let t: TestApp;
const WHSEC = `whsec_${Buffer.from('resend-test-signing-key-0123456789').toString('base64')}`;
beforeAll(async () => {
  t = await makeApp();
  (t.ctx.env as { RESEND_WEBHOOK_SECRET?: string }).RESEND_WEBHOOK_SECRET = WHSEC;
});
afterAll(async () => t.close());
beforeEach(() => { t.ctx.mailer.failWith = null; });

describe('verification email truthfulness', () => {
  it('reports a development-only send when no real provider is configured', async () => {
    const c = new Client(t);
    const { me } = await c.register();
    expect(me).toMatchObject({ user: { emailVerified: false }, verificationEmail: { status: 'logged', devOnly: true } });
  });

  it('still creates the account but reports failure when the provider refuses', async () => {
    t.ctx.mailer.failWith = 'Email provider refused the message (422): invalid recipient';
    const c = new Client(t);
    const { me } = await c.register();
    expect((me as unknown as { verificationEmail: { status: string } }).verificationEmail.status).toBe('failed');
    const row = await t.admin.emailMessage.findFirstOrThrow({ where: { userId: me.user.id } });
    expect(row).toMatchObject({ status: 'failed', template: 'verify_email' });
    expect(row.error).toContain('invalid recipient');
    // After a failure the user may retry at once.
    t.ctx.mailer.failWith = null;
    const res = await c.post('/v1/auth/resend-verification');
    expect(res.statusCode).toBe(200);
    expect(res.json().verificationEmail.status).toBe('logged');
  });

  it('rate-limits resends, invalidates older links, and makes links single-use', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const first = tokenFrom(t, email);
    expect((await c.post('/v1/auth/resend-verification')).statusCode).toBe(429);
    await t.admin.emailMessage.updateMany({ where: { toAddressHash: fieldCipher(t.ctx.env).blindIndex(email, COLUMNS.emailTo) }, data: { createdAt: new Date(Date.now() - 120_000) } });
    expect((await c.post('/v1/auth/resend-verification')).statusCode).toBe(200);
    const second = tokenFrom(t, email);
    expect(second).not.toBe(first);
    expect((await c.post('/v1/auth/verify-email', { token: first })).json().error.code).toBe('invalid_token');
    expect((await c.post('/v1/auth/verify-email', { token: second })).statusCode).toBe(204);
    expect((await c.post('/v1/auth/verify-email', { token: second })).json().error.code).toBe('invalid_token');
    const me = (await c.get('/v1/me')).json();
    expect(me.user.emailVerified).toBe(true);
    expect(me.verificationEmail).toBeNull();
    expect(t.ctx.mailer.sent!.some((m) => m.to === email && m.subject === 'Welcome to Panelura')).toBe(true);
    expect((await c.post('/v1/auth/resend-verification')).statusCode).toBe(409);
  });

  it('distinguishes expired links from invalid ones', async () => {
    const c = new Client(t);
    const { email, me } = await c.register();
    const token = tokenFrom(t, email);
    await t.admin.userToken.updateMany({ where: { userId: me.user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await c.post('/v1/auth/verify-email', { token })).json().error.code).toBe('token_expired');
  });

  it('lets only one of two simultaneous uses of a link succeed', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const token = tokenFrom(t, email);
    const results = await Promise.all([0, 1, 2].map(() => c.post('/v1/auth/verify-email', { token })));
    expect(results.filter((r) => r.statusCode === 204)).toHaveLength(1);
  });

  it('changes the password and signs out other sessions', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const other = new Client(t);
    await other.post('/v1/auth/login', { email, password: 'correct horse battery' });
    expect((await c.post('/v1/auth/change-password', { currentPassword: 'wrong', newPassword: 'another long pass' })).statusCode).toBe(400);
    expect((await c.post('/v1/auth/change-password', { currentPassword: 'correct horse battery', newPassword: 'another long pass' })).statusCode).toBe(204);
    expect((await c.get('/v1/me')).statusCode).toBe(200);
    expect((await other.get('/v1/me')).statusCode).toBe(401);
    expect((await new Client(t).post('/v1/auth/login', { email, password: 'another long pass' })).statusCode).toBe(204);
  });
});

describe('Resend driver', () => {
  const mail = { to: 'a@example.com', subject: 's', text: 't' };
  it('returns the provider message id', async () => {
    let sent: { url: string; body: Record<string, unknown>; auth: string } | null = null;
    const m = resendMailer('re_test_key', 'Panelura <x@panelura.test>', (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)), auth: String((init.headers as Record<string, string>).authorization) };
      return new Response(JSON.stringify({ id: 'msg_123' }), { status: 200 });
    }) as unknown as typeof fetch);
    expect(await m.send(mail)).toEqual({ messageId: 'msg_123' });
    expect(sent).toMatchObject({ url: 'https://api.resend.com/emails', auth: 'Bearer re_test_key', body: { from: 'Panelura <x@panelura.test>', to: ['a@example.com'] } });
  });
  it('classifies a 422 rejection as permanent and a 503 or network error as retryable', async () => {
    const respond = (status: number) => resendMailer('k', 'f', (async () => new Response('{"message":"x"}', { status })) as unknown as typeof fetch);
    await expect(respond(422).send(mail)).rejects.toMatchObject({ permanent: true });
    await expect(respond(503).send(mail)).rejects.toMatchObject({ permanent: false });
    const down = resendMailer('k', 'f', (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch);
    await expect(down.send(mail)).rejects.toBeInstanceOf(EmailSendError);
  });
});

describe('templates', () => {
  it('escape user-supplied text in HTML and include a plain-text link', () => {
    const r = templates.verify_email({ name: '<script>x</script>', url: 'https://app.panelura.test/verify-email?token=abc' });
    expect(r.html).not.toContain('<script>');
    expect(r.html).toContain('&lt;script&gt;');
    expect(r.text).toContain('https://app.panelura.test/verify-email?token=abc');
  });
});

function signed(body: string, id = `msg_${Math.random()}`, ts = Math.floor(Date.now() / 1000)) {
  const key = Buffer.from(WHSEC.slice(6), 'base64');
  const sig = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}`, 'content-type': 'application/json' };
}

describe('Resend delivery webhooks', () => {
  it('verifies Svix signatures and rejects stale or forged ones', () => {
    const body = '{"type":"email.delivered"}';
    expect(() => verifySvix(WHSEC, signed(body, 'id1'), body)).not.toThrow();
    expect(() => verifySvix(WHSEC, signed(body, 'id1'), body + ' ')).toThrow();
    expect(() => verifySvix(WHSEC, signed(body, 'id1', Math.floor(Date.now() / 1000) - 3600), body)).toThrow();
  });

  it('moves delivery state forward only and ignores duplicates', async () => {
    const row = await t.admin.emailMessage.create({ data: { toAddress: 'x@example.com', template: 'verify_email', provider: 'resend', providerMessageId: 'msg_flow', status: 'accepted' } });
    const send = (type: string, id?: string) => {
      const body = JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: 'msg_flow' } });
      return t.app.inject({ method: 'POST', url: '/v1/webhooks/email/resend', payload: body, headers: signed(body, id) });
    };
    expect((await send('email.delivered', 'svix_1')).json().outcome).toBe('processed');
    expect((await send('email.delivered', 'svix_1')).json().outcome).toBe('duplicate');
    expect((await send('email.sent')).json().outcome).toBe('ignored');
    expect((await t.admin.emailMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('delivered');
    await send('email.bounced');
    expect((await t.admin.emailMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('bounced');
  });
});

const prodCrypto = {
  FIELD_ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  FIELD_INDEX_KEY: randomBytes(32).toString('base64'),
  PAYLOAD_PRIVATE_KEY: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
};

describe('environment safety', () => {
  const base = { APP_ORIGIN: 'https://app.panelura.test', DATABASE_URL: 'postgres://x', SESSION_SECRET: 'x'.repeat(40) };
  const rzp = { RAZORPAY_KEY_ID: 'rzp_test_a', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w', RAZORPAY_PLAN_BASIC: 'p1', RAZORPAY_PLAN_STARTER: 'p2', RAZORPAY_PLAN_PROFESSIONAL: 'p3', RAZORPAY_PLAN_WORKSHOP: 'p4' };
  const prod = { ...base, NODE_ENV: 'production', STORAGE_DRIVER: 's3', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', EMAIL_DRIVER: 'resend', RESEND_API_KEY: 're_x', ...prodCrypto };
  it('refuses development mail and missing or test billing in production', () => {
    expect(() => loadEnv({ ...prod, ...rzp, RAZORPAY_KEY_ID: 'rzp_live_a', EMAIL_DRIVER: 'log' })).toThrow(/EMAIL_DRIVER/);
    expect(() => loadEnv({ ...prod })).toThrow(/Razorpay/);
    expect(() => loadEnv({ ...prod, ...rzp })).toThrow(/live Razorpay key/);
    expect(loadEnv({ ...prod, ...rzp, RAZORPAY_KEY_ID: 'rzp_live_a' }).APP_ENV).toBe('production');
    expect(loadEnv({ ...prod, ...rzp, APP_ENV: 'staging' }).APP_ENV).toBe('staging');
  });
  it('refuses live keys outside production and partial billing config', () => {
    expect(() => loadEnv({ ...base, ...rzp, RAZORPAY_KEY_ID: 'rzp_live_a' })).toThrow(/Live Razorpay keys/);
    expect(() => loadEnv({ ...base, RAZORPAY_KEY_ID: 'rzp_test_a' })).toThrow(/partly configured/);
  });
});
