
import { ApiError } from '../api/rest';

// A one-time confirmation is needed only when this would release another seat.
export async function withTableAdmission<T>(en: boolean, act: (replace?: string) => Promise<T>, isCurrent: () => boolean = () => true): Promise<T | undefined> {
  try { return await act(); }
  catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'waiting' || !err.revision) throw err;
    if (!isCurrent()) return;
    const explicit = window.confirm(en
      ? 'You already have a table. Leave it and move to this table?'
      : 'У вас уже есть стол. Покинуть его и перейти за новый?');
    if (!explicit || !isCurrent()) return;
    return act(err.revision);
  }
}

export function tableError(err: unknown, en: boolean): string {
  if (!en) return err instanceof Error ? err.message : 'Не удалось открыть стол. Попробуйте ещё раз';
  if (err instanceof ApiError) {
    if (err.code === 'playing') return 'You already have a game in progress.';
    if (err.code === 'starting') return 'The match is already starting or the table has closed.';
    if (err.code === 'stale') return 'Your table changed. Try again.';
    if (err.code === 'forbidden') return 'This table is not available to your account.';
    if (err.status === 404) return 'Table not found.';
    if (err.status === 409) return 'Could not take a seat. The table may be full.';
  }
  return 'Could not open the table. Try again.';
}

