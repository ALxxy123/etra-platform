-- «إرشاد إترا» (Guidance V2) — الكتالوج: المسارات وإصداراتها ومحتواها وسجلّ التدقيق.
-- إضافية بالكامل: جداول وأنواع جديدة فقط، ولا مساس بأي جدول قائم —
-- فالكود المنشور حالياً يعمل عليها كما هو. التراجع: docs/guidance/migrations/20260930090000_guidance_catalog.rollback.sql

-- CreateEnum
CREATE TYPE "GuidanceContentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'DEPRECATED');

-- CreateEnum
CREATE TYPE "GuidanceTrackFamily" AS ENUM ('AI', 'DATA_ANALYTICS', 'UX_UI', 'PROGRAMMING', 'NETWORKS', 'CLOUD_INFRA', 'CYBERSECURITY');

-- CreateEnum
CREATE TYPE "GuidanceEvidenceType" AS ENUM ('CODE', 'GIT_COMMIT', 'FILE', 'NOTEBOOK', 'DATASET', 'DASHBOARD', 'DESIGN', 'NETWORK_CONFIG', 'ARCHITECTURE_DOC', 'LAB_RESULT', 'DEMO_RECORDING', 'DEMO_LINK');

-- CreateTable
CREATE TABLE "guidance_tracks" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "family" "GuidanceTrackFamily" NOT NULL,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_skills" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_versions" (
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GuidanceContentStatus" NOT NULL DEFAULT 'DRAFT',
    "changeNote" TEXT,
    "reviewNote" TEXT,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "deprecatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_track_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_levels" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_track_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_skills" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "levelId" UUID,
    "targetLevel" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_track_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_skill_prerequisites" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "requiresSkillId" UUID NOT NULL,

    CONSTRAINT "guidance_skill_prerequisites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_rubrics" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "passingScore" INTEGER NOT NULL,

    CONSTRAINT "guidance_rubrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_rubric_criteria" (
    "id" UUID NOT NULL,
    "rubricId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" INTEGER NOT NULL,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_rubric_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_milestones" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "levelId" UUID,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "problem" TEXT NOT NULL,
    "expectedOutput" TEXT NOT NULL,
    "concept" TEXT,
    "demo" TEXT,
    "practice" TEXT,
    "acceptanceCriteria" TEXT NOT NULL,
    "mentorInsight" TEXT,
    "estimatedHours" INTEGER NOT NULL,
    "evidenceTypes" "GuidanceEvidenceType"[],
    "rubricId" UUID,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "resources" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "guidance_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_milestone_skills" (
    "milestoneId" UUID NOT NULL,
    "skillId" UUID NOT NULL,

    CONSTRAINT "guidance_milestone_skills_pkey" PRIMARY KEY ("milestoneId","skillId")
);

-- CreateTable
CREATE TABLE "guidance_challenges" (
    "id" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "evidenceTypes" "GuidanceEvidenceType"[],
    "rubricId" UUID,
    "isBaseline" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "guidance_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_audits" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guidance_tracks_slug_idx" ON "guidance_tracks"("slug");

-- CreateIndex
CREATE INDEX "guidance_tracks_deletedAt_idx" ON "guidance_tracks"("deletedAt");

-- CreateIndex
CREATE INDEX "guidance_skills_slug_idx" ON "guidance_skills"("slug");

-- CreateIndex
CREATE INDEX "guidance_skills_deletedAt_idx" ON "guidance_skills"("deletedAt");

-- CreateIndex
CREATE INDEX "guidance_track_versions_status_idx" ON "guidance_track_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_versions_trackId_version_key" ON "guidance_track_versions"("trackId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_levels_versionId_key_key" ON "guidance_track_levels"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_levels_versionId_position_key" ON "guidance_track_levels"("versionId", "position");

-- CreateIndex
CREATE INDEX "guidance_track_skills_skillId_idx" ON "guidance_track_skills"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_skills_versionId_skillId_key" ON "guidance_track_skills"("versionId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_skill_prerequisites_versionId_skillId_requiresSkil_key" ON "guidance_skill_prerequisites"("versionId", "skillId", "requiresSkillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_rubrics_versionId_key_key" ON "guidance_rubrics"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_rubric_criteria_rubricId_position_key" ON "guidance_rubric_criteria"("rubricId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_milestones_versionId_key_key" ON "guidance_milestones"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_milestones_versionId_position_key" ON "guidance_milestones"("versionId", "position");

-- CreateIndex
CREATE INDEX "guidance_milestone_skills_skillId_idx" ON "guidance_milestone_skills"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_challenges_milestoneId_key_key" ON "guidance_challenges"("milestoneId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_challenges_milestoneId_position_key" ON "guidance_challenges"("milestoneId", "position");

-- CreateIndex
CREATE INDEX "guidance_audits_entityType_entityId_createdAt_idx" ON "guidance_audits"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_audits_actorId_createdAt_idx" ON "guidance_audits"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_levels" ADD CONSTRAINT "guidance_track_levels_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "guidance_track_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_requiresSkillId_fkey" FOREIGN KEY ("requiresSkillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_rubrics" ADD CONSTRAINT "guidance_rubrics_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_rubric_criteria" ADD CONSTRAINT "guidance_rubric_criteria_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "guidance_track_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestone_skills" ADD CONSTRAINT "guidance_milestone_skills_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestone_skills" ADD CONSTRAINT "guidance_milestone_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_challenges" ADD CONSTRAINT "guidance_challenges_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_challenges" ADD CONSTRAINT "guidance_challenges_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_audits" ADD CONSTRAINT "guidance_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───── مكتوب يدوياً: ما لا يعبّر عنه Prisma ─────

-- slug فريد بين غير المحذوفة فقط: الحذف الناعم يحرّر الاسم للاستعمال من جديد،
-- والمعرّف (id) يبقى ثابتاً للتاريخ.
CREATE UNIQUE INDEX "guidance_tracks_slug_active_key" ON "guidance_tracks"("slug") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "guidance_skills_slug_active_key" ON "guidance_skills"("slug") WHERE "deletedAt" IS NULL;

-- إصدار منشور واحد لكل مسار، وإصدار مفتوح (تحرير أو مراجعة) واحد لكل مسار.
CREATE UNIQUE INDEX "guidance_track_versions_one_published" ON "guidance_track_versions"("trackId") WHERE "status" = 'PUBLISHED';
CREATE UNIQUE INDEX "guidance_track_versions_one_open" ON "guidance_track_versions"("trackId") WHERE "status" IN ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED');

-- قيود صفّ واحد (لا تعتمد على صفوف أخرى).
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_version_positive" CHECK ("version" > 0);
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_target_level_range" CHECK ("targetLevel" BETWEEN 1 AND 5);
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_not_self" CHECK ("skillId" <> "requiresSkillId");
ALTER TABLE "guidance_rubrics" ADD CONSTRAINT "guidance_rubrics_passing_score_range" CHECK ("passingScore" BETWEEN 1 AND 100);
ALTER TABLE "guidance_rubric_criteria" ADD CONSTRAINT "guidance_rubric_criteria_weight_range" CHECK ("weight" BETWEEN 1 AND 100);
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_hours_positive" CHECK ("estimatedHours" > 0);
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_evidence_required" CHECK (cardinality("evidenceTypes") >= 1);
ALTER TABLE "guidance_challenges" ADD CONSTRAINT "guidance_challenges_evidence_required" CHECK (cardinality("evidenceTypes") >= 1);
