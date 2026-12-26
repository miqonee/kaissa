import type { Prisma } from '@prisma/client';
import { GAME_MODES, type MyCollection, type PublicCollection, type YearReview } from 'shared';
import { prisma } from '../prisma.js';
import {
  annualStats,
  countMatch,
  initialProgress,
  levels,
  seasonYear,
  titles,
  type History,
  type Progress,
} from './rules.js';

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

// Read the counters and the archive from a single snapshot. Subtract every
// finished result, even a short resignation we will exclude from achievements.
// A move, streak or date cannot be reconstructed from a lifetime counter.
async function savedHistory(tx: Prisma.TransactionClient, userId: number): Promise<History> {
  const [row] = await tx.$queryRaw<
    {
      games: number;
      wins: number;
      createdAt: Date;
      updatedAt: Date;
    }[]
  >`
    SELECT u.wins + u.losses + u.draws - count(g.id)::int AS games,
      u.wins - count(*) FILTER (WHERE (g.result = '1-0' AND p.team = 1)
        OR (g.result = '0-1' AND p.team = 2) OR (g.result = 'ffa' AND p.place = 1))::int AS wins,
      u."createdAt", u."updatedAt"
    FROM "User" u
    LEFT JOIN "GameParticipant" p ON p."userId" = u.id
    LEFT JOIN "Game" g ON g.id = p."gameId" AND g.status = 'finished'
    WHERE u.id = ${userId}
    GROUP BY u.id
  `;
  const games = Math.max(0, row.games);
  const wins = Math.max(0, Math.min(games, row.wins));
  // Every settlement updates User. Only attribute undated results when the
  // account's full history at this snapshot fits in one UTC calendar year.
  const joined = row.createdAt.getUTCFullYear();
  const year = joined === row.updatedAt.getUTCFullYear() ? joined : null;
  return { games, wins, year };
}

function needsHistory(json: Prisma.JsonValue) {
  return !(json as Partial<Progress>).history;
}

// Settlement already commits status and moves before game:end. A finished,
// uncounted participation is a durable job even if nobody is online. Serialize
// by player, not by game, and never hold a lock while waiting for the browser.
async function processBatch(userId: number, launched: Date) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "userId" FROM "PlayerCollection" WHERE "userId" = ${userId} FOR UPDATE`;
      const row = await tx.playerCollection.findUniqueOrThrow({ where: { userId }, select: { progress: true } });
      const rebuild = needsHistory(row.progress);
      if (rebuild) {
        // v1 marked even skipped tables as processed. Invalidate once under
        // the player lock. Later batches can resume after any interruption.
        await tx.gameParticipant.updateMany({
          where: { userId, collectionCounted: true },
          data: { collectionCounted: false },
        });
      }
      const batch = await tx.gameParticipant.findMany({
        where: pending(userId),
        orderBy: byEnd,
        take: batchSize,
        select: { id: true, game: { select } },
      });
      if (!rebuild && !batch.length) return false;
      const p = rebuild ? initialProgress(await savedHistory(tx, userId)) : progress(row.progress);
      if (rebuild) {
        // A replay can disappear or a newly included loss can split an old
        // streak. Keep every awarded grade without inventing match facts.
        const existing = await tx.pieceGrant.findMany({ where: { userId }, select: { piece: true, grade: true } });
        for (const { piece, grade } of existing) p.priorGrades[piece] = Math.max(p.priorGrades[piece] ?? 0, grade);
      }
      let before = levels(rebuild ? initialProgress() : p);
      const grants: Prisma.PieceGrantCreateManyInput[] = [];
      function record(gameId: number | null, earnedAt: Date) {
        const after = levels(p);
        for (const [i, a] of after.entries()) {
          for (let grade = before[i].grade + 1; grade <= a.grade; grade++) {
            grants.push({
              userId,
              piece: a.id,
              grade,
              gameId,
              earnedAt,
              version: 2,
              seenAt: gameId === null || earnedAt < launched ? launched : null,
            });
          }
        }
        before = after;
      }
      if (rebuild) record(null, launched);
      for (const { game } of batch) {
        if (countMatch(p, game, userId)) record(game.id, game.endedAt!);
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
  const row = await prisma.playerCollection.findUnique({ where: { userId }, select: { progress: true } });
  if (!row) {
    await prisma.playerCollection.createMany({ data: [{ userId }], skipDuplicates: true });
  } else if (
    !needsHistory(row.progress) &&
    !(await prisma.gameParticipant.findFirst({ where: pending(userId), select: { id: true } }))
  )
    return;
  const launch = await prisma.dataPatch.findUnique({ where: { key: 'player-collection-v2' } });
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
    unarchivedGames: p.history.games,
    pending: notices.flatMap(({ piece, grade, gameId }) =>
      gameId === null ? [] : [{ id: piece, grade, gameId }],
    ),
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

// A replay may be gone while the player's dated rating ledger still exists.
async function yearRating(userId: number, range: { gte: Date; lt: Date }) {
  const [rating] = await prisma.$queryRaw<NonNullable<YearReview['rating']>[]>`
    WITH history AS (
      SELECT mode, count(*) OVER w AS games,
        first_value(value - delta) OVER w AS start, last_value(value) OVER w AS "end"
      FROM "RatingHistory"
      WHERE "userId" = ${userId} AND "gameId" IS NOT NULL AND mode IS NOT NULL
        AND "createdAt" >= ${range.gte} AND "createdAt" < ${range.lt}
      WINDOW w AS (PARTITION BY mode ORDER BY "createdAt", id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
    )
    SELECT mode, games::int, start, "end" FROM history ORDER BY games DESC, mode LIMIT 1
  `;
  return rating && GAME_MODES.includes(rating.mode) ? rating : null;
}

async function yearPartner(stats: ReturnType<typeof annualStats>) {
  const top = Object.entries(stats.partners)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const [id, games] = top;
  const user = await prisma.user.findFirst({
    where: { id: Number(id), isGuest: false, isBot: false },
    select: { username: true },
  });
  return user ? { username: user.username, games, wins: stats.duoWins[id] ?? 0 } : null;
}

export async function recap(userId: number, year: number, zone?: string): Promise<YearReview> {
  const range = { gte: new Date(Date.UTC(year, 0)), lt: new Date(Date.UTC(year + 1, 0)) };
  await collect(userId);
  const row = await prisma.playerCollection.findUniqueOrThrow({ where: { userId }, select: { progress: true } });
  const { history } = progress(row.progress);
  const carried = history.year === year ? history : null;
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
    games: extra.games + (carried?.games ?? 0),
    recordedGames: p.games,
    moves: p.moves,
    wins: extra.wins + (carried?.wins ?? 0),
    bestStreak: p.winStreak,
    teamGames: p.teamGames,
    titles: titles(p, extra),
    activeDays: extra.days.size,
    hours: extra.hours,
    knightPasses: p.knightPasses,
    duo: await yearPartner(extra),
    rating: await yearRating(userId, range),
  };
}
