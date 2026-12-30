// Local fixtures only. No account data, database or SMTP connection.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { renderAccountEmail } from '../server/src/mail/accountEmail.js';

const samples = [
  { kind: 'verify-email', code: '048216', expiresInMinutes: 10 },
  { kind: 'reset-password', code: '751924', expiresInMinutes: 10 },
  { kind: 'email-verified' },
  { kind: 'password-changed', changedAt: new Date('2026-03-05T12:45:00Z') },
];
const directory = new URL('../dist/mail/', import.meta.url);
await mkdir(directory, { recursive: true });

const messages = [];
const images = {};
for (const sample of samples) {
  for (const locale of ['ru', 'en']) {
    const { subject, html, text, attachments: [banner] } = renderAccountEmail({ ...sample, locale });
    // Data URLs are for local viewing only. The actual message references an inline MIME part.
    const src = `cid:${banner.cid}`;
    images[src] ??= `data:${banner.contentType};base64,${await readFile(banner.path, 'base64')}`;
    const file = `${sample.kind}.${locale}`;
    await writeFile(new URL(file + '.html', directory), html.replace(src, images[src]));
    await writeFile(new URL(file + '.txt', directory), text);
    messages.push({ kind: sample.kind, locale, subject, text, html, src });
  }
}
const viewer = await readFile(new URL('preview-emails.html', import.meta.url), 'utf8');
const data = JSON.stringify({ messages, images }).replaceAll('<', '\\u003c');
const index = new URL('index.html', directory);
await writeFile(index, viewer.replace('/* messages */', () => data));
console.log(fileURLToPath(index));
