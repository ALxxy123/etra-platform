CREATE TYPE "AlumniProjectStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TABLE "alumni_projects" (
    "submissionId" UUID NOT NULL,
    "certificateId" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "summary" VARCHAR(600) NOT NULL,
    "publicUrl" VARCHAR(500) NOT NULL,
    "credit" VARCHAR(60),
    "status" "AlumniProjectStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    CONSTRAINT "alumni_projects_pkey" PRIMARY KEY ("submissionId")
);
CREATE INDEX "alumni_projects_status_reviewedAt_idx" ON "alumni_projects"("status", "reviewedAt");
CREATE INDEX "alumni_projects_certificateId_idx" ON "alumni_projects"("certificateId");
ALTER TABLE "alumni_projects" ADD CONSTRAINT "alumni_projects_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "assignment_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "alumni_projects" ADD CONSTRAINT "alumni_projects_certificateId_fkey" FOREIGN KEY ("certificateId") REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
