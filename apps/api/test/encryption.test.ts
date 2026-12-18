import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLUMNS, createFieldCipher, fieldCipher, isEncrypted, parseKeyRing } from '../src/lib/field-crypto.js';
import { ENC_CONTENT_TYPE, ENC_HEADER } from '../src/lib/payload-crypto.js';
import { Client, makeApp, setPlan, uniqueEmail, type TestApp } from './helpers.js';

// The real browser client, so the test proves both halves speak the same protocol.
// (Imported by a computed path so the API's tsc does not type-check web code.)
const webClientPath = new URL('../../web/src/lib/payload-crypto.ts', import.meta.url).href;
type WebClient = {
  createSession(server: { kid: string; publicKey: string }): Promise<{
    header: string;
    seal(plaintext: string, aad: string, ts: number): Promise<{ ts: number; iv: string; ct: string }>;
    open(e: { ts: number; iv: string; ct: string }, aad: string): Promise<string>;
  }>;
  requestAad(m: string, u: string, ts: number): string;
  responseAad(m: string, u: string, s: number, ts: number): string;
};
const web = (await import(webClientPath)) as WebClient;

const key = () => randomBytes(32);

describe('field encryption', () => {
  const ring = new Map([['a', key()]]);
  const fc = createFieldCipher(ring, key());

  it('round-trips and never stores the plaintext', () => {
    const stored = fc.encrypt('dana@example.com', COLUMNS.emailTo);
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain('dana');
    expect(stored).not.toBe(fc.encrypt('dana@example.com', COLUMNS.emailTo)); // random IV
    expect(fc.decrypt(stored, COLUMNS.emailTo)).toBe('dana@example.com');
  });

  it('binds ciphertext to its column and detects tampering', () => {
    const stored = fc.encrypt('x@example.com', COLUMNS.emailTo);
    expect(() => fc.decrypt(stored, COLUMNS.inviteEmail)).toThrow();
    const tampered = stored.slice(0, -2) + (stored.endsWith('A') ? 'BB' : 'AA');
    expect(() => fc.decrypt(tampered, COLUMNS.emailTo)).toThrow();
  });

  it('passes legacy plaintext through and decrypts after a key rotation', () => {
    expect(fc.decrypt('old@example.com', COLUMNS.emailTo)).toBe('old@example.com');
    const old = fc.encrypt('rotate@example.com', COLUMNS.emailTo);
    const rotated = createFieldCipher(new Map([...ring, ['b', key()]]), key());
    expect(rotated.activeKeyId).toBe('b');
    expect(rotated.decrypt(old, COLUMNS.emailTo)).toBe('rotate@example.com');
    expect(rotated.encrypt('n', COLUMNS.emailTo)).toMatch(/^enc:v1:b:/);
    expect(() => createFieldCipher(new Map([['c', key()]]), key()).decrypt(old, COLUMNS.emailTo)).toThrow(/No decryption key "a"/);
  });

  it('encrypts JSON and reads legacy JSON', () => {
    const value = { name: 'subscription.charged', n: 1 };
    const stored = fc.encryptJson(value, COLUMNS.webhookPayload);
    expect(JSON.stringify(stored)).not.toContain('charged');
    expect(fc.decryptJson(stored, COLUMNS.webhookPayload)).toEqual(value);
    expect(fc.decryptJson(value, COLUMNS.webhookPayload)).toEqual(value);
  });

  it('makes blind indexes case-insensitive and column-specific', () => {
    expect(fc.blindIndex(' A@Example.com ', COLUMNS.emailTo)).toBe(fc.blindIndex('a@example.com', COLUMNS.emailTo));
    expect(fc.blindIndex('a@example.com', COLUMNS.emailTo)).not.toBe(fc.blindIndex('a@example.com', COLUMNS.inviteEmail));
  });

  it('validates key rings', () => {
    expect(() => parseKeyRing('k1:short')).toThrow(/32 bytes/);
    expect(() => parseKeyRing(`k1:${key().toString('base64')},k1:${key().toString('base64')}`)).toThrow(/twice/);
    expect(parseKeyRing(`k1:${key().toString('base64')}, k2:${key().toString('base64')}`).size).toBe(2);
  });
});

describe('encrypted columns in the database', () => {
  let t: TestApp;
  beforeAll(async () => { t = await makeApp(); });
  afterAll(async () => t.close());

  it('stores invite and email recipients encrypted and serves them decrypted', async () => {
    const owner = new Client(t);
    const { me } = await owner.register();
    await setPlan(t, me.org.id, 'workshop');
    const invitee = uniqueEmail('enc-invite');
    expect((await owner.post('/v1/org/invites', { email: invitee, role: 'designer' })).statusCode).toBe(201);

    const invite = await t.admin.invite.findFirstOrThrow({ where: { acceptedAt: null }, orderBy: { expiresAt: 'desc' } });
    expect(isEncrypted(invite.email)).toBe(true);
    const fc = fieldCipher(t.ctx.env);
    const msg = await t.admin.emailMessage.findFirstOrThrow({ where: { toAddressHash: fc.blindIndex(invitee, COLUMNS.emailTo) } });
    expect(isEncrypted(msg.toAddress)).toBe(true);
    expect(msg.toAddress).not.toContain('enc-invite');

    const members = (await owner.get('/v1/org/members')).json();
    expect(members.invites.map((i: { email: string }) => i.email)).toContain(invitee);
  });
});

