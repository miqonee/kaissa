import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { EmailCode, EmailPurpose, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { EMAIL_CODE_ATTEMPTS, EMAIL_CODE_MINUTES, EMAIL_RESEND_SECONDS, type PrivateEmail, type VerificationStatus } from 'shared';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { deliver, mailConfigured } from '../mail/delivery.js';

type Tx = Prisma.TransactionClient;
type Session = { id: number; sessionVersion: number };
type Locale = 'ru' | 'en';
type Challenge = Pick<EmailCode, 'userId' | 'purpose' | 'email' | 'sessionVersion' | 'issuedAt'>;
const HOUR = 3600_000;
const SEND_LIMIT = 5;
const address = z.string().max(254).email().refine(value => value.indexOf('@') <= 64);

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return null;
  const parsed = address.safeParse(value.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}

export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value, 'utf8') <= 72;
}

function mask(email: string) {
  return email[0] + '•••' + email.slice(email.indexOf('@'));
}

function mac(parts: unknown[]) {
  return createHmac('sha256', env.jwtSecret).update(JSON.stringify(['duochess.account-mail.v1', ...parts])).digest('hex');
}

function digest(c: Challenge, code: string) {
  return mac([c.purpose, c.userId, c.sessionVersion, c.email, c.issuedAt, code]);
}

function cooldown(issuedAt: Date) {
  return Math.max(0, EMAIL_RESEND_SECONDS - Math.floor((Date.now() - issuedAt.getTime()) / 1000));
}

export async function emailState(user: Session): Promise<PrivateEmail> {
  const [binding, pending] = await prisma.$transaction([
    prisma.accountEmail.findUnique({ where: { userId: user.id } }),
    prisma.emailCode.findFirst({ where: {
      userId: user.id, purpose: 'verify', sessionVersion: user.sessionVersion,
      expiresAt: { gt: new Date() }, attempts: { lt: EMAIL_CODE_ATTEMPTS },
    } }),
  ]);
  return {
    masked: binding ? mask(binding.email) : null,
    pending: pending ? { email: pending.email, retryAfter: cooldown(pending.issuedAt) } : null,
  };
}

// A single lock order serializes requests, guesses, successful use and changes of address.
// Logout and password changes invalidate outstanding challenges via sessionVersion.
async function lockUser(tx: Tx, user: Session) {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT id FROM "User" WHERE id = ${user.id} AND "sessionVersion" = ${user.sessionVersion}
      AND NOT ("isGuest" OR "isBot" OR "isArchived") AND "passwordHash" IS NOT NULL FOR UPDATE
  `;
  return rows.length === 1;
}

// Serialize different accounts targeting the same mailbox. No plaintext in throttle history.
async function lockAddress(tx: Tx, email: string) {
  const key = mac(['address', email]);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt.asIntN(64, BigInt('0x' + key.slice(0, 16)))})`;
  return key;
}

export async function sendCode(
  user: Session, email: string, purpose: EmailPurpose, locale: Locale, resendOnly = false,
): Promise<VerificationStatus | 'expired' | 'unchanged'> {
  if (!mailConfigured()) return 'unavailable';
  const userId = user.id;
  const code = String(randomInt(1_000_000)).padStart(6, '0');
  const reservation = await prisma.$transaction(async tx => {
    if (!await lockUser(tx, user)) return 'unavailable';
    const recipient = await lockAddress(tx, email);
    const binding = await tx.accountEmail.findUnique({ where: { userId } });
    if (purpose === 'verify' && binding?.email === email) return 'unchanged';
    if (purpose === 'reset' && binding?.email !== email) return 'unavailable';
    const where = { userId_purpose: { userId, purpose } };
    const now = new Date();
    if (resendOnly) {
      const current = await tx.emailCode.findUnique({ where });
      if (!current || current.email !== email || current.sessionVersion !== user.sessionVersion ||
          current.expiresAt <= now) return 'expired';
    }
    const recent = await tx.emailSend.findMany({
      where: { purpose, OR: [{ userId }, { recipient }], createdAt: { gt: new Date(now.getTime() - HOUR) } },
      select: { recipient: true, userId: true, createdAt: true },
    });
    const target = recent.filter(s => s.recipient === recipient);
    if (target.some(s => cooldown(s.createdAt) > 0) || target.length >= SEND_LIMIT ||
        recent.filter(s => s.userId === userId).length >= SEND_LIMIT) return 'limited';
    const entry = { userId, purpose, email, issuedAt: now, sessionVersion: user.sessionVersion };
    const data = { ...entry, attempts: 0, digest: digest(entry, code),
      expiresAt: new Date(now.getTime() + EMAIL_CODE_MINUTES * 60_000) };
    await tx.emailCode.upsert({ where, create: data, update: data });
    await tx.emailSend.create({ data: { userId, recipient, purpose, createdAt: now } });
    return data;
  });
  if (typeof reservation === 'string') return reservation;
  // Do not hold a database lock while contacting the mail server.
  const ok = await deliver(email, {
    locale, kind: purpose === 'verify' ? 'verify-email' : 'reset-password',
    code, expiresInMinutes: EMAIL_CODE_MINUTES,
  });
  if (ok) return 'sent';
  await prisma.emailCode.deleteMany({ where: { userId, purpose, digest: reservation.digest } });
  return 'unavailable';
}

