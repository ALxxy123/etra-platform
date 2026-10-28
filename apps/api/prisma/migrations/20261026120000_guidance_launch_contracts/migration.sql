-- Additive launch contracts. No existing entitlement or result is rewritten.
ALTER TABLE "guidance_enrollments" ADD COLUMN "labPolicyAcceptance" JSONB;
ALTER TABLE "guidance_mentors" ADD COLUMN "eligibility" JSONB;
ALTER TABLE "guidance_lab_attempts" ADD COLUMN "enrollmentId" UUID;
ALTER TABLE "network_lab_attempts" ADD COLUMN "enrollmentId" UUID;
CREATE INDEX "guidance_lab_attempts_enrollmentId_status_idx" ON "guidance_lab_attempts" ("enrollmentId", "status");
CREATE INDEX "network_lab_attempts_enrollmentId_status_idx" ON "network_lab_attempts" ("enrollmentId", "status");
ALTER TABLE "guidance_lab_attempts" ADD CONSTRAINT "guidance_lab_attempts_enrollment_fk" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments" ("id") ON DELETE RESTRICT;
ALTER TABLE "network_lab_attempts" ADD CONSTRAINT "network_lab_attempts_enrollment_fk" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments" ("id") ON DELETE RESTRICT;
-- AC-06: submitted lab work and the resulting review remain stable evidence.
CREATE FUNCTION guidance_lab_attempt_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'submitted lab work cannot be deleted' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW."userId" IS DISTINCT FROM OLD."userId"
       OR NEW."trackId" IS DISTINCT FROM OLD."trackId"
       OR NEW."labId" IS DISTINCT FROM OLD."labId"
       OR NEW."enrollmentId" IS DISTINCT FROM OLD."enrollmentId"
       OR NEW."labVersion" IS DISTINCT FROM OLD."labVersion"
       OR NEW.definition IS DISTINCT FROM OLD.definition
       OR NEW.payload IS DISTINCT FROM OLD.payload
       OR NEW."artifactHash" IS DISTINCT FROM OLD."artifactHash"
       OR NEW."submittedAt" IS DISTINCT FROM OLD."submittedAt"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt"
       OR NEW.status NOT IN ('submitted', 'reviewed', 'changes_requested') THEN
      RAISE EXCEPTION 'submitted lab snapshot is immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status IN ('reviewed', 'changes_requested') AND (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.review IS DISTINCT FROM OLD.review
       OR NEW.score IS DISTINCT FROM OLD.score
       OR NEW.passed IS DISTINCT FROM OLD.passed
       OR NEW."reviewedAt" IS DISTINCT FROM OLD."reviewedAt"
       OR NEW."reviewedById" IS DISTINCT FROM OLD."reviewedById") THEN
      RAISE EXCEPTION 'lab review is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guidance_lab_attempt_frozen BEFORE UPDATE OR DELETE ON guidance_lab_attempts
  FOR EACH ROW EXECUTE FUNCTION guidance_lab_attempt_frozen();

CREATE FUNCTION network_lab_attempt_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'submitted' THEN
    RAISE EXCEPTION 'submitted network lab is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER network_lab_attempt_frozen BEFORE UPDATE OR DELETE ON network_lab_attempts
  FOR EACH ROW EXECUTE FUNCTION network_lab_attempt_frozen();