describe('payload encryption', () => {
  let t: TestApp;
  beforeAll(async () => { t = await makeApp(); });
  afterAll(async () => t.close());

  const session = async () => web.createSession((await t.app.inject({ method: 'GET', url: '/v1/crypto/payload-key' })).json());

  async function encrypted(s: Awaited<ReturnType<typeof session>>, method: string, url: string, body?: unknown, cookie = '') {
    const ts = Date.now();
    const res = await t.app.inject({
      method: method as 'GET', url,
      headers: {
        'x-panelura-csrf': '1', [ENC_HEADER]: s.header, cookie,
        ...(body === undefined ? {} : { 'content-type': ENC_CONTENT_TYPE }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(await s.seal(JSON.stringify(body), web.requestAad(method, url, ts), ts)) }),
    });
    expect(res.headers['content-type']).toContain(ENC_CONTENT_TYPE);
    const envelope = res.json();
    const plain = await s.open(envelope, web.responseAad(method, url, res.statusCode, envelope.ts));
    return { res, raw: res.body, data: JSON.parse(plain) };
  }

  it('publishes the server key', async () => {
    const info = (await t.app.inject({ method: 'GET', url: '/v1/crypto/payload-key' })).json();
    expect(info).toMatchObject({ mode: 'optional', alg: 'ECDH-P256+HKDF-SHA256+A256GCM' });
    expect(Buffer.from(info.publicKey, 'base64url')).toHaveLength(65);
  });

  it('accepts encrypted bodies and encrypts replies, including errors', async () => {
    const s = await session();
    const email = uniqueEmail('enc-payload');
    const reg = await encrypted(s, 'POST', '/v1/auth/register', { email, password: 'correct horse battery', name: 'Enc', workspaceName: 'Enc Co' });
    expect(reg.res.statusCode).toBeLessThan(300);
    expect(reg.raw).not.toContain(email);
    const set = reg.res.headers['set-cookie'];
    const cookie = (Array.isArray(set) ? set : [String(set)]).find((c) => c.startsWith('sid='))!.split(';')[0]!;
    const me = await encrypted(s, 'GET', '/v1/me', undefined, cookie);
    expect(me.data.user.email).toBe(email);
    expect(me.raw).not.toContain(email);

    const bad = await encrypted(s, 'POST', '/v1/auth/login', { email, password: 'wrong password!!' });
    expect(bad.res.statusCode).toBe(401);
    expect(bad.data.error.code).toBeTruthy();
  });

  it('rejects a body replayed against another endpoint, a stale key and garbage', async () => {
    const s = await session();
    const ts = Date.now();
    const sealed = await s.seal(JSON.stringify({ email: 'a@b.co', password: 'x' }), web.requestAad('POST', '/v1/auth/login', ts), ts);
    const replay = await t.app.inject({ method: 'POST', url: '/v1/auth/register', headers: { 'x-panelura-csrf': '1', [ENC_HEADER]: s.header, 'content-type': ENC_CONTENT_TYPE }, payload: JSON.stringify(sealed) });
    expect(replay.statusCode).toBe(400);
    expect(replay.headers['content-type']).toContain(ENC_CONTENT_TYPE); // errors stay encrypted

    const stale = await t.app.inject({ method: 'GET', url: '/v1/me', headers: { [ENC_HEADER]: `0000000000000000.${s.header.split('.')[1]}` } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('payload_key_changed');

    const junk = await t.app.inject({ method: 'GET', url: '/v1/me', headers: { [ENC_HEADER]: `${s.header.split('.')[0]}.AAAA` } });
    expect(junk.json().error.code).toBe('bad_encryption');
  });

  it('still serves plain JSON clients in optional mode', async () => {
    const res = await new Client(t).get('/v1/me');
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('refuses plain requests in required mode, except exempt paths', async () => {
    const strict = await makeApp(null, { PAYLOAD_ENCRYPTION: 'required' });
    try {
      const plain = await strict.app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'x-panelura-csrf': '1' }, payload: { email: 'a@b.co', password: 'x' } });
      expect(plain.json().error.code).toBe('encryption_required');
      const s = await web.createSession((await strict.app.inject({ method: 'GET', url: '/v1/crypto/payload-key' })).json());
      const headerOnly = await strict.app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'x-panelura-csrf': '1', [ENC_HEADER]: s.header }, payload: { email: 'a@b.co', password: 'x' } });
      expect(headerOnly.statusCode).toBe(400);
      expect((await strict.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    } finally {
      await strict.close();
    }
  });
});
