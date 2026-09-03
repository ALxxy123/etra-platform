ALTER TABLE "certificates" ADD COLUMN "templateSnapshot" JSONB,
ADD COLUMN "emailedAt" TIMESTAMP(3);

CREATE TABLE "certificate_templates" (
  "id" UUID NOT NULL,
  "courseId" UUID NOT NULL,
  "backgroundUrl" TEXT NOT NULL,
  "backgroundKey" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "fields" JSONB NOT NULL,
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "certificate_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "certificate_templates_courseId_key" ON "certificate_templates"("courseId");
CREATE INDEX "certificate_templates_createdById_idx" ON "certificate_templates"("createdById");
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
