ALTER TYPE "PaymentProvider" ADD VALUE 'WALLET';


-- CreateTable
CREATE TABLE "student_wallets" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_accounts" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "student_wallet_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_journals" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "walletId" UUID NOT NULL,
    "businessKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "transactionId" BIGINT NOT NULL DEFAULT txid_current(),
    "type" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "signedAmountMinor" BIGINT NOT NULL,
    "balanceAfterMinor" BIGINT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_postings" (
    "id" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "debitMinor" BIGINT NOT NULL DEFAULT 0,
    "creditMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "student_wallet_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_lots" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "originalMinor" BIGINT NOT NULL,
    "availableMinor" BIGINT NOT NULL,
    "reservedMinor" BIGINT NOT NULL DEFAULT 0,
    "pendingMinor" BIGINT NOT NULL DEFAULT 0,
    "consumedMinor" BIGINT NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_lot_allocations" (
    "id" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "holdId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "student_wallet_lot_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_holds" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "nextReviewAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_wallet_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_adjustments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "approvedById" UUID,
    "businessKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SPECIAL',
    "amountMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "journalId" UUID,

    CONSTRAINT "student_wallet_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_audit" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_reconciliations" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "differences" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_orders" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "paymentId" UUID,
    "totalMinor" BIGINT NOT NULL,
    "walletMinor" BIGINT NOT NULL,
    "externalMinor" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "snapshot" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "holdId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_wallet_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_policy_changes" (
    "id" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "approvedById" UUID,
    "values" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "evidenceReference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "student_wallet_policy_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_outbox" (
    "id" UUID NOT NULL,
    "businessKey" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_cashback_awards" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "eligibleExternalMinor" BIGINT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "capMinor" BIGINT,
    "amountMinor" BIGINT NOT NULL,
    "reversedMinor" BIGINT NOT NULL DEFAULT 0,
    "recoveryMinor" BIGINT NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_cashback_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "student_wallets_userId_key" ON "student_wallets"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_accounts_walletId_category_bucket_key" ON "student_wallet_accounts"("walletId", "category", "bucket");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_journals_sequence_key" ON "student_wallet_journals"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_journals_businessKey_key" ON "student_wallet_journals"("businessKey");

-- CreateIndex
CREATE INDEX "student_wallet_journals_walletId_sequence_idx" ON "student_wallet_journals"("walletId", "sequence");

-- CreateIndex
CREATE INDEX "student_wallet_journals_sourceId_type_idx" ON "student_wallet_journals"("sourceId", "type");

-- CreateIndex
CREATE INDEX "student_wallet_postings_accountId_idx" ON "student_wallet_postings"("accountId");

-- CreateIndex
CREATE INDEX "student_wallet_lots_walletId_availableAt_createdAt_idx" ON "student_wallet_lots"("walletId", "availableAt", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_lot_allocations_holdId_kind_idx" ON "student_wallet_lot_allocations"("holdId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_holds_sourceId_key" ON "student_wallet_holds"("sourceId");

-- CreateIndex
CREATE INDEX "student_wallet_holds_status_nextReviewAt_idx" ON "student_wallet_holds"("status", "nextReviewAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_adjustments_businessKey_key" ON "student_wallet_adjustments"("businessKey");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_adjustments_journalId_key" ON "student_wallet_adjustments"("journalId");

-- CreateIndex
CREATE INDEX "student_wallet_adjustments_status_createdAt_idx" ON "student_wallet_adjustments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_audit_userId_createdAt_idx" ON "student_wallet_audit"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_reconciliations_walletId_createdAt_idx" ON "student_wallet_reconciliations"("walletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_paymentId_key" ON "student_wallet_orders"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_idempotencyKey_key" ON "student_wallet_orders"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_holdId_key" ON "student_wallet_orders"("holdId");

-- CreateIndex
CREATE INDEX "student_wallet_orders_userId_createdAt_idx" ON "student_wallet_orders"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_outbox_businessKey_key" ON "student_wallet_outbox"("businessKey");

-- CreateIndex
CREATE INDEX "student_wallet_outbox_deliveredAt_nextAttemptAt_idx" ON "student_wallet_outbox"("deliveredAt", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_cashback_awards_walletId_sourceId_key" ON "student_wallet_cashback_awards"("walletId", "sourceId");

-- AddForeignKey
ALTER TABLE "student_wallets" ADD CONSTRAINT "student_wallets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_accounts" ADD CONSTRAINT "student_wallet_accounts_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_journals" ADD CONSTRAINT "student_wallet_journals_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_postings" ADD CONSTRAINT "student_wallet_postings_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "student_wallet_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_postings" ADD CONSTRAINT "student_wallet_postings_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "student_wallet_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lots" ADD CONSTRAINT "student_wallet_lots_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "student_wallet_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "student_wallet_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_holdId_fkey" FOREIGN KEY ("holdId") REFERENCES "student_wallet_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_holds" ADD CONSTRAINT "student_wallet_holds_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every financial reference retains history; no cascade from user/order/payment.
ALTER TABLE "student_wallets" ADD CONSTRAINT "sw_currency" CHECK (currency = 'SAR'), ADD CONSTRAINT "sw_status" CHECK (status IN ('ACTIVE','FROZEN','CLOSED'));
ALTER TABLE "student_wallet_accounts" ADD CONSTRAINT "sw_account_kind" CHECK ((category IN ('PROMOTIONAL','COMPENSATION','REFUND') AND bucket IN ('AVAILABLE','RESERVED','PENDING')) OR (category='PLATFORM' AND bucket='CLEARING')), ADD CONSTRAINT "sw_nonnegative" CHECK (category='PLATFORM' OR "balanceMinor" >= 0);
ALTER TABLE "student_wallet_postings" ADD CONSTRAINT "sw_positive_side" CHECK (("debitMinor">0 AND "creditMinor"=0) OR ("creditMinor">0 AND "debitMinor"=0));
ALTER TABLE "student_wallet_journals" ADD CONSTRAINT "sw_journal_amount" CHECK ("amountMinor">0);
ALTER TABLE "student_wallet_lots" ADD CONSTRAINT "sw_lot_amounts" CHECK ("originalMinor">0 AND "availableMinor">=0 AND "reservedMinor">=0 AND "pendingMinor">=0 AND "consumedMinor">=0 AND "originalMinor"="availableMinor"+"reservedMinor"+"pendingMinor"+"consumedMinor"), ADD CONSTRAINT "sw_lot_category" CHECK (category IN ('PROMOTIONAL','COMPENSATION','REFUND'));
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "sw_allocation_positive" CHECK ("amountMinor">0);
ALTER TABLE "student_wallet_holds" ADD CONSTRAINT "sw_hold_amount" CHECK ("amountMinor">0), ADD CONSTRAINT "sw_hold_status" CHECK (status IN ('RESERVED','CAPTURED','RELEASED','REVIEW'));
ALTER TABLE "student_wallet_adjustments" ADD CONSTRAINT "sw_adjustment_independent" CHECK ("approvedById" IS NULL OR ("approvedById" <> "requestedById" AND "approvedById" <> "userId")), ADD CONSTRAINT "sw_adjustment_amount" CHECK ("amountMinor">0 AND direction IN ('CREDIT','DEBIT') AND category IN ('PROMOTIONAL','COMPENSATION','REFUND')),
  ADD CONSTRAINT "sw_adjustment_kind" CHECK (kind IN ('GIFT','COMPETITION','COMPENSATION','SPECIAL','SETTLEMENT') AND (direction='CREDIT' OR kind='SETTLEMENT'));
ALTER TABLE "student_wallet_orders" ADD CONSTRAINT "sw_order_funding" CHECK ("totalMinor">0 AND "walletMinor">=0 AND "externalMinor">=0 AND "totalMinor"="walletMinor"+"externalMinor"), ADD CONSTRAINT "sw_order_user_fk" FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE RESTRICT, ADD CONSTRAINT "sw_order_course_fk" FOREIGN KEY ("courseId") REFERENCES courses(id) ON DELETE RESTRICT, ADD CONSTRAINT "sw_order_payment_fk" FOREIGN KEY ("paymentId") REFERENCES payments(id) ON DELETE RESTRICT, ADD CONSTRAINT "sw_order_hold_fk" FOREIGN KEY ("holdId") REFERENCES student_wallet_holds(id) ON DELETE RESTRICT;
ALTER TABLE "student_wallet_cashback_awards" ADD CONSTRAINT "sw_award_wallet_fk" FOREIGN KEY ("walletId") REFERENCES student_wallets(id) ON DELETE RESTRICT, ADD CONSTRAINT "sw_award_valid" CHECK ("eligibleExternalMinor">=0 AND "amountMinor">0 AND "rateBps" BETWEEN 0 AND 10000 AND "reversedMinor" BETWEEN 0 AND "amountMinor" AND "recoveryMinor" BETWEEN 0 AND "reversedMinor" AND status IN ('PENDING','AVAILABLE','REVERSED'));
ALTER TABLE "student_wallet_policy_changes" ADD CONSTRAINT "sw_policy_independent" CHECK ("approvedById" IS NULL OR "approvedById" <> "requestedById");

CREATE FUNCTION sw_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'student wallet financial history is immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER sw_journal_immutable BEFORE UPDATE OR DELETE ON student_wallet_journals FOR EACH ROW EXECUTE FUNCTION sw_immutable();
CREATE TRIGGER sw_posting_immutable BEFORE UPDATE OR DELETE ON student_wallet_postings FOR EACH ROW EXECUTE FUNCTION sw_immutable();
CREATE TRIGGER sw_allocation_immutable BEFORE UPDATE OR DELETE ON student_wallet_lot_allocations FOR EACH ROW EXECUTE FUNCTION sw_immutable();
CREATE TRIGGER sw_audit_immutable BEFORE UPDATE OR DELETE ON student_wallet_audit FOR EACH ROW EXECUTE FUNCTION sw_immutable();
CREATE TRIGGER sw_reconciliation_immutable BEFORE UPDATE OR DELETE ON student_wallet_reconciliations FOR EACH ROW EXECUTE FUNCTION sw_immutable();

CREATE FUNCTION sw_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW."walletId"<>OLD."walletId" OR NEW.category<>OLD.category OR NEW.bucket<>OLD.bucket THEN RAISE EXCEPTION 'immutable wallet account identity'; END IF;
 IF NEW."balanceMinor"<>OLD."balanceMinor" AND pg_trigger_depth()<2 THEN RAISE EXCEPTION 'wallet projection may only change through postings'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sw_account_guard BEFORE UPDATE OR DELETE ON student_wallet_accounts FOR EACH ROW EXECUTE FUNCTION sw_account_guard();

CREATE FUNCTION sw_post_projection() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE journal_wallet uuid; account_wallet uuid; journal_tx bigint;
BEGIN
 SELECT "walletId","transactionId" INTO journal_wallet,journal_tx FROM student_wallet_journals WHERE id=NEW."journalId";
 SELECT "walletId" INTO account_wallet FROM student_wallet_accounts WHERE id=NEW."accountId";
 IF journal_wallet<>account_wallet OR journal_tx<>txid_current() THEN RAISE EXCEPTION 'posting outside creating transaction or wallet'; END IF;
 UPDATE student_wallet_accounts SET "balanceMinor"="balanceMinor"+NEW."creditMinor"-NEW."debitMinor" WHERE id=NEW."accountId";
 RETURN NEW;
END $$;
CREATE TRIGGER sw_post_projection AFTER INSERT ON student_wallet_postings FOR EACH ROW EXECUTE FUNCTION sw_post_projection();

-- Deferred: all postings and lot updates commit together, never half a financial command.
CREATE FUNCTION sw_check_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE journal_id uuid; posting_count bigint; net numeric;
BEGIN
 IF TG_TABLE_NAME='student_wallet_journals' THEN journal_id := NEW.id; ELSE journal_id := NEW."journalId"; END IF;
 SELECT count(*),sum("creditMinor"-"debitMinor") INTO posting_count,net FROM student_wallet_postings WHERE "journalId"=journal_id;
 IF posting_count<2 OR net<>0 THEN RAISE EXCEPTION 'unbalanced student wallet journal' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER sw_journal_balanced AFTER INSERT ON student_wallet_journals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sw_check_journal();
CREATE CONSTRAINT TRIGGER sw_postings_balanced AFTER INSERT ON student_wallet_postings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sw_check_journal();

CREATE FUNCTION sw_check_lots() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE wallet_id uuid; bad bigint;
BEGIN
 IF TG_TABLE_NAME='student_wallet_postings' THEN SELECT "walletId" INTO wallet_id FROM student_wallet_accounts WHERE id=NEW."accountId";
 ELSE wallet_id := NEW."walletId"; END IF;
 SELECT count(*) INTO bad FROM student_wallet_accounts a WHERE a."walletId"=wallet_id AND a.category<>'PLATFORM' AND a."balanceMinor"<>(SELECT COALESCE(sum(CASE a.bucket WHEN 'AVAILABLE' THEN l."availableMinor" WHEN 'RESERVED' THEN l."reservedMinor" ELSE l."pendingMinor" END),0) FROM student_wallet_lots l WHERE l."walletId"=wallet_id AND l.category=a.category);
 IF bad>0 THEN RAISE EXCEPTION 'student wallet lots do not reconcile' USING ERRCODE='23514'; END IF;
 -- Catch lots created with no matching ledger account as well.
 IF EXISTS(SELECT 1 FROM student_wallet_lots l WHERE l."walletId"=wallet_id AND ((l."availableMinor">0 AND NOT EXISTS(SELECT 1 FROM student_wallet_accounts a WHERE a."walletId"=wallet_id AND a.category=l.category AND a.bucket='AVAILABLE')) OR (l."reservedMinor">0 AND NOT EXISTS(SELECT 1 FROM student_wallet_accounts a WHERE a."walletId"=wallet_id AND a.category=l.category AND a.bucket='RESERVED')) OR (l."pendingMinor">0 AND NOT EXISTS(SELECT 1 FROM student_wallet_accounts a WHERE a."walletId"=wallet_id AND a.category=l.category AND a.bucket='PENDING')))) THEN RAISE EXCEPTION 'unfunded student wallet lot'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER sw_lots_balanced AFTER INSERT OR UPDATE ON student_wallet_lots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sw_check_lots();
CREATE CONSTRAINT TRIGGER sw_postings_lots_balanced AFTER INSERT ON student_wallet_postings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sw_check_lots();

CREATE FUNCTION sw_hold_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('CAPTURED','RELEASED') OR NEW."walletId"<>OLD."walletId" OR NEW."sourceId"<>OLD."sourceId" OR NEW."amountMinor"<>OLD."amountMinor" THEN RAISE EXCEPTION 'immutable hold or final transition'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sw_hold_guard BEFORE UPDATE OR DELETE ON student_wallet_holds FOR EACH ROW EXECUTE FUNCTION sw_hold_guard();

-- Inserts must start at zero; a lot and a forged projection cannot mint money.
CREATE FUNCTION sw_account_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW."balanceMinor"<>0 THEN RAISE EXCEPTION 'wallet account must start at zero'; END IF; RETURN NEW; END $$;
CREATE TRIGGER sw_account_insert_guard BEFORE INSERT ON student_wallet_accounts FOR EACH ROW EXECUTE FUNCTION sw_account_insert_guard();
CREATE TRIGGER sw_lot_no_delete BEFORE DELETE ON student_wallet_lots FOR EACH ROW EXECUTE FUNCTION sw_immutable();

