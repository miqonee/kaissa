import type { Prisma } from '@prisma/client';
import type { MyCollection, PublicCollection, YearReview } from 'shared';
import { prisma } from '../prisma.js';
import { annualStats, countMatch, initialProgress, levels, seasonYear, titles, type Progress } from './rules.js';

const batchSize = 48;
const select = {
  id: true,
  mode: true,
  ratingKind: true,
  result: true,
  reason: true,
  status: true,
  shuffledRank: true,
  startedAt: true,
  endedAt: true,
  noClock: true,
  baseMin: true,
  incSec: true,
  endBoardIndex: true,
  participants: {
    select: { userId: true, team: true, place: true, ratingBefore: true, user: { select: { isBot: true } } },
  },
  moves: {
    orderBy: { id: 'asc' },
    select: { boardIndex: true, userId: true, from: true, to: true, promotion: true, dropPiece: true },
  },
} satisfies Prisma.GameSelect;
const pending = (userId: number) => ({
  userId,
  collectionCounted: false,
  game: { status: { in: ['finished', 'abandoned'] } },
});
const byEnd = [
  { game: { endedAt: 'asc' } },
  { gameId: 'asc' },
] satisfies Prisma.GameParticipantOrderByWithRelationInput[];
function progress(json: Prisma.JsonValue): Progress {
  return { ...initialProgress(), ...(json as Partial<Progress>) };
}

