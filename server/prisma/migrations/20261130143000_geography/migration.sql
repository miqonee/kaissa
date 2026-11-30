ALTER TABLE "GameParticipant" ADD COLUMN "geoStartCounted" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "GeographyDay" (
  "day" DATE NOT NULL,
  "country" VARCHAR(2) NOT NULL,
  "visits" INTEGER NOT NULL DEFAULT 0 CHECK ("visits" >= 0),
  "starts" INTEGER NOT NULL DEFAULT 0 CHECK ("starts" >= 0),
  CONSTRAINT "GeographyDay_pkey" PRIMARY KEY ("day", "country"),
  CONSTRAINT "GeographyDay_country_check" CHECK ("country" ~ '^[A-Z]{2}$')
);
