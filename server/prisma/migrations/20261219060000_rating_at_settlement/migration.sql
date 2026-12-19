-- Preserve the start snapshot when another match settles first.
ALTER TABLE "GameParticipant" ADD COLUMN "ratingAtSettlement" INTEGER;