// Settlement already commits status and moves before game:end. A finished,
// uncounted participation is a durable job even if nobody is online. Serialize
// by player, not by game, and never hold a lock while waiting for the browser.
async function processBatch(userId: number, launched: Date) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "userId" FROM "PlayerCollection" WHERE "userId" = ${userId} FOR UPDATE`;
      const row = await tx.playerCollection.findUniqueOrThrow({ where: { userId } });
      const batch = await tx.gameParticipant.findMany({
        where: pending(userId),
        orderBy: byEnd,
        take: batchSize,
        select: { id: true, game: { select } },
      });
      if (!batch.length) return false;
      const p = progress(row.progress);
      let before = levels(p);
      const grants: Prisma.PieceGrantCreateManyInput[] = [];
      for (const { game } of batch) {
        if (!countMatch(p, game, userId)) continue;
        const after = levels(p);
        const earnedAt = game.endedAt!;
        for (const [i, a] of after.entries()) {
          for (let grade = before[i].grade + 1; grade <= a.grade; grade++) {
            grants.push({
              userId,
              piece: a.id,
              grade,
              gameId: game.id,
              earnedAt,
              seenAt: earnedAt < launched ? launched : null,
            });
          }
        }
        before = after;
      }
      if (grants.length) await tx.pieceGrant.createMany({ data: grants, skipDuplicates: true });
      await tx.playerCollection.update({ where: { userId }, data: { progress: p } });
      await tx.gameParticipant.updateMany({
        where: { userId, id: { in: batch.map((a) => a.id) } },
        data: { collectionCounted: true },
      });
      return batch.length === batchSize;
    },
    { timeout: 15_000 },
  );
}

const running = new Map<number, Promise<void>>();
async function sync(userId: number) {
  if (!(await prisma.playerCollection.findUnique({ where: { userId }, select: { userId: true } }))) {
    await prisma.playerCollection.createMany({ data: [{ userId }], skipDuplicates: true });
  }
  if (!(await prisma.gameParticipant.findFirst({ where: pending(userId), select: { id: true } }))) return;
  const launch = await prisma.dataPatch.findUnique({ where: { key: 'player-collection-v1' } });
  while (await processBatch(userId, launch?.appliedAt ?? new Date(0))) {
    /* bounded transactions for older accounts */
  }
}
export async function collect(userId: number) {
  const prior = running.get(userId);
  if (prior) await prior;
  if (!running.has(userId)) {
    const work = sync(userId).finally(() => running.delete(userId));
    running.set(userId, work);
  }
  await running.get(userId);
}

export async function loadCollection(userId: number, mine: boolean): Promise<PublicCollection | MyCollection> {
  await collect(userId);
  const row = await prisma.playerCollection.findUniqueOrThrow({ where: { userId } });
  const p = progress(row.progress);
  const pieces = levels(p);
  const earned = pieces
    .filter((a) => a.grade > 0)
    .sort((a, b) => b.grade - a.grade || b.id - a.id)
    .map((a) => a.id);
  const pinned = [...new Set([...row.pinned, ...earned])].filter((id) => earned.includes(id)).slice(0, 3);
  if (!mine)
    return { userId, pinned, pieces: pieces.filter((a) => a.grade > 0).map(({ id, grade }) => ({ id, grade })) };
  const notices = await prisma.pieceGrant.findMany({
    where: { userId, seenAt: null },
    orderBy: [{ earnedAt: 'asc' }, { gameId: 'asc' }, { piece: 'asc' }, { grade: 'asc' }],
    select: { piece: true, grade: true, gameId: true },
  });
  const now = new Date();
  const year = seasonYear(now);
  return {
    userId,
    pinned,
    pieces,
    moves: p.moves,
    pending: notices.map(({ piece, ...rest }) => ({ id: piece, ...rest })),
    season:
      year === null || !p.byYear[year]
        ? null
        : {
            year,
            now: now.getTime(),
            expires: Date.UTC(year + 1, 0, 11),
            hidden: year === row.recapYear && row.recapHidden,
            step: row.recapYear === year ? row.recapStep : 0,
          },
  };
}

// Club cards only use games explicitly approved for public analytics.
let club: { year: number; until: number; data: Promise<{ clubGames: number; clubMoves: number }> } | undefined;
function clubTotals(year: number, range: { gte: Date; lt: Date }) {
  if (club && club.year === year && club.until > Date.now()) return club.data;
  const data = prisma.$queryRaw<{ clubGames: number; clubMoves: number }[]>`
    SELECT count(*)::int AS "clubGames", coalesce(sum(m.n),0)::int AS "clubMoves"
    FROM "Game" g
    CROSS JOIN LATERAL (SELECT count(*) n FROM "GameMove" WHERE "gameId" = g.id) m
    WHERE g.status = 'finished' AND g."analyticsPublic" AND g."endedAt" >= ${range.gte} AND g."endedAt" < ${range.lt}
      AND coalesce(g."ratingKind",'') NOT IN ('bots','early-resign') AND m.n > 0
      AND (g.reason IS DISTINCT FROM 'resign' OR m.n >= 10)
      AND NOT EXISTS (SELECT 1 FROM "GameParticipant" gp JOIN "User" u ON u.id = gp."userId" WHERE gp."gameId" = g.id AND u."isBot")
  `
    .then((rows) => rows[0])
    .catch((error) => {
      club = undefined;
      throw error;
    });
  club = { year, until: Date.now() + 300_000, data };
  return data;
}

export async function recap(userId: number, year: number, zone?: string): Promise<YearReview> {
  const range = { gte: new Date(Date.UTC(year, 0)), lt: new Date(Date.UTC(year + 1, 0)) };
  const p = initialProgress(),
    extra = annualStats(zone);
  let cursor: number | undefined;
  for (;;) {
    const rows = await prisma.gameParticipant.findMany({
      where: { userId, game: { endedAt: range, status: { in: ['finished', 'abandoned'] } } },
      ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
      orderBy: [...byEnd, { id: 'asc' }],
      take: batchSize,
      select: { id: true, game: { select } },
    });
    for (const row of rows) countMatch(p, row.game, userId, extra);
    if (rows.length < batchSize) break;
    cursor = rows.at(-1)!.id;
  }
  return {
    year,
    games: p.games,
    moves: p.moves,
    wins: p.wins,
    bestStreak: p.winStreak,
    teamGames: p.teamGames,
    titles: titles(p, extra),
    ...(await clubTotals(year, range)),
  };
}
