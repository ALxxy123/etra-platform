-- المدوّنة: كتابة المرشدين بمراجعة الأدمن، ومتن بالكتل، ومقال مميّز.
ALTER TYPE "PostStatus" ADD VALUE IF NOT EXISTS 'PENDING_REVIEW';
ALTER TYPE "PostStatus" ADD VALUE IF NOT EXISTS 'CHANGES_REQUESTED';

ALTER TABLE "blog_posts"
  ADD COLUMN "blocks" JSONB,
  ADD COLUMN "isFeatured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "submittedAt" TIMESTAMP(3),
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedById" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "revision" JSONB,
  ADD COLUMN "revisionSubmittedAt" TIMESTAMP(3),
  ADD COLUMN "revisionNote" TEXT;

CREATE INDEX "blog_posts_isFeatured_idx" ON "blog_posts"("isFeatured");
