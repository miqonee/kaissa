CREATE TYPE "CollectionAction" AS ENUM ('collection_open', 'year_open', 'year_last', 'year_share');
CREATE TYPE "CollectionDeck" AS ENUM ('collection', 'personal', 'club');

CREATE TABLE "CollectionUsage" (
    "action" "CollectionAction" NOT NULL,
    "bucket" DATE NOT NULL,
    "deck" "CollectionDeck" NOT NULL,
    "userId" INTEGER NOT NULL,
    "multiple" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "CollectionUsage_pkey" PRIMARY KEY ("action", "bucket", "deck", "userId"),
    CONSTRAINT "CollectionUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CollectionUsage_userId_idx" ON "CollectionUsage"("userId");

INSERT INTO "DataPatch" ("key", "appliedAt", "details")
VALUES ('collection-usage-v1', CURRENT_TIMESTAMP AT TIME ZONE 'UTC', '{}');
