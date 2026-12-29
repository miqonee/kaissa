import { Prisma } from '@prisma/client';
import type { FeedbackStats } from 'shared';
import { utcDay } from '../collection/usage.js';
import { prisma } from '../prisma.js';
import type { ActivityPeriod } from './activityStats.js';

type Total = { action: keyof FeedbackStats['counts'] | null; users: number; events: number; since: Date };

export async function readFeedbackStats(period: ActivityPeriod, now = new Date()): Promise<FeedbackStats> {
  const today = utcDay(now);
  const from = period === 'all' ? null : new Date(+today - (Number(period) - 1) * 86_400_000);
  // Only new conversations belong in this funnel. Thread.lastPostedAt moves with
  // every reply, so use the first committed message and exclude pre-launch sends.
  const rows = await prisma.$queryRaw<Total[]>(Prisma.sql`
    WITH launch AS (
      SELECT "appliedAt" AS since FROM "DataPatch" WHERE key = 'feedback-usage-v1'
    ), steps AS (
      SELECT "userId", action::text, events FROM "FeedbackUsage" WHERE bucket <= ${today}::date
        ${from ? Prisma.sql`AND bucket >= ${from}::date` : Prisma.empty}
      UNION ALL
      SELECT "authorId", 'sent', 1 FROM "FeedbackMessage", launch
      WHERE seq = 1 AND NOT "fromAdmin" AND "createdAt" BETWEEN since AND ${now}
        ${from ? Prisma.sql`AND "createdAt" >= ${from}` : Prisma.empty}
    ), eligible AS (
      SELECT s.* FROM steps s JOIN "User" u ON u.id = s."userId"
      WHERE NOT u."isBot" AND NOT u."isGuest" AND NOT u."isArchived"
    )
    SELECT since, action, count(DISTINCT "userId")::int AS users, sum(events)::int AS events
    FROM launch LEFT JOIN (
      SELECT * FROM eligible
      UNION ALL
      SELECT "userId", 'opened', events FROM eligible WHERE action IN ('home', 'direct')
    ) totals ON true GROUP BY since, action
  `);
  const empty = () => ({ users: 0, events: 0 });
  const counts: FeedbackStats['counts'] = {
    shown: empty(), home: empty(), direct: empty(), opened: empty(), attempt: empty(), sent: empty(),
  };
  for (const { action, users, events } of rows) if (action) counts[action] = { users, events };
  return { period, trackingSince: rows[0]?.since?.toISOString() ?? null, counts };
}
