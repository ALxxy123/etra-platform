-- CreateTable
CREATE TABLE "access_grants" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "grantedById" UUID,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "listPriceSnapshot" DECIMAL(10,2) NOT NULL,
    "enrollmentId" UUID,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_grants_studentId_idx" ON "access_grants"("studentId");

-- CreateIndex
CREATE INDEX "access_grants_courseId_idx" ON "access_grants"("courseId");

-- CreateIndex
CREATE INDEX "access_grants_createdAt_idx" ON "access_grants"("createdAt");

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
