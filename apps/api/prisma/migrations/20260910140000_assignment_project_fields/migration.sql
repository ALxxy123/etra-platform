CREATE TYPE "AssignmentKind" AS ENUM ('HOMEWORK', 'PROJECT');

ALTER TABLE "assignments"
  ADD COLUMN "kind" "AssignmentKind" NOT NULL DEFAULT 'HOMEWORK',
  ADD COLUMN "isRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "requirements" TEXT,
  ADD COLUMN "deliverables" TEXT,
  ADD COLUMN "rubric" TEXT;
