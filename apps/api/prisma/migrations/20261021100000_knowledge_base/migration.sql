-- المرحلة 3B: قاعدة معرفة مساعد الدعم. إضافية فقط: أنواع وجداول وفهارس جديدة، بلا مساس بأي جدول قائم.
-- (استُبعدت عمداً أربع عبارات ولّدها Prisma لانحراف سابق في مفتاحين أجنبيين قائمين: mentor_application_cvs و student_proof_files؛ ليست من هذا التغيير.)

-- CreateEnum
CREATE TYPE "KnowledgeCategory" AS ENUM ('CONTACT', 'COMPANY', 'POLICY_LEGAL', 'POLICY_FINANCIAL', 'PROCESS', 'FAQ', 'SERVICE');

-- CreateEnum
CREATE TYPE "KnowledgeSensitivity" AS ENUM ('PUBLIC_INFO', 'FINANCIAL_LEGAL');

-- CreateEnum
CREATE TYPE "KnowledgeRevisionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "KnowledgeSourceKind" AS ENUM ('MANUAL', 'PUBLIC_SITE_SYNC', 'REPOSITORY_EXTRACT');

-- CreateEnum
CREATE TYPE "KnowledgeAuditAction" AS ENUM ('DRAFT_CREATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PUBLISHED', 'ARCHIVED', 'SOURCE_VERIFIED', 'SOURCE_CHANGED', 'SYNC_SKIPPED');

-- CreateTable
CREATE TABLE "knowledge_entries" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'ar',
    "category" "KnowledgeCategory" NOT NULL,
    "sensitivity" "KnowledgeSensitivity" NOT NULL,
    "publishedRevisionId" UUID,
    "divergedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_revisions" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sourceKind" "KnowledgeSourceKind" NOT NULL,
    "sourceUrl" TEXT,
    "sourceRef" TEXT,
    "contentHash" TEXT NOT NULL,
    "status" "KnowledgeRevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "lastVerifiedAt" TIMESTAMP(3),
    "contentFlags" TEXT[],
    "acknowledgedFlags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_audit_events" (
    "id" UUID NOT NULL,
    "entryId" UUID,
    "revisionId" UUID,
    "action" "KnowledgeAuditAction" NOT NULL,
    "actorId" UUID,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entries_publishedRevisionId_key" ON "knowledge_entries"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "knowledge_entries_category_locale_idx" ON "knowledge_entries"("category", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entries_key_locale_key" ON "knowledge_entries"("key", "locale");

-- CreateIndex
CREATE INDEX "knowledge_revisions_entryId_status_idx" ON "knowledge_revisions"("entryId", "status");

-- CreateIndex
CREATE INDEX "knowledge_revisions_contentHash_idx" ON "knowledge_revisions"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_revisions_entryId_version_key" ON "knowledge_revisions"("entryId", "version");

-- CreateIndex
CREATE INDEX "knowledge_audit_events_entryId_createdAt_idx" ON "knowledge_audit_events"("entryId", "createdAt");

-- CreateIndex
CREATE INDEX "knowledge_audit_events_action_createdAt_idx" ON "knowledge_audit_events"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "knowledge_entries" ADD CONSTRAINT "knowledge_entries_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "knowledge_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_revisions" ADD CONSTRAINT "knowledge_revisions_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "knowledge_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_audit_events" ADD CONSTRAINT "knowledge_audit_events_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "knowledge_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Append-only audit trail, enforced by the database itself (not only by application code).
-- The restricted application role holds UPDATE/DELETE on every public table after the boot-time grant, so a
-- revoke would be undone at the next start; a trigger fires for every role instead. The ONLY change allowed
-- is the one the foreign key performs when an entry is deleted: detaching the row (entryId -> NULL) with every
-- other column unchanged. Any other UPDATE, and every DELETE, is refused.
-- (Triggers are not part of Prisma's model, so `migrate diff` does not see them; this block cannot cause drift.)
CREATE FUNCTION "knowledge_audit_events_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD."entryId" IS NOT NULL AND NEW."entryId" IS NULL
     AND NEW."id" = OLD."id"
     AND NEW."revisionId" IS NOT DISTINCT FROM OLD."revisionId"
     AND NEW."action" = OLD."action"
     AND NEW."actorId" IS NOT DISTINCT FROM OLD."actorId"
     AND NEW."detail" = OLD."detail"
     AND NEW."createdAt" = OLD."createdAt" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'knowledge_audit_events is append-only (% refused)', TG_OP USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "knowledge_audit_events_append_only"
BEFORE UPDATE OR DELETE ON "knowledge_audit_events"
FOR EACH ROW EXECUTE FUNCTION "knowledge_audit_events_append_only"();
