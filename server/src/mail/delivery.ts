import { X509Certificate } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { renderAccountEmail, type AccountEmail } from './accountEmail.js';

export function createMailTransport() {
  const {
    MADDY_SMTP_HOST: host = 'duochess-smtp',
    MADDY_SMTP_PORT: port = '2525',
    MADDY_SMTP_USER: user = 'noreply@duochess.ru',
    MADDY_SMTP_PASSWORD: pass,
    MADDY_TLS_CERT_B64: certificate,
    MADDY_TLS_SERVERNAME: servername = 'mail.duochess.ru',
  } = process.env;
  if (!host || !user || !pass || !certificate || !servername || !Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Invalid Maddy configuration');
  }
  const ca = new X509Certificate(Buffer.from(certificate, 'base64')).toString();
  return createTransport({
    host, port: Number(port), secure: false, requireTLS: true,
    auth: { user, pass },
    tls: { ca, servername, rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    connectionTimeout: 3000, greetingTimeout: 3000, socketTimeout: 5000, dnsTimeout: 3000,
    disableUrlAccess: true,
  });
}

let smtp: ReturnType<typeof createMailTransport> | undefined;
export function mailConfigured() {
  try {
    smtp ??= createMailTransport();
    return true;
  } catch {
    return false;
  }
}

// Never log recipient addresses, SMTP responses, message bodies or credentials.
export async function deliver(email: string, input: AccountEmail): Promise<boolean> {
  let deadline: NodeJS.Timeout | undefined;
  try {
    smtp ??= createMailTransport();
    return await Promise.race([
      smtp.sendMail({ ...renderAccountEmail(input), to: email }).then(result => result.accepted.length === 1),
      new Promise<false>(resolve => { deadline = setTimeout(() => resolve(false), 8000); }),
    ]);
  } catch {
    console.warn('[mail] Delivery failed', input.kind);
    return false;
  } finally {
    clearTimeout(deadline);
  }
}
