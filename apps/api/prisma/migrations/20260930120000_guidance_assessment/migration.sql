-- «إرشاد إترا» — التقييم الذكي والتقرير المجاني: بنك الأسئلة، المحاولات بلقطاتها،
-- الإجابات، والنتائج. إضافية بالكامل: جداول جديدة، وعمود واحد بقيمة افتراضية
-- على جدول إرشاد (guidance_track_versions.requirements) — لا مساس بجداول المنصة.
-- التراجع: docs/guidance/migrations/20260930120000_guidance_assessment.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceQuestionKind" AS ENUM ('KNOWLEDGE', 'SCENARIO', 'EXPLORATION');

-- CreateEnum
CREATE TYPE "GuidanceAttemptStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "GuidanceAttemptStage" AS ENUM ('EXPLORATION', 'SKILLS');

-- AlterTable
ALTER TABLE "guidance_track_versions" ADD COLUMN     "requirements" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "guidance_questions" (
    "id" UUID NOT NULL,
    "kind" "GuidanceQuestionKind" NOT NULL,
    "skillId" UUID,
    "difficulty" INTEGER,
    "variantGroup" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_assessment_attempts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "GuidanceAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "stage" "GuidanceAttemptStage" NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "background" TEXT NOT NULL,
    "weeklyHours" INTEGER NOT NULL,
    "targetRole" TEXT,
    "chosenTrackId" UUID,
    "recommendedTrackId" UUID,
    "trackVersionId" UUID,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_assessment_answers" (
    "attemptId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "optionKey" TEXT NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_assessment_answers_pkey" PRIMARY KEY ("attemptId","questionId")
);

-- CreateTable
CREATE TABLE "guidance_assessment_results" (
    "id" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackVersionId" UUID NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "recommendedLevelKey" TEXT,
    "skills" JSONB NOT NULL,
    "brief" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_assessment_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_questions_skillId_archivedAt_idx" ON "guidance_questions"("skillId", "archivedAt");

-- CreateIndex
CREATE INDEX "guidance_questions_kind_archivedAt_idx" ON "guidance_questions"("kind", "archivedAt");

-- CreateIndex
CREATE INDEX "guidance_questions_variantGroup_idx" ON "guidance_questions"("variantGroup");

-- CreateIndex
CREATE INDEX "guidance_assessment_attempts_userId_status_idx" ON "guidance_assessment_attempts"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_assessment_attempts_userId_completedAt_idx" ON "guidance_assessment_attempts"("userId", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_assessment_results_attemptId_key" ON "guidance_assessment_results"("attemptId");

-- CreateIndex
CREATE INDEX "guidance_assessment_results_userId_createdAt_idx" ON "guidance_assessment_results"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "guidance_questions" ADD CONSTRAINT "guidance_questions_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_answers" ADD CONSTRAINT "guidance_assessment_answers_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "guidance_assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_answers" ADD CONSTRAINT "guidance_assessment_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "guidance_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "guidance_assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- محاولة جارية واحدة لكل مستخدم: تُستأنف ولا تتكاثر.
CREATE UNIQUE INDEX "guidance_assessment_attempts_one_in_progress" ON "guidance_assessment_attempts"("userId") WHERE "status" = 'IN_PROGRESS';

-- سؤال الاستكشاف بلا مهارة ولا مستوى، وسؤال المعرفة والسيناريو بهما.
ALTER TABLE "guidance_questions" ADD CONSTRAINT "guidance_questions_skill_matches_kind"
  CHECK (("kind" = 'EXPLORATION') = ("skillId" IS NULL) AND ("kind" = 'EXPLORATION') = ("difficulty" IS NULL));
ALTER TABLE "guidance_questions" ADD CONSTRAINT "guidance_questions_difficulty_range"
  CHECK ("difficulty" IS NULL OR "difficulty" BETWEEN 1 AND 5);
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_weekly_hours_range"
  CHECK ("weeklyHours" BETWEEN 1 AND 60);
-- المكتملة لها تاريخ إكمال، وغيرها بلا.
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_completed_consistent"
  CHECK (("status" = 'COMPLETED') = ("completedAt" IS NOT NULL));
