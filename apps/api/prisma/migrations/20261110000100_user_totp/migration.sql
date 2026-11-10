-- التحقق بخطوتين بتطبيق مصادقة (TOTP). إضافة فقط: جدول جديد بلا مساس بجداول قائمة.
CREATE TABLE "user_totp" (
  "userId" UUID NOT NULL,
  "secretEnc" TEXT NOT NULL,
  "enabledAt" TIMESTAMP(3),
  "lastUsedStep" INTEGER,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "recoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_totp_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "user_totp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