export async function signupVerification(user: Session, email: string | null, locale: Locale) {
  if (!email) return {};
  try {
    const status = await sendCode(user, email, 'verify', locale);
    return { verification: status === 'sent' || status === 'limited' ? status : 'unavailable' };
  } catch {
    // Registration/claim already committed. The owner can retry in the profile.
    console.warn('[mail] Could not start verification after signup');
    return { verification: 'unavailable' as const };
  }
}

async function consume(tx: Tx, user: Session, purpose: EmailPurpose, email: string, code: string) {
  if (!await lockUser(tx, user)) return false;
  const where = { userId_purpose: { userId: user.id, purpose } };
  const entry = await tx.emailCode.findUnique({ where });
  if (!entry || entry.sessionVersion !== user.sessionVersion || entry.email !== email ||
      entry.expiresAt <= new Date() || entry.attempts >= EMAIL_CODE_ATTEMPTS) return false;
  if (!timingSafeEqual(Buffer.from(entry.digest, 'hex'), Buffer.from(digest(entry, code), 'hex'))) {
    // Return normally so the failed attempt is committed.
    await tx.emailCode.update({ where, data: { attempts: { increment: 1 } } });
    return false;
  }
  await tx.emailCode.delete({ where });
  return true;
}

export async function confirmEmail(user: Session, email: string, code: string) {
  return prisma.$transaction(async tx => {
    if (!await consume(tx, user, 'verify', email, code)) return 'invalid';
    await lockAddress(tx, email);
    // Reveal a conflict only to someone who proved access to this inbox.
    if (await tx.accountEmail.findUnique({ where: { email } })) return 'taken';
    const userId = user.id;
    await tx.accountEmail.upsert({
      where: { userId }, create: { userId, email }, update: { email, verifiedAt: new Date() },
    });
    await tx.emailCode.deleteMany({ where: { userId, purpose: 'reset' } });
    return 'verified';
  });
}

async function recoveryAccount(email: string) {
  const row = await prisma.accountEmail.findUnique({
    where: { email }, select: { user: { select: { id: true, sessionVersion: true } } },
  });
  return row?.user;
}

export async function requestReset(email: string, locale: Locale) {
  const user = await recoveryAccount(email);
  if (user) await sendCode(user, email, 'reset', locale);
}

// Both flows hold the account lock before replacing its password and revoking old credentials.
async function replacePassword(tx: Tx, id: number, passwordHash: string) {
  const updated = await tx.user.update({
    where: { id },
    data: { passwordHash, sessionVersion: { increment: 1 } },
    select: { id: true, username: true, sessionVersion: true, accountEmail: { select: { email: true } } },
  });
  await tx.emailCode.deleteMany({ where: { userId: id } });
  return updated;
}

export async function changePassword(user: Session, password: string) {
  const hash = await bcrypt.hash(password, 10);
  return prisma.$transaction(async tx => {
    // A concurrent reset, logout or password change invalidates the password check.
    if (!await lockUser(tx, user)) return null;
    return replacePassword(tx, user.id, hash);
  });
}

export async function resetPassword(email: string, code: string, password: string) {
  const user = await recoveryAccount(email);
  if (!user) return null;
  return prisma.$transaction(async tx => {
    if (!await consume(tx, user, 'reset', email, code)) return null;
    const binding = await tx.accountEmail.findUnique({ where: { userId: user.id } });
    if (binding?.email !== email) return null;
    await replacePassword(tx, user.id, await bcrypt.hash(password, 10));
    return user.id;
  });
}

export async function cleanEmailData() {
  await prisma.emailCode.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  await prisma.emailSend.deleteMany({ where: { createdAt: { lte: new Date(Date.now() - HOUR) } } });
}
