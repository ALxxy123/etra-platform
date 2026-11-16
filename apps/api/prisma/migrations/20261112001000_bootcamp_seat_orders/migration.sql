CREATE TABLE "bootcamp_seat_orders" (
    "id" UUID PRIMARY KEY,
    "buyerId" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "courseId" UUID NOT NULL REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "paymentId" UUID NOT NULL UNIQUE REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "requestId" UUID NOT NULL,
    "organization" VARCHAR(120),
    "courseTitle" TEXT NOT NULL,
    "unitMinor" BIGINT NOT NULL CHECK ("unitMinor" > 0),
    "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 20),
    "remaining" INTEGER NOT NULL CHECK ("remaining" BETWEEN 0 AND "quantity"),
    "readyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "bootcamp_seat_orders_buyerId_requestId_key" ON "bootcamp_seat_orders"("buyerId", "requestId");
CREATE INDEX "bootcamp_seat_orders_buyerId_createdAt_idx" ON "bootcamp_seat_orders"("buyerId", "createdAt");
CREATE INDEX "bootcamp_seat_orders_courseId_idx" ON "bootcamp_seat_orders"("courseId");

CREATE TABLE "bootcamp_seat_invites" (
    "id" UUID PRIMARY KEY,
    "orderId" UUID NOT NULL REFERENCES "bootcamp_seat_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "email" VARCHAR(254) NOT NULL,
    "tokenHash" CHAR(64) NOT NULL UNIQUE,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "claimedAt" TIMESTAMP(3),
    "grantId" UUID UNIQUE REFERENCES "access_grants"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bootcamp_seat_invites_terminal_check" CHECK (NOT ("claimedAt" IS NOT NULL AND "revokedAt" IS NOT NULL))
);
CREATE INDEX "bootcamp_seat_invites_orderId_createdAt_idx" ON "bootcamp_seat_invites"("orderId", "createdAt");
