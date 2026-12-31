-- Run read-only. User-facing views, names and individual ids are never returned.
-- Set "since" to the UTC start of a split test when the rollout percentage changes.
WITH settings AS (
  SELECT now() AT TIME ZONE 'UTC' AS as_of, timestamp '1970-01-01' AS since
), cohort AS (
  SELECT o.*, o."finishedAt" AS finished, s.as_of,
    CASE WHEN o."finishedAt" IS NULL THEN 'unknown'
      WHEN o."offeredAt" <= o."finishedAt" + interval '5 minutes'
      THEN 'first_game' ELSE 'returning_guest' END AS origin
  FROM "GuestOffer" o
  CROSS JOIN settings s
  WHERE o."offeredAt" >= s.since AND o."offeredAt" <= s.as_of
), windows AS (
  SELECT *, CASE WHEN origin = 'first_game' THEN finished ELSE "offeredAt" END AS play_since
  FROM cohort
), outcomes AS (
  SELECT origin, "showPiece",
    CASE WHEN "offeredAt" + interval '24 hours' <= as_of
      THEN coalesce("claimedAt" <= "offeredAt" + interval '24 hours', false) END AS registered,
    CASE WHEN origin = 'first_game' AND finished + interval '5 minutes' <= as_of
      THEN coalesce("rematchedAt" <= finished + interval '5 minutes', false) END AS rematched,
    CASE WHEN play_since + interval '7 days' <= as_of THEN EXISTS (
      SELECT 1 FROM "GameParticipant" p JOIN "Game" g ON g.id = p."gameId"
      WHERE p."userId" = windows."userId" AND p."gameId" <> windows."gameId"
        AND g."startedAt" >= windows.play_since
        AND g."endedAt" < windows.play_since + interval '7 days'
        AND g.status = 'finished'
    ) END AS played_again
  FROM windows
)
SELECT origin, CASE WHEN "showPiece" THEN 'piece' ELSE 'control' END AS variant,
  count(*) AS assigned,
  count(registered) AS eligible_24h, count(*) FILTER (WHERE registered) AS claims_24h,
  round(100 * avg(registered::int), 2) AS claim_pct,
  count(rematched) AS eligible_5m, count(*) FILTER (WHERE rematched) AS rematches_5m,
  round(100 * avg(rematched::int), 2) AS rematch_pct,
  count(played_again) AS eligible_7d, count(*) FILTER (WHERE played_again) AS played_again_7d,
  round(100 * avg(played_again::int), 2) AS played_again_pct
FROM outcomes GROUP BY origin, "showPiece" ORDER BY origin, "showPiece";
