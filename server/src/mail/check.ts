import { createMailTransport } from './delivery.js';

// Run in the server container. Verify STARTTLS and SMTP authentication without sending a message.
try {
  const smtp = createMailTransport();
  await smtp.verify();
  console.log('[mail] SMTP verified');
} catch (error) {
  // Never print server responses, account names or the environment.
  const code = error instanceof Error && 'code' in error ? String(error.code) : 'CONFIGURATION';
  console.error('[mail] SMTP check failed', /^[A-Z_]{1,48}$/.test(code) ? code : 'UNKNOWN');
  process.exitCode = 1;
}
