import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import { asyncRoute } from '../http/asyncRoute.js';
import { deliver, mailConfigured } from '../mail/delivery.js';
import { authEvents, currentUser, expectedPlayerMatches, issue } from './auth.js';
import { changePassword, confirmEmail, emailState, normalizeEmail, requestReset, resetPassword, sendCode, validPassword } from './emailCodes.js';

export const emailRouter = Router();
const locale = (req: Request) => req.body?.locale === 'en' ? 'en' : 'ru';
const invalid = (res: Response) => res.status(400).json({ code: 'INVALID_CODE', error: 'Код неверный или устарел. Запросите новый код.' });
const unavailable = (res: Response) => res.status(503).json({ code: 'MAIL_UNAVAILABLE', error: 'Не удалось отправить письмо. Попробуйте позже.' });
const badEmail = (res: Response) => res.status(400).json({ code: 'INVALID_EMAIL', error: 'Проверьте адрес электронной почты' });
const badPassword = (res: Response) => res.status(400).json({ code: 'INVALID_PASSWORD', error: 'Пароль от 8 символов до 72 байт' });
const stale = (res: Response) => res.status(409).json({ code: 'STALE_SESSION', error: 'Сессия изменилась. Обновите страницу.' });
const codeFrom = (req: Request) => typeof req.body?.code === 'string' && /^[0-9]{6}$/.test(req.body.code) ? req.body.code : null;

async function checkPassword(res: Response, value: unknown, hash: string | null) {
  if (!hash || typeof value !== 'string' || Buffer.byteLength(value) > 72 || !await bcrypt.compare(value, hash)) {
    res.status(403).json({ code: 'WRONG_PASSWORD', error: 'Проверьте текущий пароль' });
    return false;
  }
  return true;
}

async function owner(req: Request, res: Response) {
  const user = await currentUser(req);
  if (!user || user.isGuest || user.isBot || !user.passwordHash) {
    res.status(401).json({ error: 'Войдите в аккаунт' });
  } else if (!expectedPlayerMatches(req, user.id)) {
    stale(res);
  } else {
    return user;
  }
}

emailRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});

emailRouter.get('/email', asyncRoute(async (req, res) => {
  const user = await owner(req, res);
  if (user) res.json(await emailState(user));
}));

emailRouter.post('/email/request', asyncRoute(async (req, res) => {
  const user = await owner(req, res);
  if (!user) return;
  const email = normalizeEmail(req.body?.email);
  if (!email) return badEmail(res);
  // A resend is restricted to the same unexpired challenge, account and address.
  const resend = req.body?.resend === true;
  if (!resend && !await checkPassword(res, req.body?.password, user.passwordHash)) return;
  const status = await sendCode(user, email, 'verify', locale(req), resend);
  if (status === 'expired') return res.status(409).json({ code: 'REQUEST_EXPIRED', error: 'Срок запроса истёк. Введите почту и пароль ещё раз.' });
  if (status === 'unchanged') return res.status(400).json({ code: 'UNCHANGED', error: 'Укажите новый адрес почты.' });
  if (status === 'limited') return res.status(429).json({ error: 'Слишком много запросов. Попробуйте позже.' });
  if (status !== 'sent') return unavailable(res);
  res.json({ ok: true });
}));

emailRouter.post('/email/verify', asyncRoute(async (req, res) => {
  const user = await owner(req, res);
  if (!user) return;
  const email = normalizeEmail(req.body?.email);
  const code = codeFrom(req);
  if (!code || !email) return invalid(res);
  const result = await confirmEmail(user, email, code);
  if (result === 'invalid') return invalid(res);
  if (result === 'taken') return res.status(409).json({ code: 'EMAIL_TAKEN', error: 'Почта уже привязана к другому аккаунту.' });
  void deliver(email, { kind: 'email-verified', locale: locale(req) });
  res.json(await emailState(user));
}));

emailRouter.post('/password/change', asyncRoute(async (req, res) => {
  const user = await owner(req, res);
  if (!user) return;
  const { currentPassword, newPassword } = req.body ?? {};
  if (!validPassword(newPassword)) return badPassword(res);
  if (!await checkPassword(res, currentPassword, user.passwordHash)) return;
  if (newPassword === currentPassword) {
    return res.status(400).json({ code: 'SAME_PASSWORD', error: 'Новый пароль должен отличаться от текущего.' });
  }

  const updated = await changePassword(user, newPassword);
  if (!updated) return stale(res);
  issue(res, updated.id, updated.username, updated.sessionVersion);
  authEvents.emit('changed', updated.id);
  if (updated.accountEmail) {
    void deliver(updated.accountEmail.email, { kind: 'password-changed', changedAt: new Date(), locale: locale(req) });
  }
  res.json({ ok: true });
}));

emailRouter.post('/password/request', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) return badEmail(res);
  if (!mailConfigured()) return unavailable(res);
  // Neither response nor response time should reveal whether an account exists.
  res.status(202).json({ ok: true });
  void requestReset(email, locale(req)).catch(() => console.warn('[mail] Recovery request failed'));
});

emailRouter.post('/password/reset', asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = codeFrom(req);
  if (!email || !code) return invalid(res);
  const password = req.body?.password;
  if (!validPassword(password)) return badPassword(res);
  const id = await resetPassword(email, code, password);
  if (!id) return invalid(res);
  authEvents.emit('changed', id);
  void deliver(email, { kind: 'password-changed', changedAt: new Date(), locale: locale(req) });
  res.json({ ok: true });
}));
