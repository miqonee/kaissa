CREATE TYPE "FeedbackAction" AS ENUM ('shown', 'home', 'direct', 'attempt');

CREATE TABLE "FeedbackUsage" (
    "bucket" DATE NOT NULL,
    "userId" INTEGER NOT NULL,
    "action" "FeedbackAction" NOT NULL,
    "events" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "FeedbackUsage_pkey" PRIMARY KEY ("bucket", "userId", "action"),
    CONSTRAINT "FeedbackUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FeedbackUsage_userId_idx" ON "FeedbackUsage"("userId");

INSERT INTO "DataPatch" ("key", "appliedAt", "details")
VALUES ('feedback-usage-v1', CURRENT_TIMESTAMP AT TIME ZONE 'UTC', '{}');
