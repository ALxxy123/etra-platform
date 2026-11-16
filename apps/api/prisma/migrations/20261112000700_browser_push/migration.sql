CREATE TABLE "browser_push_subscriptions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "endpoint" VARCHAR(1800) NOT NULL,
    "p256dh" VARCHAR(90) NOT NULL,
    "auth" VARCHAR(24) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "browser_push_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "browser_push_subscriptions_endpoint_key" ON "browser_push_subscriptions"("endpoint");
CREATE INDEX "browser_push_subscriptions_userId_idx" ON "browser_push_subscriptions"("userId");
ALTER TABLE "browser_push_subscriptions" ADD CONSTRAINT "browser_push_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD COLUMN "browserPushDueAt" TIMESTAMP(3);
CREATE INDEX "notifications_browser_push_due_idx" ON "notifications"("browserPushDueAt") WHERE "browserPushDueAt" IS NOT NULL;
