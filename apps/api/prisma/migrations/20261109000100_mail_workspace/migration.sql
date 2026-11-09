CREATE TABLE "mail_workspace_messages" (
  "id" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "subject" TEXT NOT NULL DEFAULT '',
  "content" JSONB NOT NULL,
  "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "state" TEXT NOT NULL DEFAULT 'DRAFT',
  "revision" INTEGER NOT NULL DEFAULT 0,
  "sender" TEXT,
  "html" TEXT,
  "text" TEXT,
  "queuedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mail_workspace_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mail_workspace_messages_state_check" CHECK ("state" IN ('DRAFT', 'QUEUED'))
);
CREATE TABLE "mail_workspace_deliveries" (
  "id" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "claimedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mail_workspace_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "mail_workspace_deliveries_status_check" CHECK ("status" IN ('PENDING', 'SENDING', 'SENT', 'FAILED', 'UNCERTAIN')),
  CONSTRAINT "mail_workspace_deliveries_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "mail_workspace_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "mail_workspace_messages_state_createdAt_idx" ON "mail_workspace_messages"("state", "createdAt");
CREATE UNIQUE INDEX "mail_workspace_deliveries_messageId_email_key" ON "mail_workspace_deliveries"("messageId", "email");
CREATE INDEX "mail_workspace_deliveries_status_claimedAt_idx" ON "mail_workspace_deliveries"("status", "claimedAt");
