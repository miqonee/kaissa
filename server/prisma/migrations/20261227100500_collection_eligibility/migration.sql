-- FFA can end as "last-standing" even when the final action was resignation.
ALTER TABLE "Game" ADD COLUMN "endedByResign" BOOLEAN NOT NULL DEFAULT false;

-- Preserve cohort dates if an opponent's account and its games are later removed.
ALTER TABLE "GuestOffer" ADD COLUMN "finishedAt" TIMESTAMP(3);
UPDATE "GuestOffer" o SET "finishedAt" = g."endedAt"
FROM "Game" g WHERE g.id = o."gameId";
