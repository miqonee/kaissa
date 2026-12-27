import { prisma } from '../prisma.js';

type Counters = { id: number; wins: number; losses: number; draws: number };
type Totals = { games: number; wins: number };

/** Match the all-mode leaderboard without calculating ranks or reading other players. */
export async function profileTotals(user: Counters): Promise<Totals> {
  const [row] = await prisma.$queryRaw<
    {
      modeGames: number;
      modeWins: number;
      archivedGames: number;
      archivedWins: number;
    }[]
  >`
    SELECT * FROM (
      SELECT COALESCE(SUM(wins + losses + draws
        + "trainingWins" + "trainingLosses" + "trainingDraws"
        + "carriedWins" + "carriedLosses" + "carriedDraws"), 0)::int AS "modeGames",
        COALESCE(SUM(wins + "trainingWins" + "carriedWins"), 0)::int AS "modeWins"
      FROM "ModeRating" WHERE "userId" = ${user.id}
    ) AS modes CROSS JOIN (
      SELECT COUNT(*)::int AS "archivedGames",
        COUNT(*) FILTER (WHERE (g.result = '1-0' AND p.team = 1)
          OR (g.result = '0-1' AND p.team = 2)
          OR (g.result = 'ffa' AND p.place = 1))::int AS "archivedWins"
      FROM "GameParticipant" p JOIN "Game" g ON g.id = p."gameId"
      WHERE p."userId" = ${user.id} AND g.status = 'finished'
    ) AS archive
  `;
  // The sources overlap. Keep wins with the chosen total. Ties prefer
  // finished games, then lifetime counters, then the combined mode counters.
  const lifetime = user.wins + user.losses + user.draws;
  if (row.archivedGames >= Math.max(lifetime, row.modeGames))
    return { games: row.archivedGames, wins: row.archivedWins };
  if (lifetime >= row.modeGames) return { games: lifetime, wins: user.wins };
  return { games: row.modeGames, wins: row.modeWins };
}
