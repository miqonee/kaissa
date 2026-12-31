import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EMAIL_CODE_ATTEMPTS } from 'shared';
import { prisma } from '../src/prisma.js';
import { deliver, mailConfigured } from '../src/mail/delivery.js';
import { claim, guest, login, me, register } from '../src/auth/auth.js';
import { normalizeEmail, validPassword } from '../src/auth/emailCodes.js';
import { emailRouter } from '../src/auth/emailRouter.js';
import { asyncRoute } from '../src/http/asyncRoute.js';

vi.mock('../src/mail/delivery.js', () => ({
  mailConfigured: vi.fn(() => true), deliver: vi.fn(async () => true),
}));
vi.mock('../src/collection/service.js', () => ({ collect: vi.fn(async () => {}) }));

it('accepts a single address, normalizes case and excludes lists, line breaks and overlong values', () => {
  expect(normalizeEmail('  Mail+Tag@Example.COM  ')).toBe('mail+tag@example.com');
  for (const input of ['foo', null, [], {}, 'a@foo.org,b@foo.org', 'a@b.org\r\n', 'x'.repeat(65) + '@example.org']) {
    expect(normalizeEmail(input)).toBeNull();
  }
});
it('applies the same password byte limit to recovery and registration', () => {
  expect(validPassword('abcdefgh')).toBe(true);
  expect(validPassword('1234567')).toBe(false);
  expect(validPassword('я'.repeat(36))).toBe(true);
  expect(validPassword('я'.repeat(37))).toBe(false);
});

