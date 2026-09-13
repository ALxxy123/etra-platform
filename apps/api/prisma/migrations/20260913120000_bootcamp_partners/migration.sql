-- شركاء المعسكرات: سجلّ جهات يُختار منه، وربط بنوع العلاقة، ولقطة في الشهادة.
-- هجرة إضافية بحتة: الكود القديم لا يقرأ هذه الأعمدة ولا يتأثّر بها.

-- CreateEnum
CREATE TYPE "PartnershipType" AS ENUM ('PARTNERSHIP', 'COLLABORATION', 'SPONSORSHIP', 'ACCREDITATION');

-- AlterTable
ALTER TABLE "certificates" ADD COLUMN     "partnersSnapshot" JSONB;

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoUrl" TEXT,
    "websiteUrl" TEXT,
    "bio" TEXT,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_partners" (
    "courseId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "type" "PartnershipType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_partners_pkey" PRIMARY KEY ("courseId","partnerId")
);

-- CreateIndex
CREATE UNIQUE INDEX "partners_slug_key" ON "partners"("slug");

-- CreateIndex
CREATE INDEX "partners_archivedAt_idx" ON "partners"("archivedAt");

-- CreateIndex
CREATE INDEX "course_partners_partnerId_idx" ON "course_partners"("partnerId");

-- AddForeignKey
ALTER TABLE "course_partners" ADD CONSTRAINT "course_partners_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_partners" ADD CONSTRAINT "course_partners_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
