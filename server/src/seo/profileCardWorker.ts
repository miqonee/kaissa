import { parentPort } from 'node:worker_threads';
import type { ProfileCardData } from 'shared/figures';
import { renderProfileCard } from './renderProfileCard.js';

const port = parentPort!;
port.on('message', async (card: ProfileCardData) => {
  try {
    port.postMessage(await renderProfileCard(card));
  } catch {
    port.postMessage(null);
  }
});
