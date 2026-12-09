-- Opt-in More intensity. Default off. Does not rewrite workouts or saved plans.

ALTER TABLE "Profile" ADD COLUMN "moreIntensity" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Profile" ADD COLUMN "moreIntensityNoteDismissedAt" DATETIME;
