import type { GuestPreview } from 'shared';
import { env } from '../env.js';
import { prisma } from '../prisma.js';
import { qualifiesForPiece } from './rules.js';

// Only a guest's own completed games are candidates. Fetch move counts, never FENs or private opponents.
async function firstEligibleGame(userId: number) {
  const take = 12;
  for (let skip = 0; ; skip += take) {
    const games = await prisma.gameParticipant.findMany({
      take,
      skip,
      where: { userId, game: { status: 'finished', endedAt: { not: null } } },
      orderBy: [{ game: { endedAt: 'asc' } }, { gameId: 'asc' }],
      select: {
        game: {
          select: {
            id: true,
            mode: true,
            status: true,
            endedAt: true,
            reason: true,
            ratingKind: true,
            _count: { select: { moves: true } },
            moves: { where: { userId }, take: 1, select: { id: true } },
          },
        },
      },
    });
    const eligible = games.find(({ game }) =>
      qualifiesForPiece(game, game._count.moves, game.moves.length > 0),
    );
    if (eligible || games.length < take) return eligible?.game.id;
  }
}

// Count an actual start from this game's rematch lobby, never a click or an unrelated game.
export async function recordGuestRematch(gameId: number, participants: number[]) {
  await prisma.guestOffer.updateMany({
    where: { userId: { in: participants }, gameId, rematchedAt: null },
    data: { rematchedAt: new Date() },
  });
}

// No PlayerCollection or PieceGrant is created for guests. A claim keeps the
// existing user id and the regular collection reconciler replays the archive.
export async function guestPreview(userId: number): Promise<GuestPreview> {
  let offer = await prisma.guestOffer.findUnique({ where: { userId } });
  if (!offer) {
    const gameId = await firstEligibleGame(userId);
    if (!gameId) return null;
    const showPiece = Math.random() * 100 < env.guestPiecePercent;
    // Serialize the short insert against a simultaneous claim in another tab.
    offer = await prisma.$transaction(async (tx) => {
      const guest = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM "User"
        WHERE id=${userId} AND "isGuest" AND NOT "isBot" FOR UPDATE`;
      if (!guest.length) return null;
      return tx.guestOffer.upsert({ where: { userId }, update: {}, create: { userId, gameId, showPiece } });
    });
  }
  if (!offer?.showPiece || offer.claimedAt || offer.dismissedAt) return null;
  return { userId, gameId: offer.gameId };
}
