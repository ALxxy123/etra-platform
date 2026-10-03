ALTER TABLE "certificates"
  ADD COLUMN "documentSnapshot" JSONB,
  ADD COLUMN "attachedPdf" BYTEA,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'GENERATED',
  ADD COLUMN "uploadedById" UUID;
