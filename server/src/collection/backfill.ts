import { prisma } from '../prisma.js';
import { collect } from './service.js';

// Existing grants are idempotent. Only one player at a time, with the same
// per-player lock, launch cutoff and 48-game batches as a normal collection read.
export async function missingCollections(after: number, until: Date) {
  return prisma.$queryRaw<{ id: number }[]>`
    SELECT u.id FROM "User" u LEFT JOIN "PlayerCollection" c ON u.id=c."userId"
    WHERE u.id > ${after} AND NOT u."isGuest" AND NOT u."isBot" AND NOT u."isArchived"
      AND u."createdAt" < ${until}
      AND (
        ((c."userId" IS NULL OR NOT (c.progress ? 'history')) AND u.wins+u.losses+u.draws > 0)
        OR EXISTS (
          SELECT 1 FROM "GameParticipant" p JOIN "Game" g ON g.id=p."gameId"
          WHERE p."userId"=u.id AND g.status='finished' AND g."endedAt" < ${until}
            AND (c."userId" IS NULL OR NOT (c.progress ? 'history') OR NOT p."collectionCounted")
        )
      )
    ORDER BY u.id LIMIT 16`;
}

export function startCollectionBackfill() {
  const until = new Date();
  const retryDelays = [2_000, 4_000];
  let pageFailures = 0;
  let after = 0;
  let queue: { id: number }[] = [];
  async function step() {
    if (!queue.length) {
      try {
        queue = await missingCollections(after, until);
        pageFailures = 0;
      } catch (error) {
        const delay = retryDelays[pageFailures++];
        if (delay === undefined) {
          console.warn('[collection] History lookup failed repeatedly, stopping backfill', error);
          return;
        }
        setTimeout(step, delay).unref();
        return;
      }
    }
    const next = queue.shift();
    if (!next) return;
    after = next.id;
    try {
      await collect(next.id);
    } catch (error) {
      console.warn('[collection] History sync deferred until next read or restart', error);
    }
    setTimeout(step, 2000).unref();
  }
  setTimeout(step, 15000).unref();
}
