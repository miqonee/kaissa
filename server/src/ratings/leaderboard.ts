import { Prisma } from '@prisma/client';
import { PROVISIONAL_GAMES, UNRATED_KINDS, type LeaderboardPage, type LeaderboardRow, type LeaderboardSort } from 'shared';
import { prisma } from '../prisma.js';

const PAGE_SIZE = 100;
type Mode = LeaderboardPage['mode'];
type StoredRow = Omit<LeaderboardRow, 'unarchivedGames'> & {
  total: number;
  archivedGames: number;
};

// Only these expressions enter ORDER BY. Numeric runs keep Player2 before Player10
// without server ICU. For valid usernames (<= 30 ASCII chars), underscore precedes dash and dot.
const sortColumns: Record<LeaderboardSort, Prisma.Sql> = {
  rank: Prisma.sql`rank`,
  username: Prisma.sql`(SELECT string_agg(
      CASE WHEN part[1] ~ '^[0-9]' THEN lpad(part[1], 30, '0') ELSE replace(lower(part[1] COLLATE "C"), '_', '!') END,
      '' ORDER BY ord)
    FROM regexp_matches(username, '[0-9]+|[^0-9]+', 'g') WITH ORDINALITY AS tokens(part, ord)) COLLATE "C"`,
  rating: Prisma.sql`CASE WHEN "hasRating" THEN rating END`,
  totalGames: Prisma.sql`"totalGames"`,
  archived: Prisma.sql`"archivedGames"`,
  wins: Prisma.sql`wins`,
  draws: Prisma.sql`draws`,
  losses: Prisma.sql`losses`,
};

/** Keep the first-page array for existing in-process callers. */
export async function leaderboard(mode: Mode): Promise<LeaderboardRow[]> {
  return (await leaderboardPage(mode)).leaderboard;
}

export async function leaderboardPage(mode: Mode, query: { page?: unknown; sort?: unknown; direction?: unknown } = {}): Promise<LeaderboardPage> {
  const page = typeof query.page === 'string' && /^[1-9][0-9]*$/.test(query.page) ? Number(query.page) : 1;
  const requested = Number.isSafeInteger(page) ? page : 1;
  const validSort = typeof query.sort === 'string' && Object.hasOwn(sortColumns, query.sort)
    && !(mode === 'all' && query.sort === 'rating');
  const sort = validSort ? sortColumns[query.sort as LeaderboardSort] : sortColumns.rank;
  const direction = validSort && query.direction === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;

  // Choose lifetime or mode counters before sorting. Old results may outlive the archive.
  const rows = await prisma.$queryRaw<StoredRow[]>(Prisma.sql`
    WITH stats AS (SELECT u.id AS "userId", u.username, u.rating AS "legacyRating",
      COALESCE(MAX(r.rating), 1200)::int AS rating,
      COUNT(g.id)::int AS "archivedGames",
      CASE WHEN ${mode} = 'all' THEN u.wins ELSE COALESCE(MAX(r.wins + r."trainingWins" + r."carriedWins"), 0) END::int AS "savedWins",
      CASE WHEN ${mode} = 'all' THEN u.losses ELSE COALESCE(MAX(r.losses + r."trainingLosses" + r."carriedLosses"), 0) END::int AS "savedLosses",
      CASE WHEN ${mode} = 'all' THEN u.draws ELSE COALESCE(MAX(r.draws + r."trainingDraws" + r."carriedDraws"), 0) END::int AS "savedDraws",
      COALESCE(BOOL_OR(r."carriedRating" IS NOT NULL), false) AS "hasCarriedRating",
      GREATEST(COALESCE(MAX(r.wins + r.losses + r.draws), 0), COUNT(g.id) FILTER (WHERE g."ratingKind" = 'rated'))::int AS "ratedGames",
      COUNT(g.id) FILTER (WHERE g."ratingKind" IN (${Prisma.join(UNRATED_KINDS)}))::int AS "trainingGames",
      COUNT(g.id) FILTER (WHERE g."ratingKind" IS NULL)::int AS "legacyGames",
      COUNT(g.id) FILTER (WHERE (g.result = '1-0' AND p.team = 1) OR (g.result = '0-1' AND p.team = 2) OR (g.result = 'ffa' AND p.place = 1))::int AS wins,
      COUNT(g.id) FILTER (WHERE (g.result = '1-0' AND p.team = 2) OR (g.result = '0-1' AND p.team = 1) OR (g.result = 'ffa' AND p.place > 1))::int AS losses,
      COUNT(g.id) FILTER (WHERE g.result = '1/2-1/2' OR (g.result = '*' AND g.reason IN ('stalemate', 'material', 'repetition', 'fifty')))::int AS draws
    FROM "User" u
    LEFT JOIN "GameParticipant" p ON p."userId" = u.id
    LEFT JOIN "Game" g ON g.id = p."gameId" AND g.status = 'finished'
      AND (${mode} = 'all' OR g.mode = ${mode})
    LEFT JOIN "ModeRating" r ON r."userId" = u.id AND r.mode = ${mode}
    WHERE NOT u."isBot" AND NOT u."isGuest"
    GROUP BY u.id
    ), counted AS (
      SELECT *, "savedWins" + "savedLosses" + "savedDraws" AS saved
      FROM stats
    ), standings AS (
      SELECT "userId", username, "legacyRating", rating, "ratedGames", "trainingGames", "legacyGames",
        "archivedGames", GREATEST(saved, "archivedGames") AS "totalGames",
        "hasCarriedRating" OR "ratedGames" > 0 AS "hasRating",
        NOT "hasCarriedRating" AND "ratedGames" < ${PROVISIONAL_GAMES} AS provisional,
        CASE WHEN saved > "archivedGames" THEN "savedWins" ELSE wins END AS wins,
        CASE WHEN saved > "archivedGames" THEN "savedDraws" ELSE draws END AS draws,
        CASE WHEN saved > "archivedGames" THEN "savedLosses" ELSE losses END AS losses
      FROM counted
      WHERE ${mode} = 'all' OR "archivedGames" > 0 OR saved > 0 OR "hasCarriedRating"
    ), ranked AS (
      -- Compute positions before applying user-selected order, using rank to break ties.
      SELECT *, ROW_NUMBER() OVER (ORDER BY
        ${mode} <> 'all' AND "hasRating" DESC,
        CASE WHEN ${mode} = 'all' THEN 0 ELSE rating END DESC,
        "totalGames" DESC, "userId" ASC
      )::int AS rank
      FROM standings
    ), counts AS (
      SELECT COUNT(*)::int AS total FROM ranked
    )
    SELECT ranked.*, counts.total
    FROM ranked CROSS JOIN counts
    ORDER BY ${sort} ${direction} NULLS LAST, rank
    LIMIT ${PAGE_SIZE}
    -- Clamp to the last page using the same snapshot as the rows and total.
    OFFSET (SELECT LEAST(${requested - 1}::bigint, GREATEST(0, total - 1) / ${PAGE_SIZE}) * ${PAGE_SIZE} FROM counts)
  `);
  const total = rows[0]?.total ?? 0;
  return {
    mode, total, pageSize: PAGE_SIZE,
    page: Math.min(requested, Math.max(1, Math.ceil(total / PAGE_SIZE))),
    leaderboard: rows.map(({ total, archivedGames, ...row }) => ({
      ...row, unarchivedGames: row.totalGames - archivedGames,
    })),
  };
}
