import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderAccountEmail } from '../src/mail/accountEmail.js';

const code = '004271';
const changedAt = new Date('2026-03-05T23:04:00-03:00');

for (const locale of ['ru', 'en'] as const) {
  describe(`account email in ${locale}`, () => {
    const home = locale === 'ru' ? 'https://duochess.ru/' : 'https://duochess.ru/?lang=en';

    it.each(['verify-email', 'reset-password'] as const)('keeps the %s code intact in both bodies only', (kind) => {
      const mail = renderAccountEmail({ kind, locale, code, expiresInMinutes: 10 });
      const label = kind === 'verify-email'
        ? (locale === 'ru' ? 'Код подтверждения' : 'Verification code')
        : (locale === 'ru' ? 'Код для сброса пароля' : 'Password reset code');
      expect(mail.subject).not.toContain(code);
      expect(mail.html.slice(0, mail.html.indexOf('<h1'))).not.toContain(code);
      expect(mail.text.split('\n').slice(0, 2)).toEqual([label, code]);
      const visible = mail.html.slice(mail.html.indexOf('<body')).replace(/<[^>]*>|&\w+;/g, ' ').replace(/\s+/g, ' ');
      expect(visible).toContain(`${label} ${code} `);
      expect(visible.match(/\d+/)?.[0]).toBe(code);
      expect(mail.html).toMatch(new RegExp(`<div class="dc-number"[^>]*user-select:all[^>]*>${code}</div>`));
      for (const body of [mail.html, mail.text]) {
        expect(body).toContain(locale === 'ru' ? '«Вставить»' : '“Paste”');
        expect(body.split(code)).toHaveLength(2);
        expect(body).toContain(locale === 'ru' ? '10 минут' : '10 minutes');
        expect(body).toContain(locale === 'ru' ? 'Никому не сообщайте код' : 'Never share this code');
      }
    });

    it('uses the right language, a real inline image and only links to the club', () => {
      const messages = [
        renderAccountEmail({ kind: 'verify-email', locale, code, expiresInMinutes: 1 }),
        renderAccountEmail({ kind: 'reset-password', locale, code, expiresInMinutes: 2 }),
        renderAccountEmail({ kind: 'password-changed', locale, changedAt }),
        renderAccountEmail({ kind: 'email-verified', locale }),
      ];
      expect(new Set(messages.map((mail) => mail.subject)).size).toBe(4);
      for (const mail of messages) {
        expect(mail.from).toBe('DuoChess <noreply@duochess.ru>');
        expect(mail.html).toContain(`lang="${locale}"`);
        expect(mail.html).not.toMatch(/<(script|form|iframe)\b|data:|url\(/i);
        const links = [...mail.html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
        expect(new Set(links)).toEqual(new Set([home]));
        expect(mail.text).toContain(home);
        expect(mail.attachments).toHaveLength(1);
        const [banner] = mail.attachments;
        expect(banner.contentDisposition).toBe('inline');
        expect(mail.html).toContain(`src="cid:${banner.cid}"`);
        const bytes = readFileSync(banner.path);
        expect(bytes.readUInt16BE()).toBe(0xffd8);
        // Keep room for transfer encoding and MIME headers under Maddy's 256 KiB cap.
        expect(bytes.length + Buffer.byteLength(mail.html + mail.text)).toBeLessThan(128 * 1024);
      }
    });

    it('reports the actual change time in UTC and has no code in either notification', () => {
      const changed = renderAccountEmail({ kind: 'password-changed', locale, changedAt });
      expect(changed.html).toContain('02:04 UTC');
      expect(changed.text).toContain('02:04 UTC');
      const verified = renderAccountEmail({ kind: 'email-verified', locale });
      for (const notification of [verified, changed]) {
        expect(notification.text).not.toMatch(/\b\d{6}\b/);
        expect(notification.html).not.toContain('class="dc-number"');
      }
    });
  });
}

it.each([[1, '1 минуту'], [2, '2 минуты'], [11, '11 минут'], [21, '21 минуту']] as const)(
  'uses Russian by default and inflects a lifetime of %i', (expiresInMinutes, label) => {
    const mail = renderAccountEmail({ kind: 'verify-email', code, expiresInMinutes });
    expect(mail.text).toContain(`Код действует ${label}`);
  },
);

it('rejects invalid codes, lifetimes and timestamps before rendering', () => {
  for (const bad of ['12345', '1234567', '1 2345', '<img/>', '012345\r\n']) {
    expect(() => renderAccountEmail({ kind: 'verify-email', code: bad, expiresInMinutes: 10 })).toThrow();
  }
  for (const expiresInMinutes of [0, -1, 0.5, NaN, Infinity]) {
    expect(() => renderAccountEmail({ kind: 'reset-password', code, expiresInMinutes })).toThrow();
  }
  expect(() => renderAccountEmail({ kind: 'password-changed', changedAt: new Date(NaN) })).toThrow();
});
