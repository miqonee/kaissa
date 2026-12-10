-- Existing games have unknown visibility: do not infer that they are public.
ALTER TABLE "Game" ADD COLUMN "analyticsPublic" BOOLEAN NOT NULL DEFAULT false;
