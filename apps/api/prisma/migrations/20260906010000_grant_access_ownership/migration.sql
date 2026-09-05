ALTER TABLE "enrollments" ADD COLUMN "activeGrantId" UUID;
ALTER TABLE "access_grants" ADD COLUMN "syncPending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "syncVersion" INTEGER NOT NULL DEFAULT 0;
UPDATE "enrollments" e SET "activeGrantId" = g.id FROM "access_grants" g
WHERE g."enrollmentId" = e.id AND g."revokedAt" IS NULL
AND e.status IN ('ACTIVE', 'COMPLETED') AND e."deletedAt" IS NULL
AND NOT EXISTS (SELECT 1 FROM "access_grants" newer WHERE newer."studentId" = g."studentId"
 AND newer."courseId" = g."courseId" AND (newer."createdAt", newer.id) > (g."createdAt", g.id))
AND NOT EXISTS (SELECT 1 FROM payments p WHERE p."userId" = g."studentId" AND p."courseId" = g."courseId"
 AND p.status = 'PAID' AND (p."paidAt" IS NULL OR p."paidAt" >= g."createdAt"));
CREATE INDEX "access_grants_sync_pending_idx" ON "access_grants" ("createdAt") WHERE "syncPending" = true;
