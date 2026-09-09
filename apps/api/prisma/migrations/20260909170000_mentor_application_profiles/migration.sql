ALTER TABLE "mentor_applications"
 ADD COLUMN "city" TEXT,
 ADD COLUMN "qualification" TEXT,
 ADD COLUMN "weeklyHours" INTEGER,
 ADD COLUMN "topics" TEXT,
 ADD COLUMN "teachingExperience" TEXT,
 ADD COLUMN "cvFileName" TEXT,
 ADD COLUMN "shortlisted" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "rating" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "internalNote" TEXT,
 ADD COLUMN "triagedById" UUID,
 ADD COLUMN "triagedAt" TIMESTAMP(3);
CREATE TABLE "mentor_application_cvs" (
 "applicationId" UUID PRIMARY KEY REFERENCES "mentor_applications"("id") ON DELETE CASCADE,
 "data" BYTEA NOT NULL
);
ALTER TABLE "mentor_applications" ADD CONSTRAINT "mentor_rating_range" CHECK ("rating" BETWEEN 0 AND 5);
ALTER TABLE "mentor_applications" ADD CONSTRAINT "mentor_weekly_hours_range" CHECK ("weeklyHours" IS NULL OR "weeklyHours" BETWEEN 1 AND 40);
