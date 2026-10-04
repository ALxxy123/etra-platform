-- برنامج السفراء: طلبات الانضمام، مبيعات الإحالة، عمولات الشرائح الشهرية،
-- وبيانات الصرف. إضافات فقط — لا يُعدَّل عمود قائم ولا يُحذف.

-- CreateEnum
CREATE TYPE "AmbassadorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AmbassadorSaleStatus" AS ENUM ('ACTIVE', 'VOIDED');

-- AlterTable
ALTER TABLE "ambassador_payouts" ADD COLUMN     "accountName" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "iban" TEXT,
ADD COLUMN     "note" TEXT;

-- AlterTable
ALTER TABLE "ambassador_profiles" ADD COLUMN     "payoutAccountName" TEXT,
ADD COLUMN     "payoutBankName" TEXT,
ADD COLUMN     "payoutIban" TEXT;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "ambassadorEligible" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "ambassador_applications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "city" TEXT,
    "channels" TEXT NOT NULL,
    "audienceSize" TEXT,
    "motivation" TEXT NOT NULL,
    "status" "AmbassadorApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambassador_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_sales" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "buyerId" UUID NOT NULL,
    "courseId" UUID,
    "amount" DECIMAL(10,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "status" "AmbassadorSaleStatus" NOT NULL DEFAULT 'ACTIVE',
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_earnings" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "qualifiedSales" INTEGER NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_earnings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ambassador_applications_userId_idx" ON "ambassador_applications"("userId");

-- CreateIndex
CREATE INDEX "ambassador_applications_status_idx" ON "ambassador_applications"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_sales_paymentId_key" ON "ambassador_sales"("paymentId");

-- CreateIndex
CREATE INDEX "ambassador_sales_ambassadorId_paidAt_idx" ON "ambassador_sales"("ambassadorId", "paidAt");

-- CreateIndex
CREATE INDEX "ambassador_sales_status_idx" ON "ambassador_sales"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_earnings_ambassadorId_period_key" ON "ambassador_earnings"("ambassadorId", "period");

-- AddForeignKey
ALTER TABLE "ambassador_applications" ADD CONSTRAINT "ambassador_applications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_sales" ADD CONSTRAINT "ambassador_sales_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_sales" ADD CONSTRAINT "ambassador_sales_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_earnings" ADD CONSTRAINT "ambassador_earnings_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
