import { fileURLToPath } from 'node:url';
import { renderHtml, type EmailContent } from './layout.js';

export type AccountEmail = { locale?: 'ru' | 'en' } & (
  | { kind: 'verify-email' | 'reset-password'; code: string; expiresInMinutes: number }
  | { kind: 'email-verified' }
  | { kind: 'password-changed'; changedAt: Date }
);

const banner = {
  filename: 'duochess.jpg',
  contentType: 'image/jpeg',
  contentDisposition: 'inline' as const,
  cid: 'club-header-v1@duochess.ru',
  path: fileURLToPath(new URL('../../assets/duochess-mail.jpg', import.meta.url)),
};

function contentFor(input: AccountEmail): EmailContent {
  const en = input.locale === 'en';
  switch (input.kind) {
    case 'verify-email':
    case 'reset-password': {
      const { code, expiresInMinutes } = input;
      if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) throw new TypeError('Expected six digits');
      if (!Number.isSafeInteger(expiresInMinutes) || expiresInMinutes < 1) throw new RangeError('Invalid code lifetime');

      const count = new Intl.PluralRules(en ? 'en' : 'ru').select(expiresInMinutes);
      const expiry = en
        ? `This code expires in ${expiresInMinutes} ${count === 'one' ? 'minute' : 'minutes'}`
        : `Код действует ${expiresInMinutes} ${count === 'one' ? 'минуту' : count === 'few' ? 'минуты' : 'минут'}`;
      const warning = en ? 'Never share this code with anyone.' : 'Никому не сообщайте код.';
      const verification = input.kind === 'verify-email';
      const label = verification
        ? (en ? 'Verification code' : 'Код подтверждения')
        : (en ? 'Password reset code' : 'Код для сброса пароля');
      const hint = en
        ? 'Copy the six digits and choose “Paste” on DuoChess.'
        : 'Скопируйте шесть цифр и нажмите «Вставить» на сайте.';
      const copy = verification ? {
        subject: en ? 'Your DuoChess verification code' : 'Код подтверждения почты в DuoChess',
        title: en ? 'Verify your email' : 'Подтвердите почту',
        intro: en
          ? 'Enter this one-time code on DuoChess to verify your email.'
          : 'Введите одноразовый код на сайте DuoChess, чтобы подтвердить адрес почты.',
        note: en
          ? 'If you didn’t add this address to DuoChess, you can ignore this email.'
          : 'Если вы не добавляли почту, просто удалите это письмо.',
      } : {
        subject: en ? 'Your DuoChess password reset code' : 'Код для сброса пароля в DuoChess',
        title: en ? 'Reset your password' : 'Сброс пароля',
        intro: en
          ? 'Enter this one-time code on DuoChess to set a new password.'
          : 'Введите одноразовый код на сайте DuoChess, чтобы задать новый пароль.',
        note: en
          ? 'If you didn’t request a reset, ignore this email. Your password won’t change.'
          : 'Если вы не запрашивали сброс, удалите письмо. Ваш пароль останется прежним.',
      };
      return { ...copy, preview: warning, warning, focus: { label, code, expiry, hint } };
    }
    case 'email-verified':
      return {
        subject: en ? 'Email verified on DuoChess' : 'Почта подтверждена в DuoChess',
        title: en ? 'Email verified' : 'Почта подтверждена',
        preview: en ? 'You can now use this address to recover your account.' : 'Теперь вы можете восстановить доступ по почте.',
        intro: en
          ? 'You can now use this email to sign in to DuoChess or reset your password.'
          : 'Теперь вы можете использовать этот адрес для входа в DuoChess и восстановления пароля.',
        focus: { action: en ? 'Back to DuoChess' : 'Вернуться в клуб' },
        note: en
          ? 'If you didn’t link this address, check your email account for unfamiliar sign-ins.'
          : 'Если вы не привязывали этот адрес, проверьте историю входов в почтовый ящик.',
      };
    case 'password-changed': {
      if (!(input.changedAt instanceof Date) || !Number.isFinite(input.changedAt.getTime())) {
        throw new TypeError('Expected a valid password change date');
      }
      const time = new Intl.DateTimeFormat(en ? 'en-GB' : 'ru', {
        dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC',
      }).format(input.changedAt);
      return {
        subject: en ? 'Your DuoChess password has changed' : 'Пароль в DuoChess изменён',
        title: en ? 'Password changed' : 'Пароль изменён',
        preview: en ? 'Use your new password to sign in.' : 'Используйте новый пароль для входа в аккаунт.',
        intro: en
          ? 'Use your new password the next time you sign in to DuoChess.'
          : 'При следующем входе в DuoChess используйте новый пароль.',
        focus: { detail: `${time} UTC` },
        warning: en ? 'Didn’t make this change?' : 'Пароль изменили не вы?',
        note: en
          ? 'Secure your email account first. Then go to duochess.ru and reset your DuoChess password.'
          : 'Сначала защитите почтовый ящик. Затем откройте duochess.ru и сбросьте пароль от аккаунта.',
      };
    }
  }
}

/** Produces both alternatives and the matching inline image. The caller owns delivery and code expiry. */
export function renderAccountEmail(input: AccountEmail) {
  const locale = input.locale === 'en' ? 'en' : 'ru';
  const home = locale === 'en' ? 'https://duochess.ru/?lang=en' : 'https://duochess.ru/';
  const footer = locale === 'en' ? 'This inbox isn’t monitored.' : 'На это письмо не нужно отвечать.';
  const copy = contentFor(input);
  const { focus } = copy;
  // Keep the label and uninterrupted digits together, before any other numbers.
  const body = 'code' in focus
    ? [`${focus.label}\n${focus.code}\n${focus.expiry}`, copy.intro, focus.hint]
    : [copy.title, copy.intro, 'action' in focus ? `${focus.action} — ${home}` : focus.detail];
  const text = [
    ...body, copy.warning, copy.note,
    'action' in focus ? footer : `${home}\n${footer}`,
  ].filter(Boolean).join('\n\n');

  return {
    from: 'DuoChess <noreply@duochess.ru>',
    subject: copy.subject,
    text,
    html: renderHtml(copy, { locale, home, footer, cid: banner.cid }),
    attachments: [{ ...banner }],
  };
}
