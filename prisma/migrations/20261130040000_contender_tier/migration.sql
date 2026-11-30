-- Contender: coach-picked block, VIP-candidate flag, one written follow-up, signup pause.
ALTER TABLE "Profile" ADD COLUMN "assignedMesoBlock" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Profile" ADD COLUMN "vipCandidate" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "FormCheck" ADD COLUMN "followUp" TEXT NOT NULL DEFAULT '';
ALTER TABLE "FormCheck" ADD COLUMN "followUpAt" DATETIME;

CREATE TABLE "ContenderIntake" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL
);
