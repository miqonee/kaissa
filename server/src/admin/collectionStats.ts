import { Prisma } from '@prisma/client';
import { seasonYear, type CollectionStats, type ReviewStats } from 'shared';
import { seasonStart, utcDay } from '../collection/usage.js';
import { prisma } from '../prisma.js';
import type { ActivityPeriod } from './activityStats.js';

type Counts = ReviewStats & { deck: string; returned: number };
type Awards = { awarded: number; viewed: number; trackingSince: Date | null };

export async function readCollectionStats(period: ActivityPeriod, now = new Date()): Promise<CollectionStats> {
  const today = utcDay(now);
  const from = period === 'all' ? null : new Date(+today - (Number(period) - 1) * 86_400_000);
  const year = seasonYear(now);
  const [counts, [awards]] = await Promise.all([
    prisma.$queryRaw<Counts[]>(Prisma.sql`
      WITH players AS (
        SELECT c.deck, c."userId",
          count(*) FILTER (WHERE action = 'collection_open') AS days,
          bool_or(action = 'year_open' AND multiple) AS multiple,
          bool_or(action = 'year_last') AS last,
          bool_or(action = 'year_share') AS shared
        FROM "CollectionUsage" c JOIN "User" u ON u.id = c."userId"
        WHERE NOT u."isBot" AND (NOT u."isGuest" OR c.deck = 'club')
          AND ((action = 'collection_open' AND bucket <= ${today}::date
            ${from ? Prisma.sql`AND bucket >= ${from}::date` : Prisma.empty})
            ${year ? Prisma.sql`OR (action IN ('year_open','year_last','year_share') AND bucket = ${seasonStart(year)}::date)` : Prisma.empty})
        GROUP BY c.deck, c."userId"
      )
      SELECT deck::text, count(*)::int AS opened,
        (count(*) FILTER (WHERE days > 1))::int AS returned,
        (count(*) FILTER (WHERE multiple))::int AS multiple,
        (count(*) FILTER (WHERE last AND multiple))::int AS "reachedLast",
        (count(*) FILTER (WHERE shared))::int AS shared
      FROM players GROUP BY deck
    `),
    // Existing acknowledgements cover awards earned before usage tracking
    // started. Each release silently marked pre-launch grants as seen.
    prisma.$queryRaw<Awards[]>(Prisma.sql`
      SELECT (SELECT "appliedAt" FROM "DataPatch" WHERE key = 'collection-usage-v1') AS "trackingSince",
        count(DISTINCT g."userId")::int AS awarded,
        (count(DISTINCT g."userId") FILTER (
          WHERE g."seenAt" >= g."earnedAt" AND g."seenAt" > d."appliedAt" AND g."seenAt" <= ${now}
        ))::int AS viewed
      FROM "PieceGrant" g JOIN "User" u ON u.id = g."userId"
      JOIN "DataPatch" d ON d.key = concat('player-collection-v', g.version)
      WHERE NOT u."isBot" AND NOT u."isGuest" AND g."gameId" IS NOT NULL
        AND g."earnedAt" >= d."appliedAt" AND g."earnedAt" <= ${now}
        ${from ? Prisma.sql`AND g."earnedAt" >= ${from}` : Prisma.empty}
    `),
  ]);
  const collection = counts.find(c => c.deck === 'collection');
  function review(deck: string): ReviewStats {
    const row = counts.find(c => c.deck === deck);
    return { opened: row?.opened ?? 0, multiple: row?.multiple ?? 0,
      reachedLast: row?.reachedLast ?? 0, shared: row?.shared ?? 0 };
  }
  return {
    trackingSince: awards.trackingSince?.toISOString() ?? null,
    opened: collection?.opened ?? 0, returned: collection?.returned ?? 0,
    awarded: awards.awarded, viewed: awards.viewed,
    season: year ? { year, personal: review('personal'), club: review('club') } : null,
  };
}