// Run against a migrated, isolated local Postgres database. SMTP stays mocked even in CI.
describe.runIf(process.env.DUOCHESS_EMAIL_INTEGRATION === '1')('account access with PostgreSQL', () => {
  const app = express();
  app.use(express.json(), cookieParser());
  app.post('/register', asyncRoute(register));
  app.post('/login', asyncRoute(login));
  app.get('/me', asyncRoute(me));
  app.post('/guest', asyncRoute(guest));
  app.post('/claim', asyncRoute(claim));
  app.use(emailRouter);
  const server = createServer(app);
  let base = '';
  const accounts: number[] = [];
  const password = 'a-test-password';
  const unique = () => 'Mail' + randomUUID().replaceAll('-', '').slice(0, 14);
  const address = () => unique().toLowerCase() + '@example.com';

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Tests require local Postgres');
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    server.close();
    if (accounts.length) await prisma.user.deleteMany({ where: { id: { in: accounts } } });
    await prisma.$disconnect();
  });

  async function call(path: string, body?: object, cookie = '', player?: number) {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', cookie, ...(player ? { 'X-DuoChess-Player': String(player) } : {}) },
    });
    const data = await res.json() as {
      user: { id: number; username: string }; verification?: string; pending: { email: string };
    };
    if (res.status === 201) accounts.push(data.user.id);
    return { status: res.status, data, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  }
  const registerPlayer = (email?: string) => call('/register', { username: unique(), password, email });
  function latest(email: string, kind: 'verify-email' | 'reset-password' = 'verify-email') {
    const mail = [...vi.mocked(deliver).mock.calls].reverse().find(([to, input]) => to === email && input.kind === kind)?.[1];
    if (!mail || !('code' in mail)) throw new Error('Expected a code');
    return mail.code;
  }
  const signin = (username: string, pass = password) => call('/login', { username, password: pass });

  it('requires username and password, but supports email-free registration and guest conversion', async () => {
    expect((await call('/register', { username: unique() })).status).toBe(400);
    expect((await call('/register', { password })).status).toBe(400);
    expect((await registerPlayer('invalid')).status).toBe(400);
    const plain = await registerPlayer(' ');
    expect(plain.status).toBe(201);
    expect(plain.data).not.toHaveProperty('verification');
    expect((await signin(plain.data.user.username)).status).toBe(200);
    const temp = await call('/guest', {});
    expect((await call('/email', undefined, temp.cookie)).status).toBe(401);
    const email = address();
    const saved = await call('/claim', { username: unique(), password, email }, temp.cookie, temp.data.user.id);
    expect(saved.data.user.id).toBe(temp.data.user.id);
    expect(saved.data.verification).toBe('sent');
    expect((await call('/email/verify', { email, code: latest(email) }, saved.cookie)).status).toBe(200);
    expect((await signin(email)).data.user.id).toBe(temp.data.user.id);
  });

  it('keeps new accounts usable on a configuration or SMTP failure', async () => {
    vi.mocked(mailConfigured).mockReturnValueOnce(false);
    expect((await registerPlayer(address())).data.verification).toBe('unavailable');
    const email = address();
    vi.mocked(deliver).mockResolvedValueOnce(false);
    const user = await registerPlayer(email);
    expect(user.status).toBe(201);
    expect(user.data.verification).toBe('unavailable');
    expect((await signin(user.data.user.username)).status).toBe(200);
    expect((await signin(email)).status).toBe(401);
    expect((await call('/email', undefined, user.cookie)).data.pending).toBeNull();
  });

  it('changes a password without mail, renewing just the requesting browser and rejecting the old password', async () => {
    const { cookie, data: { user } } = await registerPlayer();
    const other = await signin(user.username);
    const change = { currentPassword: password, newPassword: 'a-new-passphrase' };
    const calls = vi.mocked(deliver).mock.calls.length;
    vi.mocked(mailConfigured).mockReturnValue(false);
    try {
      const changed = await call('/password/change', change, cookie, user.id);
      expect(changed.status).toBe(200);
      expect(changed.data).toEqual({ ok: true });
      expect(changed.cookie).toMatch(/^kaissa_token=.+/);
      expect((await call('/me', undefined, changed.cookie)).data.user.id).toBe(user.id);
      for (const old of [cookie, other.cookie]) expect((await call('/me', undefined, old)).status).toBe(401);
      expect((await signin(user.username)).status).toBe(401);
      expect((await signin(user.username, change.newPassword)).data.user.id).toBe(user.id);
      expect(deliver).toHaveBeenCalledTimes(calls);
    } finally { vi.mocked(mailConfigured).mockReturnValue(true); }
  });

  it('requires a current owner session, matching player, correct password and a valid different password', async () => {
    const { cookie, data: { user } } = await registerPlayer();
    const path = '/password/change';
    const body = { currentPassword: password, newPassword: 'a-new-passphrase' };
    expect((await call(path, body)).status).toBe(401);
    expect((await call(path, body, (await call('/guest', {})).cookie)).status).toBe(401);
    expect((await call(path, body, cookie, user.id + 1)).status).toBe(409);
    for (const currentPassword of [undefined, 'incorrect', 'x'.repeat(73)]) {
      expect((await call(path, { ...body, currentPassword }, cookie)).status).toBe(403);
    }
    for (const newPassword of [undefined, 'short', 'я'.repeat(37), password]) {
      expect((await call(path, { ...body, newPassword }, cookie)).status).toBe(400);
    }
    expect((await call('/me', undefined, cookie)).data.user.id).toBe(user.id);
    expect((await signin(user.username)).status).toBe(200);
  });

  it('invalidates both kinds of codes and notifies only the verified address, even when delivery fails', async () => {
    const email = address(), pending = address();
    const { cookie, data: { user } } = await registerPlayer(email);
    expect((await call('/email/verify', { email, code: latest(email) }, cookie)).status).toBe(200);
    expect((await call('/email/request', { email: pending, password }, cookie)).status).toBe(200);
    await call('/password/request', { email });
    await vi.waitFor(() => expect(latest(email, 'reset-password')).toHaveLength(6));
    const body = { currentPassword: password, newPassword: 'replacement-password', locale: 'en' };
    vi.mocked(deliver).mockResolvedValueOnce(false);
    const result = await call('/password/change', body, cookie, user.id);
    expect(result.status).toBe(200);
    expect(deliver).toHaveBeenLastCalledWith(email, { kind: 'password-changed', changedAt: expect.any(Date), locale: 'en' });
    expect(await prisma.emailCode.count({ where: { userId: user.id } })).toBe(0);
    expect((await call('/email/verify', { email: pending, code: latest(pending) }, result.cookie)).status).toBe(400);
    expect((await call('/password/reset', { email, code: latest(email, 'reset-password'), password })).status).toBe(400);
    expect((await signin(email, body.newPassword)).status).toBe(200);
  });

  it('allows just one concurrent change with the same session and current password', async () => {
    const { cookie, data: { user } } = await registerPlayer();
    const changes = ['first-password', 'second-password'];
    const results = await Promise.all(changes.map(newPassword =>
      call('/password/change', { currentPassword: password, newPassword }, cookie, user.id)));
    const winner = results.findIndex(r => r.status === 200);
    expect(winner).toBeGreaterThanOrEqual(0);
    expect([401, 409]).toContain(results[1 - winner].status);
    expect((await call('/me', undefined, results[winner].cookie)).data.user.id).toBe(user.id);
    expect((await signin(user.username, changes[winner])).status).toBe(200);
  });

  it('keeps email private, binds once, and invalidates every session after a one-use reset', async () => {
    const email = address();
    const { cookie, data } = await registerPlayer(email.toUpperCase());
    expect(JSON.stringify(data)).not.toContain(email);
    expect((await signin(email)).status).toBe(401);
    expect((await call('/email', undefined, cookie, data.user.id + 1)).status).toBe(409);
    expect((await call('/email', undefined, cookie)).data.pending.email).toBe(email);
    const code = latest(email);
    expect((await call('/password/reset', { email, code, password })).status).toBe(400);
    const verify = () => call('/email/verify', { email, code }, cookie);
    expect((await Promise.all([verify(), verify()])).map(r => r.status).sort()).toEqual([200, 400]);
    const second = await signin(email.toUpperCase());
    expect(second.data.user.id).toBe(data.user.id);
    expect(JSON.stringify(second.data)).not.toContain(email);
    const known = await call('/password/request', { email });
    const unknown = await call('/password/request', { email: address() });
    expect(known).toEqual(unknown);
    expect(known.status).toBe(202);
    await vi.waitFor(() => expect(latest(email, 'reset-password')).toHaveLength(6));
    const resetCode = latest(email, 'reset-password');
    const body = { email, password: 'a-different-password', code: resetCode };
    expect((await call('/password/reset', { ...body, password: 'short' })).status).toBe(400);
    const reset = () => call('/password/reset', body);
    expect((await Promise.all([reset(), reset()])).map(r => r.status).sort()).toEqual([200, 400]);
    for (const session of [cookie, second.cookie]) expect((await call('/me', undefined, session)).status).toBe(401);
    expect((await signin(email)).status).toBe(401);
    expect((await signin(email, body.password)).status).toBe(200);
    expect((await signin(data.user.username, body.password)).status).toBe(200);
    expect(deliver).toHaveBeenCalledWith(email, expect.objectContaining({ kind: 'password-changed' }));
  });

  it('requires the password to change email, preserves the old binding until verified and cancels outstanding resets', async () => {
    const old = address(), email = address();
    const { cookie } = await registerPlayer(old);
    expect((await call('/email/verify', { email: old, code: latest(old) }, cookie)).status).toBe(200);
    expect((await call('/email/request', { email, password: 'incorrect' }, cookie)).status).toBe(403);
    expect((await call('/email/request', { email, resend: true }, cookie)).status).toBe(409);
    expect((await call('/email/request', { email, password }, cookie)).status).toBe(200);
    expect((await signin(old)).status).toBe(200);
    expect((await signin(email)).status).toBe(401);
    await call('/password/request', { email: old });
    await vi.waitFor(() => expect(latest(old, 'reset-password')).toHaveLength(6));
    expect((await call('/email/verify', { email, code: latest(email) }, cookie)).status).toBe(200);
    expect((await signin(old)).status).toBe(401);
    expect((await signin(email)).status).toBe(200);
    expect((await call('/password/reset', { email: old, password, code: latest(old, 'reset-password') })).status).toBe(400);
  });

  it('never transfers an address to a second account, even after proof of access', async () => {
    const email = address();
    const first = await registerPlayer(email);
    const proof = () => ({ email, code: latest(email) });
    expect((await call('/email/verify', proof(), first.cookie)).status).toBe(200);
    await prisma.emailSend.updateMany({
      where: { userId: first.data.user.id }, data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const second = await registerPlayer(email.toUpperCase());
    expect((await call('/email/verify', proof(), second.cookie)).status).toBe(409);
    expect((await signin(email)).data.user.id).toBe(first.data.user.id);
  });

  it('limits concurrent guesses and resends, replaces the code and rejects expired codes', async () => {
    const email = address();
    const { cookie, data } = await registerPlayer(email);
    const userId = data.user.id;
    const valid = latest(email);
    const wrong = valid === '000000' ? '000001' : '000000';
    const guess = (code: string) => call('/email/verify', { email, code }, cookie);
    const resend = () => call('/email/request', { email, resend: true }, cookie);
    expect((await resend()).status).toBe(429);
    await Promise.all(Array.from({ length: EMAIL_CODE_ATTEMPTS + 2 }, () => guess(wrong)));
    const entry = await prisma.emailCode.findFirstOrThrow({ where: { userId } });
    expect(entry.attempts).toBe(EMAIL_CODE_ATTEMPTS);
    expect(entry.digest).not.toBe(valid);
    expect((await guess(valid)).status).toBe(400);
    await prisma.emailSend.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 61_000) } });
    expect((await Promise.all([resend(), resend()])).map(r => r.status).sort()).toEqual([200, 429]);
    const current = latest(email);
    if (current !== valid) expect((await guess(valid)).status).toBe(400);
    await prisma.emailCode.updateMany({ where: { userId }, data: { expiresAt: new Date(0) } });
    expect((await guess(current)).status).toBe(400);
    expect((await resend()).status).toBe(409);
  });
});
