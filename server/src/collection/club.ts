import type { ClubReview } from 'shared';
import { prisma } from '../prisma.js';

// No individual game or player identifiers leave this query. The totals cover
// the stored year, including training. Only a public table may feature as a record.
async function summarize(year: number): Promise<ClubReview> {
  const start = new Date(Date.UTC(year, 0));
  const end = new Date(Date.UTC(year + 1, 0));
  const [stats] = await prisma.$queryRaw<Omit<ClubReview, 'year'>[]>`
    WITH finished AS (
      SELECT g.id, g.mode, g."startedAt", g."endedAt", g."analyticsPublic"
      FROM "Game" g
      WHERE g.status = 'finished' AND g.id > 0 AND g."endedAt" >= ${start} AND g."endedAt" < ${end}
    ), players AS (
      SELECT p."gameId", p."userId" FROM "GameParticipant" p
      JOIN finished f ON f.id = p."gameId" JOIN "User" u ON u.id = p."userId"
      WHERE NOT u."isBot"
    ), by_game AS (
      SELECT f.id, f.mode, f."startedAt", f."endedAt", f."analyticsPublic",
        count(m.id) AS moves, count(p."userId") AS human_moves
      FROM finished f JOIN "GameMove" m ON m."gameId" = f.id
      LEFT JOIN players p ON p."gameId" = f.id AND p."userId" = m."userId"
      WHERE EXISTS (SELECT 1 FROM players h WHERE h."gameId" = f.id)
      GROUP BY f.id, f.mode, f."startedAt", f."endedAt", f."analyticsPublic"
    ), shares AS (
      SELECT mode, count(*) AS games FROM by_game GROUP BY mode
    )
    SELECT count(*)::int AS games, coalesce(sum(moves),0)::float8 AS moves,
      coalesce(sum(human_moves),0)::float8 AS "humanMoves",
      (SELECT count(DISTINCT p."userId")::int FROM players p JOIN by_game g ON g.id = p."gameId") AS players,
      coalesce((SELECT json_agg(s ORDER BY games DESC, mode) FROM shares s), '[]'::json) AS modes,
      (SELECT json_build_object('mode', mode, 'moves', moves, 'day', to_char("endedAt",'YYYY-MM-DD'),
        'minutes', greatest(0, round(extract(epoch FROM ("endedAt" - "startedAt")) / 60)))
        FROM by_game WHERE "analyticsPublic" ORDER BY moves DESC, "endedAt", id LIMIT 1) AS record
    FROM by_game
  `;
  return { year, ...stats };
}

let cached: { year: number; until: number; data: Promise<ClubReview> } | undefined;

export function clubReview(year: number) {
  if (cached?.year === year && cached.until > Date.now()) return cached.data;
  const data = summarize(year).catch((error) => {
    if (cached?.data === data) cached = undefined;
    throw error;
  });
  cached = { year, until: Date.now() + 300_000, data };
  return data;
}
