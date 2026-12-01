-- A guest FFA rating is preserved on account claim without entering public Elo.
ALTER TABLE "ModeRating" ADD COLUMN "guestRating" INTEGER;
ALTER TABLE "GameParticipant"
  ADD COLUMN "guestRatingBefore" INTEGER,
  ADD COLUMN "guestRatingAfter" INTEGER;
