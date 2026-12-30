import { ApiError } from '../api/rest';

export function emailError(error: unknown, en: boolean): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return en ? 'Too many attempts. Try again later.' : 'Слишком много попыток. Попробуйте позже.';
    if (!en) return error.message;
    if (error.status === 401) return 'Sign in again.';
    switch (error.code) {
      case 'INVALID_CODE': return 'This code is incorrect or expired. Try again or request a new one.';
      case 'EMAIL_TAKEN': return 'This address is already linked to another account.';
      case 'REQUEST_EXPIRED': return 'Verification expired. Enter your email and password again.';
      case 'UNCHANGED': return 'Enter a different address.';
      case 'WRONG_PASSWORD': return 'Check your current password.';
      case 'SAME_PASSWORD': return 'Choose a password different from your current one.';
      case 'STALE_SESSION': return 'Your session changed. Refresh the page.';
      case 'MAIL_UNAVAILABLE': return 'Could not send an email. Please try again later.';
      case 'INVALID_PASSWORD': return 'Use at least 8 characters and no more than 72 bytes.';
      case 'INVALID_EMAIL': return 'Check your email address.';
    }
  }
  return en ? 'Could not complete the request. Try again.' : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}
