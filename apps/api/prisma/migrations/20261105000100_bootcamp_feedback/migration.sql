-- 1.63.0: end-of-bootcamp feedback, submitted once per enrollment before the certificate claim.
-- New table only; no existing rows are touched.
CREATE TYPE "BootcampSkillsImpact" AS ENUM ('FULLY', 'PARTIALLY', 'NOT_REALLY');

CREATE TABLE "bootcamp_feedback" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "overallRating" SMALLINT NOT NULL,
    "hadIssues" BOOLEAN NOT NULL,
    "issuesDetails" VARCHAR(1000),
    "improvementSuggestions" VARCHAR(2000),
    "skillsImpact" "BootcampSkillsImpact" NOT NULL,
    "etraSuggestions" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bootcamp_feedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bootcamp_feedback_rating_check" CHECK ("overallRating" BETWEEN 1 AND 5),
    CONSTRAINT "bootcamp_feedback_issues_check" CHECK (
        ("hadIssues" AND "issuesDetails" IS NOT NULL) OR (NOT "hadIssues" AND "issuesDetails" IS NULL)
    )
);

CREATE UNIQUE INDEX "bootcamp_feedback_enrollmentId_key" ON "bootcamp_feedback"("enrollmentId");
CREATE INDEX "bootcamp_feedback_courseId_createdAt_idx" ON "bootcamp_feedback"("courseId", "createdAt");
CREATE INDEX "bootcamp_feedback_studentId_idx" ON "bootcamp_feedback"("studentId");

ALTER TABLE "bootcamp_feedback" ADD CONSTRAINT "bootcamp_feedback_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bootcamp_feedback" ADD CONSTRAINT "bootcamp_feedback_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bootcamp_feedback" ADD CONSTRAINT "bootcamp_feedback_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
