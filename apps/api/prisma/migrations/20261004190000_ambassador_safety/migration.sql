-- Preserve the existing financial ledger. Legacy months receive a compatible
-- snapshot under the ambassador lock on their first reconciliation.
ALTER TABLE "ambassador_earnings" ADD COLUMN "tiersSnapshot" JSONB,
ADD COLUMN "noticeSentAt" TIMESTAMP(3);

-- Keep the most recent open application; resolve pre-existing duplicate requests.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "userId" ORDER BY "createdAt" DESC, "id" DESC
  ) AS position
  FROM "ambassador_applications" WHERE "status" = 'PENDING'
)
UPDATE "ambassador_applications" AS application
SET "status" = 'REJECTED', "reviewedAt" = CURRENT_TIMESTAMP,
    "updatedAt" = CURRENT_TIMESTAMP,
    "reviewNote" = 'طلب مكرر؛ طلبك الأحدث ما زال قيد المراجعة.'
FROM ranked WHERE application."id" = ranked."id" AND ranked.position > 1;

CREATE UNIQUE INDEX "ambassador_applications_one_pending_per_user"
ON "ambassador_applications" ("userId") WHERE "status" = 'PENDING';
