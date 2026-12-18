import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STARTER_MATERIALS } from '@panelura/contracts';
import { Client, makeApp, tokenFrom, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => t.close());

describe('auth', () => {
  it('registers, creates a workspace with starter materials, and signs in', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const me = (await c.get('/v1/me')).json();
    expect(me.user.email).toBe(email);
    expect(me.role).toBe('owner');
    expect(me.plan).toBe('free');
    expect(me.user.emailVerified).toBe(false);
    expect((await c.get('/v1/materials')).json()).toHaveLength(STARTER_MATERIALS.length);
  });

  it('rejects a duplicate email', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const res = await new Client(t).post('/v1/auth/register', { name: 'B', email, password: 'another long password', workspaceName: 'B' });
    expect(res.statusCode).toBe(409);
  });

  it('rejects weak passwords and bad emails', async () => {
    const res = await new Client(t).post('/v1/auth/register', { name: 'B', email: 'not-an-email', password: 'short', workspaceName: 'B' });
    expect(res.statusCode).toBe(400);
  });

  it('logs in with the right password only, and logs out', async () => {
    const { email } = await new Client(t).register();
    const c = new Client(t);
    expect((await c.post('/v1/auth/login', { email, password: 'wrong password!!' })).statusCode).toBe(401);
    expect((await c.post('/v1/auth/login', { email: email.toUpperCase(), password: 'correct horse battery' })).statusCode).toBe(204);
    expect((await c.get('/v1/me')).statusCode).toBe(200);
    expect((await c.post('/v1/auth/logout')).statusCode).toBe(204);
    expect((await c.get('/v1/me')).statusCode).toBe(401);
  });

  it('gives the same error for unknown email and wrong password', async () => {
    const res = await new Client(t).post('/v1/auth/login', { email: 'nobody@example.com', password: 'whatever123' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('bad_credentials');
  });

  it('refuses state-changing requests without the CSRF header', async () => {
    const c = new Client(t);
    await c.register();
    const res = await t.app.inject({ method: 'POST', url: '/v1/projects', payload: { name: 'x' }, headers: { cookie: c.cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('csrf');
  });

  it('verifies email with a single-use token', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    const token = tokenFrom(t, email);
    expect((await c.post('/v1/auth/verify-email', { token })).statusCode).toBe(204);
    expect((await c.get('/v1/me')).json().user.emailVerified).toBe(true);
    expect((await c.post('/v1/auth/verify-email', { token })).statusCode).toBe(400);
  });

  it('resets a password and signs out every session', async () => {
    const c = new Client(t);
    const { email } = await c.register();
    expect((await new Client(t).post('/v1/auth/password-reset/request', { email })).statusCode).toBe(204);
    const token = tokenFrom(t, email);
    expect((await new Client(t).post('/v1/auth/password-reset/confirm', { token, password: 'a brand new password' })).statusCode).toBe(204);
    expect((await c.get('/v1/me')).statusCode).toBe(401);
    const fresh = new Client(t);
    expect((await fresh.post('/v1/auth/login', { email, password: 'a brand new password' })).statusCode).toBe(204);
  });

  it('answers a reset request for an unknown email the same way', async () => {
    expect((await new Client(t).post('/v1/auth/password-reset/request', { email: 'ghost@example.com' })).statusCode).toBe(204);
  });

  it('requires sign-in for protected routes', async () => {
    expect((await new Client(t).get('/v1/projects')).statusCode).toBe(401);
  });
});
