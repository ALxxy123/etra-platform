-- Durable immutable recipient snapshots and independently approved credit campaigns.
-- Additive only; existing financial rows and applied migrations remain unchanged.
CREATE TABLE "student_wallet_grants" (
  "id" UUID NOT NULL,
  "requestedById" UUID NOT NULL,
  "approvedById" UUID,
  "businessKey" TEXT,
  "fingerprint" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "totalMinor" BIGINT NOT NULL,
  "recipientCount" INTEGER NOT NULL,
  "excludedCount" INTEGER NOT NULL DEFAULT 0,
  "kind" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "cancelledById" UUID,
  "cancelledAt" TIMESTAMP(3),
  "cancelReason" TEXT,
  CONSTRAINT "student_wallet_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sw_grant_amount" CHECK ("amountMinor">0 AND "amountMinor"<=100000 AND "recipientCount" BETWEEN 1 AND 10000 AND "totalMinor"="amountMinor"*"recipientCount" AND "excludedCount">=0),
  CONSTRAINT "sw_grant_audience" CHECK (audience IN ('SELECTED','ALL')),
  CONSTRAINT "sw_grant_kind" CHECK (kind IN ('GIFT','COMPETITION','COMPENSATION','SPECIAL')),
  -- CANCELLED: withdrawn or rejected before approval. CLOSED: approved, then its unpaid remainder was stopped.
  CONSTRAINT "sw_grant_status" CHECK (status IN ('DRAFT','PENDING','APPROVED','PROCESSING','COMPLETED','REVIEW','CANCELLED','CLOSED')),
  CONSTRAINT "sw_grant_approval" CHECK (("approvedById" IS NULL AND "approvedAt" IS NULL AND status IN ('DRAFT','PENDING','CANCELLED')) OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL AND "approvedById"<>"requestedById" AND status IN ('APPROVED','PROCESSING','COMPLETED','REVIEW','CLOSED'))),
  CONSTRAINT "sw_grant_cancellation" CHECK ((status IN ('CANCELLED','CLOSED')) = ("cancelledById" IS NOT NULL AND "cancelledAt" IS NOT NULL AND "cancelReason" IS NOT NULL)),
  CONSTRAINT "sw_grant_close_independent" CHECK (status<>'CLOSED' OR "cancelledById"<>"requestedById"),
  CONSTRAINT "sw_grant_requester_fk" FOREIGN KEY ("requestedById") REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT "sw_grant_approver_fk" FOREIGN KEY ("approvedById") REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT "sw_grant_canceller_fk" FOREIGN KEY ("cancelledById") REFERENCES users(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "student_wallet_grants_businessKey_key" ON "student_wallet_grants"("businessKey");
CREATE INDEX "student_wallet_grants_requestedById_approvedAt_idx" ON "student_wallet_grants"("requestedById","approvedAt");
CREATE INDEX "student_wallet_grants_status_createdAt_idx" ON "student_wallet_grants"("status","createdAt");

CREATE TABLE "student_wallet_grant_recipients" (
  "id" UUID NOT NULL,
  "grantId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "fullName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "journalId" UUID,
  "completedAt" TIMESTAMP(3),
  "lastError" TEXT,
  CONSTRAINT "student_wallet_grant_recipients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_wallet_grant_recipients_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "student_wallet_grants"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sw_grant_recipient_user_fk" FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT "sw_grant_recipient_journal_fk" FOREIGN KEY ("journalId") REFERENCES student_wallet_journals(id) ON DELETE RESTRICT,
  CONSTRAINT "sw_grant_recipient_status" CHECK (status IN ('PENDING','COMPLETED','REVIEW','CANCELLED')),
  CONSTRAINT "sw_grant_recipient_completion" CHECK ((status='COMPLETED' AND "journalId" IS NOT NULL AND "completedAt" IS NOT NULL) OR (status<>'COMPLETED' AND "journalId" IS NULL AND "completedAt" IS NULL))
);
CREATE UNIQUE INDEX "student_wallet_grant_recipients_grantId_userId_key" ON "student_wallet_grant_recipients"("grantId","userId");
CREATE UNIQUE INDEX "student_wallet_grant_recipients_journalId_key" ON "student_wallet_grant_recipients"("journalId");
CREATE INDEX "student_wallet_grant_recipients_grantId_status_id_idx" ON "student_wallet_grant_recipients"("grantId","status","id");

CREATE FUNCTION sw_grant_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."requestedById"<>OLD."requestedById" OR NEW.fingerprint<>OLD.fingerprint OR NEW.audience<>OLD.audience OR NEW."amountMinor"<>OLD."amountMinor" OR NEW."totalMinor"<>OLD."totalMinor" OR NEW."recipientCount"<>OLD."recipientCount" OR NEW."excludedCount"<>OLD."excludedCount" OR NEW.kind<>OLD.kind OR NEW.reason<>OLD.reason OR NEW.reference<>OLD.reference OR NEW."createdAt"<>OLD."createdAt" THEN
    RAISE EXCEPTION 'immutable grant snapshot';
  END IF;
  IF OLD."businessKey" IS NOT NULL AND NEW."businessKey" IS DISTINCT FROM OLD."businessKey" THEN RAISE EXCEPTION 'immutable grant key'; END IF;
  IF OLD."approvedAt" IS NOT NULL AND (NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt" OR NEW."approvedById" IS DISTINCT FROM OLD."approvedById") THEN RAISE EXCEPTION 'immutable grant approval'; END IF;
  IF OLD.status IN ('COMPLETED','CANCELLED','CLOSED') AND NEW.status<>OLD.status THEN RAISE EXCEPTION 'final grant'; END IF;
  IF OLD."cancelledAt" IS NOT NULL AND (NEW."cancelledAt" IS DISTINCT FROM OLD."cancelledAt" OR NEW."cancelledById" IS DISTINCT FROM OLD."cancelledById" OR NEW."cancelReason" IS DISTINCT FROM OLD."cancelReason") THEN RAISE EXCEPTION 'immutable grant cancellation'; END IF;
  IF NEW."approvedById" IS NOT NULL AND EXISTS(SELECT 1 FROM student_wallet_grant_recipients WHERE "grantId"=NEW.id AND "userId"=NEW."approvedById") THEN RAISE EXCEPTION 'grant recipient cannot approve'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sw_grant_guard BEFORE UPDATE ON student_wallet_grants FOR EACH ROW EXECUTE FUNCTION sw_grant_guard();
CREATE TRIGGER sw_grant_no_delete BEFORE DELETE ON student_wallet_grants FOR EACH ROW EXECUTE FUNCTION sw_immutable();

CREATE FUNCTION sw_grant_recipient_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE grant_row student_wallet_grants%ROWTYPE;
BEGIN
  SELECT * INTO grant_row FROM student_wallet_grants WHERE id=NEW."grantId";
  IF TG_OP='INSERT' THEN
    IF grant_row.status<>'DRAFT' OR NEW."userId"=grant_row."requestedById" THEN RAISE EXCEPTION 'immutable grant recipients'; END IF;
  ELSE
    IF OLD.status IN ('COMPLETED','CANCELLED') OR NEW."grantId"<>OLD."grantId" OR NEW."userId"<>OLD."userId" OR NEW."fullName"<>OLD."fullName" OR NEW.email<>OLD.email THEN RAISE EXCEPTION 'immutable grant recipient'; END IF;
    IF NEW.status='COMPLETED' AND (grant_row."approvedAt" IS NULL OR NEW."userId"=grant_row."approvedById") THEN RAISE EXCEPTION 'independent grant approval required'; END IF;
    IF NEW.status='COMPLETED' AND grant_row.status IN ('CANCELLED','CLOSED') THEN RAISE EXCEPTION 'grant is closed'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sw_grant_recipient_guard BEFORE INSERT OR UPDATE ON student_wallet_grant_recipients FOR EACH ROW EXECUTE FUNCTION sw_grant_recipient_guard();
CREATE TRIGGER sw_grant_recipient_no_delete BEFORE DELETE ON student_wallet_grant_recipients FOR EACH ROW EXECUTE FUNCTION sw_immutable();

-- Admin console reads the latest launch-switch change (WALLET_SHOWN / WALLET_HIDDEN).
CREATE INDEX "student_wallet_audit_action_createdAt_idx" ON "student_wallet_audit"("action","createdAt");
