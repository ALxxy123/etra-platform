-- Private Guidance + monthly contracts. Additive; no production application by this task.
BEGIN;
-- CreateEnum
CREATE TYPE "GuidanceBillingModel" AS ENUM ('LEGACY_FIXED_TERM', 'MONTHLY');

-- CreateEnum
CREATE TYPE "GuidanceSubscriptionStatus" AS ENUM ('ACTIVE', 'FROZEN', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GuidanceBillingPeriodStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'REFUNDED');

-- AlterTable
ALTER TABLE "guidance_tracks" ADD COLUMN     "domainId" UUID,
ADD COLUMN     "emergencyDisabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emergencyReason" TEXT,
ADD COLUMN     "launchState" TEXT NOT NULL DEFAULT 'PREPARATION';

-- AlterTable
ALTER TABLE "guidance_questions" ADD COLUMN     "trackVersionId" UUID;

-- AlterTable
ALTER TABLE "guidance_package_versions" ADD COLUMN     "billingModel" "GuidanceBillingModel" NOT NULL DEFAULT 'LEGACY_FIXED_TERM',
ADD COLUMN     "creditRolloverPolicy" TEXT,
ADD COLUMN     "perTrackOffers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "perTrackPrices" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "guidance_enrollments" ADD COLUMN     "accessOrigin" TEXT NOT NULL DEFAULT 'PURCHASE';

-- AlterTable
ALTER TABLE "guidance_enrollment_payments" ADD COLUMN     "billingPeriodId" UUID;

-- AlterTable
ALTER TABLE "guidance_mentor_tracks" ADD COLUMN     "maxActive" INTEGER;

-- AlterTable
ALTER TABLE "guidance_submissions" ADD COLUMN     "reviewDueAt" TIMESTAMP(3),
ADD COLUMN     "reviewSlaSnapshot" JSONB;

-- AlterTable
ALTER TABLE "guidance_inquiries" ADD COLUMN     "businessCalendar" JSONB;

-- CreateTable
CREATE TABLE "guidance_domains" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_access_grants" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "packageVersionId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "requestKey" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT NOT NULL,
    "grantedById" UUID NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_content_assets" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "milestoneKey" TEXT,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'LEARNER',
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_content_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_subscription_requests" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "decisionReason" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "frozenAt" TIMESTAMP(3),
    "resumedAt" TIMESTAMP(3),
    "remainingMilliseconds" BIGINT,
    "previousEnrollmentStatus" TEXT,
    "paymentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_subscription_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_subscriptions" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "status" "GuidanceSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "renewalMode" TEXT NOT NULL DEFAULT 'MANUAL',
    "creditRolloverPolicy" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "graceEndsAt" TIMESTAMP(3),
    "billingAnchorDay" INTEGER NOT NULL,
    "packageVersionId" UUID NOT NULL,
    "entitlementSnapshot" JSONB NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "currentPeriodId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_billing_periods" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "paymentId" UUID,
    "sequence" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL,
    "creditRolloverPolicy" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "status" "GuidanceBillingPeriodStatus" NOT NULL DEFAULT 'PENDING',
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "entitlementSnapshot" JSONB NOT NULL,
    "packageVersionId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "guidance_billing_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guidance_domains_slug_key" ON "guidance_domains"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_access_grants_enrollmentId_key" ON "guidance_access_grants"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_access_grants_requestKey_key" ON "guidance_access_grants"("requestKey");

-- CreateIndex
CREATE INDEX "guidance_access_grants_userId_trackId_status_idx" ON "guidance_access_grants"("userId", "trackId", "status");

-- CreateIndex
CREATE INDEX "guidance_content_assets_versionId_visibility_idx" ON "guidance_content_assets"("versionId", "visibility");

-- CreateIndex
CREATE INDEX "guidance_content_assets_versionId_milestoneKey_idx" ON "guidance_content_assets"("versionId", "milestoneKey");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_subscription_requests_requestKey_key" ON "guidance_subscription_requests"("requestKey");

