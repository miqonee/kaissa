BEGIN;

ALTER TABLE "User" ADD COLUMN "isArchived" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "User_archive_identity" CHECK (
    NOT "isArchived" OR ("passwordHash" IS NULL AND NOT "isAdmin" AND NOT "isBot" AND NOT "isGuest")
  );

-- Deleting an account must never silently remove seats or individual moves.
-- Deleting a game still cascades to its own seats and moves.
ALTER TABLE "GameParticipant"
  DROP CONSTRAINT "GameParticipant_userId_fkey",
  ADD CONSTRAINT "GameParticipant_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GameMove"
  DROP CONSTRAINT "GameMove_userId_fkey",
  ADD CONSTRAINT "GameMove_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
