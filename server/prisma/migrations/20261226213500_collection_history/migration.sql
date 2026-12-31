-- An award carried over from saved counters has no replay to link to.
ALTER TABLE "PieceGrant" ALTER COLUMN "gameId" DROP NOT NULL;

INSERT INTO "DataPatch" ("key", "appliedAt", "details")
VALUES ('player-collection-v2', CURRENT_TIMESTAMP AT TIME ZONE 'UTC', '{}');
