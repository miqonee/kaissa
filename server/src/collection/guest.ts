import type { GuestPreview } from 'shared';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { MIN_RESIGN_PLIES, qualifiesForPiece, type Match } from './rules.js';

type Candidate = Pick<Match, 'id' | 'mode' | 'status' | 'ratingKind' | 'reason' | 'endedByResign'> & {
  endedAt: Date;
  plies: number;
};

// Scope move reads to each candidate using GameMove's gameId index. Only
// resignations need a count, and it can stop at the qualifying threshold.
async function firstEligibleGame(userId: number) {
  const games = await prisma.$queryRaw<Candidate[]>`
    SELECT g.id, g.mode, g.status, g."ratingKind", g.reason, g."endedByResign", g."endedAt",
      CASE WHEN g."endedByResign" OR g.reason = 'resign' THEN (
        SELECT count(*)::int FROM (
          SELECT 1 FROM "GameMove" m WHERE m."gameId" = g.id LIMIT ${MIN_RESIGN_PLIES}
        ) plies
      ) ELSE 0 END AS plies
    FROM "GameParticipant" p JOIN "Game" g ON g.id = p."gameId"
    WHERE p."userId" = ${userId} AND g.status = 'finished' AND g."endedAt" IS NOT NULL
      AND EXISTS (SELECT 1 FROM "GameMove" m WHERE m."gameId" = g.id AND m."userId" = p."userId")
    ORDER BY g."endedAt", g.id`;
  return games.find((game) => qualifiesForPiece(game, game.plies, true));
}

// HTTP and rematch requests may arrive while game:end is still scheduling
// offers. Only the background recording waits, never the start of the rematch.
const preparing = new Map<number, Promise<GuestPreview>>();

export function prepareGuestOffer(userId: number) {
  const work = readOrCreate(userId).finally(() => {
    if (preparing.get(userId) === work) preparing.delete(userId);
  });
  preparing.set(userId, work);
  return work;
}

export function guestPreview(userId: number) {
  return preparing.get(userId) ?? readOrCreate(userId);
}

export async function recordGuestRematch(gameId: number, participants: number[]) {
  const rematchedAt = new Date();
  await Promise.allSettled(participants.map((id) => preparing.get(id)));
  await prisma.guestOffer.updateMany({
    where: { userId: { in: participants }, gameId, rematchedAt: null },
    data: { rematchedAt },
  });
}

// Guests have no grants. Claim keeps the id and replays the verified archive.
async function readOrCreate(userId: number): Promise<GuestPreview> {
  let offer = await prisma.guestOffer.findUnique({ where: { userId } });
  if (!offer) {
    const game = await firstEligibleGame(userId);
    if (!game) return null;
    const showPiece = Math.random() * 100 < env.guestPiecePercent;
    // Serialize the short insert against a simultaneous claim in another tab.
    offer = await prisma.$transaction(async (tx) => {
      const guest = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "User"
        WHERE id=${userId} AND "isGuest" AND NOT "isBot" FOR UPDATE`;
      if (!guest.length) return null;
      return tx.guestOffer.upsert({
        where: { userId },
        update: {},
        create: { userId, gameId: game.id, finishedAt: game.endedAt, showPiece },
      });
    });
  }
  if (!offer?.showPiece || offer.claimedAt || offer.dismissedAt) return null;
  return { userId, gameId: offer.gameId };
}
