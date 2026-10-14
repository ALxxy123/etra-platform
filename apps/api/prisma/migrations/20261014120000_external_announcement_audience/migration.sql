ALTER TABLE "announcements"
  ADD COLUMN "externalAudience" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "externalRecipients" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "announcement_deliveries"
  ALTER COLUMN "userId" DROP NOT NULL,
  ADD COLUMN "recipientEmail" TEXT,
  ADD COLUMN "recipientName" TEXT;
CREATE UNIQUE INDEX "announcement_deliveries_announcementId_recipientEmail_key"
  ON "announcement_deliveries"("announcementId", "recipientEmail");
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_delivery_recipient_check"
  CHECK (("userId" IS NOT NULL AND "recipientEmail" IS NULL) OR
         ("userId" IS NULL AND "recipientEmail" IS NOT NULL));
CREATE TABLE "external_marketing_opt_outs" (
  "email" TEXT NOT NULL PRIMARY KEY,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