-- CreateIndex
CREATE INDEX "guidance_subscription_requests_enrollmentId_kind_status_idx" ON "guidance_subscription_requests"("enrollmentId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_subscriptions_enrollmentId_key" ON "guidance_subscriptions"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_subscriptions_currentPeriodId_key" ON "guidance_subscriptions"("currentPeriodId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_billing_periods_paymentId_key" ON "guidance_billing_periods"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_billing_periods_idempotencyKey_key" ON "guidance_billing_periods"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_billing_periods_subscriptionId_sequence_key" ON "guidance_billing_periods"("subscriptionId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollment_payments_billingPeriodId_key" ON "guidance_enrollment_payments"("billingPeriodId");

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_packageVersionId_fkey" FOREIGN KEY ("packageVersionId") REFERENCES "guidance_package_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_access_grants" ADD CONSTRAINT "guidance_access_grants_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_content_assets" ADD CONSTRAINT "guidance_content_assets_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_content_assets" ADD CONSTRAINT "guidance_content_assets_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscription_requests" ADD CONSTRAINT "guidance_subscription_requests_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscription_requests" ADD CONSTRAINT "guidance_subscription_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscription_requests" ADD CONSTRAINT "guidance_subscription_requests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscription_requests" ADD CONSTRAINT "guidance_subscription_requests_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscriptions" ADD CONSTRAINT "guidance_subscriptions_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscriptions" ADD CONSTRAINT "guidance_subscriptions_packageVersionId_fkey" FOREIGN KEY ("packageVersionId") REFERENCES "guidance_package_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_subscriptions" ADD CONSTRAINT "guidance_subscriptions_currentPeriodId_fkey" FOREIGN KEY ("currentPeriodId") REFERENCES "guidance_billing_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_billing_periods" ADD CONSTRAINT "guidance_billing_periods_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_billing_periods" ADD CONSTRAINT "guidance_billing_periods_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "guidance_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_billing_periods" ADD CONSTRAINT "guidance_billing_periods_packageVersionId_fkey" FOREIGN KEY ("packageVersionId") REFERENCES "guidance_package_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_billing_periods" ADD CONSTRAINT "guidance_billing_periods_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_tracks" ADD CONSTRAINT "guidance_tracks_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "guidance_domains"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_questions" ADD CONSTRAINT "guidance_questions_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_billingPeriodId_fkey" FOREIGN KEY ("billingPeriodId") REFERENCES "guidance_billing_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- New contracts only. Existing sold snapshots, progress and financial rows are not rewritten.
-- Preserve the paid-enrollment invariant while permitting explicit nonfinancial grants.
ALTER TABLE guidance_enrollments DROP CONSTRAINT guidance_enrollments_paid_beyond_pending;
ALTER TABLE guidance_enrollments ADD CONSTRAINT guidance_enrollments_paid_beyond_pending
  CHECK ("accessOrigin" = 'INTERNAL_GRANT' OR status IN ('PENDING_PAYMENT', 'CANCELLED') OR "paidAt" IS NOT NULL);
ALTER TABLE guidance_enrollments ADD CONSTRAINT guidance_enrollments_access_origin
  CHECK ("accessOrigin" IN ('PURCHASE', 'INTERNAL_GRANT'));
ALTER TABLE guidance_enrollments ADD CONSTRAINT guidance_enrollments_grant_not_sale
  CHECK ("accessOrigin" <> 'INTERNAL_GRANT' OR ("paidAt" IS NULL AND price IS NULL));
ALTER TABLE guidance_tracks ADD CONSTRAINT guidance_tracks_launch_state
  CHECK ("launchState" IN ('PREPARATION', 'PRIVATE', 'OPEN', 'ENROLLMENT_PAUSED'));
ALTER TABLE guidance_tracks ADD CONSTRAINT guidance_tracks_emergency_reason
  CHECK (NOT "emergencyDisabled" OR ("emergencyReason" IS NOT NULL AND length(btrim("emergencyReason")) >= 3));
ALTER TABLE guidance_mentor_tracks ADD CONSTRAINT guidance_mentor_tracks_capacity
  CHECK ("maxActive" IS NULL OR "maxActive" >= 0);
ALTER TABLE guidance_package_versions ADD CONSTRAINT guidance_package_track_prices_array
  CHECK (jsonb_typeof("perTrackPrices") = 'array');
ALTER TABLE guidance_package_versions ADD CONSTRAINT guidance_package_track_offers_array
  CHECK (jsonb_typeof("perTrackOffers") = 'array');
ALTER TABLE guidance_package_versions ADD CONSTRAINT guidance_package_rollover_policy
  CHECK ("creditRolloverPolicy" IS NULL OR "creditRolloverPolicy" IN ('EXPIRE_UNUSED', 'CARRY_OVER'));

ALTER TABLE guidance_access_grants ADD CONSTRAINT guidance_access_grants_dates CHECK ("endsAt" > "startsAt");
ALTER TABLE guidance_access_grants ADD CONSTRAINT guidance_access_grants_status CHECK (status IN ('ACTIVE', 'REVOKED'));
ALTER TABLE guidance_access_grants ADD CONSTRAINT guidance_access_grants_revocation
  CHECK ((status = 'ACTIVE' AND "revokedAt" IS NULL AND "revokedById" IS NULL)
    OR (status = 'REVOKED' AND "revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL));
ALTER TABLE guidance_access_grants ADD CONSTRAINT guidance_access_grants_reason CHECK (length(btrim(reason)) >= 3);
CREATE UNIQUE INDEX guidance_access_grants_one_active ON guidance_access_grants ("userId", "trackId") WHERE status = 'ACTIVE';

ALTER TABLE guidance_content_assets ADD CONSTRAINT guidance_content_assets_visibility CHECK (visibility IN ('LEARNER', 'STAFF'));
ALTER TABLE guidance_content_assets ADD CONSTRAINT guidance_content_assets_size CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 20971520 AND octet_length(data) = "sizeBytes");
ALTER TABLE guidance_content_assets ADD CONSTRAINT guidance_content_assets_hash CHECK (sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE guidance_content_assets ADD CONSTRAINT guidance_content_assets_type CHECK ("contentType" IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4'));
ALTER TABLE guidance_content_assets ADD CONSTRAINT guidance_content_assets_milestone_key CHECK ("milestoneKey" IS NULL OR (length("milestoneKey") <= 100 AND "milestoneKey" ~ '^[a-zA-Z0-9_-]+$'));

ALTER TABLE guidance_subscription_requests ADD CONSTRAINT guidance_subscription_requests_kind CHECK (kind IN ('FREEZE', 'REFUND'));
ALTER TABLE guidance_subscription_requests ADD CONSTRAINT guidance_subscription_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'RESUMED', 'PROCESSING', 'REFUNDED', 'FAILED'));
ALTER TABLE guidance_subscription_requests ADD CONSTRAINT guidance_subscription_requests_remaining CHECK ("remainingMilliseconds" IS NULL OR "remainingMilliseconds" >= 0);
ALTER TABLE guidance_subscription_requests ADD CONSTRAINT guidance_subscription_requests_decision
  CHECK ((status = 'PENDING' AND "decidedAt" IS NULL AND "decidedById" IS NULL)
    OR (status <> 'PENDING' AND "decidedAt" IS NOT NULL AND "decidedById" IS NOT NULL AND "decisionReason" IS NOT NULL AND length(btrim("decisionReason")) >= 3));
ALTER TABLE guidance_subscription_requests ADD CONSTRAINT guidance_subscription_requests_resume CHECK (status <> 'RESUMED' OR (kind = 'FREEZE' AND "resumedAt" IS NOT NULL));
CREATE UNIQUE INDEX guidance_subscription_requests_one_open ON guidance_subscription_requests ("enrollmentId") WHERE status IN ('PENDING', 'APPROVED', 'PROCESSING');

ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_anchor CHECK ("billingAnchorDay" BETWEEN 1 AND 31);
-- Automatic debits require a separate verified provider/consent implementation before this gate changes.
ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_manual_only CHECK ("renewalMode" = 'MANUAL');
ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_price CHECK (price >= 0);
ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_dates CHECK (("startsAt" IS NULL AND "endsAt" IS NULL) OR ("startsAt" IS NOT NULL AND "endsAt" IS NOT NULL AND "endsAt" > "startsAt"));
ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_grace CHECK ("graceEndsAt" IS NULL OR ("endsAt" IS NOT NULL AND "graceEndsAt" = "endsAt" + interval '3 days'));
ALTER TABLE guidance_subscriptions ADD CONSTRAINT guidance_subscription_rollover CHECK ("creditRolloverPolicy" IS NULL OR "creditRolloverPolicy" IN ('EXPIRE_UNUSED', 'CARRY_OVER'));
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_sequence CHECK (sequence >= 1);
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_purpose CHECK (purpose IN ('INITIAL', 'RENEWAL', 'TRIAL'));
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_price CHECK (price >= 0);
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_dates CHECK (("startsAt" IS NULL AND "endsAt" IS NULL) OR ("startsAt" IS NOT NULL AND "endsAt" IS NOT NULL AND "endsAt" > "startsAt"));
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_active CHECK (status <> 'ACTIVE' OR ("startsAt" IS NOT NULL AND "endsAt" IS NOT NULL AND (purpose = 'TRIAL' OR ("paidAt" IS NOT NULL AND "paymentId" IS NOT NULL))));
ALTER TABLE guidance_billing_periods ADD CONSTRAINT guidance_period_rollover CHECK ("creditRolloverPolicy" IS NULL OR "creditRolloverPolicy" IN ('EXPIRE_UNUSED', 'CARRY_OVER'));
CREATE UNIQUE INDEX guidance_billing_periods_one_active ON guidance_billing_periods ("subscriptionId") WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX guidance_billing_periods_one_pending_renewal ON guidance_billing_periods ("subscriptionId") WHERE status = 'PENDING' AND purpose = 'RENEWAL';

CREATE FUNCTION guidance_private_grant_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'guidance access grant history is retained' USING ERRCODE = 'check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM guidance_enrollments e WHERE e.id = NEW."enrollmentId" AND e."userId" = NEW."userId" AND e."trackId" = NEW."trackId" AND e."packageVersionId" = NEW."packageVersionId" AND e."accessOrigin" = 'INTERNAL_GRANT' AND e."paidAt" IS NULL AND e.price IS NULL) THEN
    RAISE EXCEPTION 'guidance grant must match its nonfinancial enrollment' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW."userId", NEW."trackId", NEW."packageVersionId", NEW."enrollmentId", NEW."requestKey", NEW."startsAt", NEW.reason, NEW."grantedById", NEW."createdAt") IS DISTINCT FROM ROW(OLD.id, OLD."userId", OLD."trackId", OLD."packageVersionId", OLD."enrollmentId", OLD."requestKey", OLD."startsAt", OLD.reason, OLD."grantedById", OLD."createdAt")
      OR NEW."endsAt" < OLD."endsAt" OR (OLD.status = 'REVOKED' AND (NEW.status <> OLD.status OR NEW."endsAt" <> OLD."endsAt" OR NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt" OR NEW."revokedById" IS DISTINCT FROM OLD."revokedById")) THEN
      RAISE EXCEPTION 'guidance grant identity and revoked history are immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_private_grant_integrity BEFORE INSERT OR UPDATE OR DELETE ON guidance_access_grants FOR EACH ROW EXECUTE FUNCTION guidance_private_grant_integrity();

CREATE FUNCTION guidance_granted_enrollment_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."accessOrigin" = 'INTERNAL_GRANT' AND ROW(NEW.id, NEW."userId", NEW."trackId", NEW."trackVersionId", NEW."packageId", NEW."packageVersionId", NEW."accessOrigin", NEW."entitlementSnapshot", NEW."startsAt", NEW."createdAt") IS DISTINCT FROM ROW(OLD.id, OLD."userId", OLD."trackId", OLD."trackVersionId", OLD."packageId", OLD."packageVersionId", OLD."accessOrigin", OLD."entitlementSnapshot", OLD."startsAt", OLD."createdAt") THEN
    RAISE EXCEPTION 'granted enrollment identity and learning offer are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_granted_enrollment_identity BEFORE UPDATE ON guidance_enrollments FOR EACH ROW EXECUTE FUNCTION guidance_granted_enrollment_identity();

CREATE FUNCTION guidance_audits_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'guidance audit history is append only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER guidance_audits_append_only BEFORE UPDATE OR DELETE ON guidance_audits FOR EACH ROW EXECUTE FUNCTION guidance_audits_append_only();

CREATE FUNCTION guidance_content_asset_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE version_status text;
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'content asset bytes and audience are immutable; create a new asset' USING ERRCODE = 'check_violation'; END IF;
  SELECT status::text INTO version_status FROM guidance_track_versions WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD."versionId" ELSE NEW."versionId" END FOR UPDATE;
  IF version_status NOT IN ('DRAFT', 'CHANGES_REQUESTED') THEN RAISE EXCEPTION 'reviewed or published content assets are frozen' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_content_asset_frozen BEFORE INSERT OR UPDATE OR DELETE ON guidance_content_assets FOR EACH ROW EXECUTE FUNCTION guidance_content_asset_frozen();

CREATE FUNCTION guidance_published_offer_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (NEW.status NOT IN ('PUBLISHED', 'RETIRED') OR ROW(NEW.id, NEW."packageId", NEW.version, NEW.price, NEW.currency, NEW."domainPrices", NEW."durationWeeks", NEW."billingModel", NEW."perTrackPrices", NEW."perTrackOffers", NEW."creditRolloverPolicy", NEW.summary, NEW.outcome, NEW.entitlements, NEW."createdById", NEW."publishedById", NEW."publishedAt", NEW."createdAt") IS DISTINCT FROM ROW(OLD.id, OLD."packageId", OLD.version, OLD.price, OLD.currency, OLD."domainPrices", OLD."durationWeeks", OLD."billingModel", OLD."perTrackPrices", OLD."perTrackOffers", OLD."creditRolloverPolicy", OLD.summary, OLD.outcome, OLD.entitlements, OLD."createdById", OLD."publishedById", OLD."publishedAt", OLD."createdAt")) THEN
    RAISE EXCEPTION 'published guidance offer is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_published_offer_frozen BEFORE UPDATE ON guidance_package_versions FOR EACH ROW EXECUTE FUNCTION guidance_published_offer_frozen();

CREATE FUNCTION guidance_period_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'guidance billing history is retained' USING ERRCODE = 'check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM guidance_subscriptions s WHERE s.id = NEW."subscriptionId" AND s."enrollmentId" = NEW."enrollmentId" AND s."packageVersionId" = NEW."packageVersionId") THEN RAISE EXCEPTION 'billing period subscription mismatch' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'UPDATE' AND (ROW(NEW.id, NEW."enrollmentId", NEW."subscriptionId", NEW.sequence, NEW.purpose, NEW.price, NEW.currency, NEW."entitlementSnapshot", NEW."packageVersionId", NEW."creditRolloverPolicy", NEW."idempotencyKey", NEW."createdAt") IS DISTINCT FROM ROW(OLD.id, OLD."enrollmentId", OLD."subscriptionId", OLD.sequence, OLD.purpose, OLD.price, OLD.currency, OLD."entitlementSnapshot", OLD."packageVersionId", OLD."creditRolloverPolicy", OLD."idempotencyKey", OLD."createdAt") OR (OLD."paymentId" IS NOT NULL AND NEW."paymentId" IS DISTINCT FROM OLD."paymentId")) THEN RAISE EXCEPTION 'billing period offer snapshot is immutable' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_period_integrity BEFORE INSERT OR UPDATE OR DELETE ON guidance_billing_periods FOR EACH ROW EXECUTE FUNCTION guidance_period_integrity();

CREATE FUNCTION guidance_subscription_current_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."currentPeriodId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM guidance_billing_periods p WHERE p.id = NEW."currentPeriodId" AND p."subscriptionId" = NEW.id AND p."enrollmentId" = NEW."enrollmentId") THEN RAISE EXCEPTION 'current period belongs to a different subscription' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_subscription_current_period BEFORE INSERT OR UPDATE ON guidance_subscriptions FOR EACH ROW EXECUTE FUNCTION guidance_subscription_current_period();

CREATE FUNCTION guidance_subscription_request_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'guidance subscription request history is retained' USING ERRCODE = 'check_violation'; END IF;
  IF NOT EXISTS (SELECT 1 FROM guidance_enrollments e WHERE e.id = NEW."enrollmentId" AND e."userId" = NEW."userId") THEN RAISE EXCEPTION 'subscription request owner mismatch' USING ERRCODE = 'check_violation'; END IF;
  IF TG_OP = 'UPDATE' AND ROW(NEW.id, NEW."enrollmentId", NEW."userId", NEW.kind, NEW."requestKey", NEW.reason, NEW."paymentId", NEW."createdAt") IS DISTINCT FROM ROW(OLD.id, OLD."enrollmentId", OLD."userId", OLD.kind, OLD."requestKey", OLD.reason, OLD."paymentId", OLD."createdAt") THEN RAISE EXCEPTION 'subscription request identity is immutable' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_subscription_request_identity BEFORE INSERT OR UPDATE OR DELETE ON guidance_subscription_requests FOR EACH ROW EXECUTE FUNCTION guidance_subscription_request_identity();

ALTER TABLE guidance_billing_periods ADD COLUMN "holdExpiresAt" TIMESTAMP(3);
ALTER TABLE guidance_mentors DROP CONSTRAINT guidance_mentors_has_family;
COMMIT;


