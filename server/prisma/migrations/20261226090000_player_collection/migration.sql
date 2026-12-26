-- AlterTable
ALTER TABLE "GameParticipant" ADD COLUMN "collectionCounted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PlayerCollection" (
    "userId" INTEGER NOT NULL,
    "progress" JSONB NOT NULL DEFAULT '{}',
    "pinned" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "recapYear" INTEGER,
    "recapStep" INTEGER NOT NULL DEFAULT 0,
    "recapHidden" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PlayerCollection_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PieceGrant" (
    "userId" INTEGER NOT NULL,
    "piece" INTEGER NOT NULL,
    "grade" INTEGER NOT NULL,
    "gameId" INTEGER NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL,
    "seenAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "PieceGrant_pkey" PRIMARY KEY ("userId","piece","grade")
);

-- AddForeignKey
ALTER TABLE "PlayerCollection" ADD CONSTRAINT "PlayerCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceGrant" ADD CONSTRAINT "PieceGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PlayerCollection"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "DataPatch" ("key", "appliedAt", "details")
VALUES ('player-collection-v1', CURRENT_TIMESTAMP AT TIME ZONE 'UTC', '{}');
