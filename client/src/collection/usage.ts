import type { CollectionEvent } from 'shared';
import { accountApi } from '../api/rest';
import { collectionHeaders } from '../utils/analytics';

const pending = new Set<string>();
const confirmed = new Set<string>();

function known(key: string) {
  if (confirmed.has(key) || pending.has(key)) return true;
  try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
}

function remember(key: string) {
  confirmed.add(key);
  try { sessionStorage.setItem(key, '1'); } catch { /* Memory still covers this document. */ }
}

/** First-party counts work independently of the optional Metrica session. */
export async function trackUsage(playerId: number, input: CollectionEvent) {
  const scope = 'duochess.usage.' + playerId + '.' + (input.event === 'collection_open'
    ? new Date().toISOString().slice(0, 10)
    : input.year + '.' + input.deck);
  const open = scope + '.year_open';
  const key = scope + '.' + input.event + (input.event === 'year_open' && input.multiple ? '.multi' : '');
  if (known(key)) return;
  pending.add(key);
  try {
    await accountApi(playerId, { headers: collectionHeaders(), keepalive: true })
      .post('/api/collection/usage', input);
    remember(key);
    if (input.event !== 'collection_open') {
      // The server also saves the opening when a last/share arrives first.
      remember(open);
      if (input.multiple) remember(open + '.multi');
    }
  } catch {
    // Retry on a subsequent visit. Never block the dialog or display an error.
  } finally {
    pending.delete(key);
  }
}
