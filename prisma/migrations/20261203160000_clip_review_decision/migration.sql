-- Coach clear/hold for a library clip. Additive. No existing rows are rewritten.

CREATE TABLE "ClipReviewDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "exerciseId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "decidedById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "ClipReviewDecision_exerciseId_key" ON "ClipReviewDecision"("exerciseId");
CREATE INDEX "ClipReviewDecision_decision_idx" ON "ClipReviewDecision"("decision");
