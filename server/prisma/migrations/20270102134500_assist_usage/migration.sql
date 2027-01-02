CREATE TYPE "AssistUsage" AS ENUM ('off', 'enabled', 'used');

-- Leave earlier matches unmeasured, even for modes where Assist defaults to on.
ALTER TABLE "Game" ADD COLUMN "assistUsage" "AssistUsage";

INSERT INTO "DataPatch" ("key", "appliedAt", "details")
VALUES ('assist-usage-v1', CURRENT_TIMESTAMP AT TIME ZONE 'UTC', '{}');
