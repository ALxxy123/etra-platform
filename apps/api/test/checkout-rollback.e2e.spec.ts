import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasTestDatabase, TEST_DATABASE_URL } from './e2e-setup';

const describeE2E = hasTestDatabase ? describe : describe.skip;
const lifecycleMigration = '20261018120000_checkout_lifecycle';
const migrations = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));

/**
 * Isolated historical migration fixtures, never production records. Unlike the
 * HTTP suites this uses its own random schema, not resetTestSchema/public.
 * Each historical migration commits separately (PostgreSQL enum additions must
 * commit before later migrations can use the new values).
 *
 * Historical predicate: CouponsService.resolveForPurchase at 1.39.1 commit
 * 1900780a7a1e0fad21a72780fcd915b541752fac. These SQL comparisons demonstrate
 * quota compatibility only; they do not certify an older application binary.
 */
describeE2E('checkout migration and code rollback compatibility (database)', () => {
  const schema = `checkout_rollback_${randomUUID().replaceAll('-', '')}`;
  const db = new Client({ connectionString: TEST_DATABASE_URL });
  const userId = randomUUID();
  const otherUserId = randomUUID();
  const couponId = randomUUID();
  const auditId = randomUUID();
  const pendingId = randomUUID();
  const failedLinkId = randomUUID();
  const uncertainId = randomUUID();
  const paidPendingId = randomUUID();
  const paidRedeemedId = randomUUID();
  const manualId = randomUUID();
  let historicalRows: Record<string, unknown>[];
  let historicalAudit: Record<string, unknown>;
  let createdSchema = false;

  const paymentSnapshot = () => db.query(`
    SELECT "id", "userId", "status", "provider", "amount", "couponId",
           "discountAmount", "originalAmount", "moyasarPaymentId", "metadata",
           "paidAt", "offlineReference", "createdAt", "updatedAt"
    FROM "payments" ORDER BY "id"
  `);

  beforeAll(async () => {
    await db.connect();
    // Identifier is generated locally with a fixed prefix and hex UUID only.
    await db.query(`CREATE SCHEMA "${schema}"`);
    createdSchema = true;
    await db.query(`SET search_path TO "${schema}"`);
    for (const entry of readdirSync(migrations, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name < lifecycleMigration)
      .sort((a, b) => a.name.localeCompare(b.name))) {
      await db.query(readFileSync(`${migrations}/${entry.name}/migration.sql`, 'utf8'));
    }
    await db.query(`INSERT INTO "users" ("id", "email", "fullName", "updatedAt")
      VALUES ($1, 'rollback-buyer@etra.test', 'Historical buyer', now()),
             ($2, 'rollback-other@etra.test', 'Other buyer', now())`, [userId, otherUserId]);
    await db.query(`INSERT INTO "coupons"
      ("id", "code", "type", "value", "courseIds", "maxRedemptions", "maxPerUser", "redemptionCount", "updatedAt")
      VALUES ($1, 'ROLLBACK', 'FIXED', 10, '{}', 7, 5, 1, now())`, [couponId]);
    const fixtures = [
      [pendingId, userId, 'PENDING', 'STREAMPAY', 'pending-link', null],
      [failedLinkId, userId, 'FAILED', 'STREAMPAY', 'failed-payable-link', null],
      [uncertainId, userId, 'FAILED', 'STREAMPAY', null, { couponHoldActive: true }],
      [paidPendingId, userId, 'PAID', 'STREAMPAY', 'paid-unsettled-link', { settlementEvidence: 'fixture' }],
      [paidRedeemedId, userId, 'PAID', 'STREAMPAY', 'paid-redeemed-link', null],
      [manualId, otherUserId, 'PAID', 'OFFLINE', null, { originalAudit: 'preserve' }],
    ];
    for (const [id, buyerId, status, provider, linkId, metadata] of fixtures) {
      await db.query(`INSERT INTO "payments"
        ("id", "userId", "type", "status", "provider", "amount", "couponId",
         "discountAmount", "originalAmount", "moyasarPaymentId", "metadata", "paidAt", "offlineReference", "updatedAt")
        VALUES ($1, $2, 'ONE_TIME', $3::"PaymentStatus", $4::"PaymentProvider", 90, $5, 10, 100, $6, $7,
          CASE WHEN $3::"PaymentStatus" = 'PAID'::"PaymentStatus" THEN now() ELSE NULL END,
          CASE WHEN $4::"PaymentProvider" = 'OFFLINE'::"PaymentProvider" THEN 'historical-transfer' ELSE NULL END, now())`,
      [id, buyerId, status, provider, couponId, linkId, metadata ? JSON.stringify(metadata) : null]);
    }
    await db.query(`INSERT INTO "coupon_redemptions"
      ("id", "couponId", "userId", "paymentId", "discountAmount") VALUES ($1, $2, $3, $4, 10)`,
    [randomUUID(), couponId, userId, paidRedeemedId]);
    await db.query(`INSERT INTO "manual_payment_audits"
      ("id", "paymentId", "actorId", "reference", "amount", "transferredAt", "note")
      VALUES ($1, $2, $3, 'historical-transfer', 90, now(), 'Historical evidence')`,
    [auditId, manualId, otherUserId]);
    historicalRows = (await paymentSnapshot()).rows;
    historicalAudit = (await db.query('SELECT * FROM "manual_payment_audits" WHERE "id" = $1', [auditId])).rows[0];
    await db.query(readFileSync(`${migrations}/${lifecycleMigration}/migration.sql`, 'utf8'));
  });

  afterAll(async () => {
    if (createdSchema) await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  });

  it('preserves historical financial rows and applies nullable/default lifecycle fields', async () => {
    expect((await paymentSnapshot()).rows).toEqual(historicalRows);
    const audit = (await db.query('SELECT * FROM "manual_payment_audits" WHERE "id" = $1', [auditId])).rows[0];
    expect(audit).toEqual({ ...historicalAudit, expectedAmount: null, underpayment: false });
    const defaults = (await db.query(`SELECT "checkoutKey", "checkoutClosedAt", "checkoutExpiresAt",
      "linkCheckAttempts", "linkCheckNextAt", "linkCheckLastError", "linkCheckEscalatedAt" FROM "payments"`)).rows;
    expect(defaults).toHaveLength(historicalRows.length);
    expect(defaults).toEqual(defaults.map(() => ({
      checkoutKey: null, checkoutClosedAt: null, checkoutExpiresAt: null,
      linkCheckAttempts: 0, linkCheckNextAt: null, linkCheckLastError: null, linkCheckEscalatedAt: null,
    })));
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "payment_link_audits"')).rows[0].count).toBe(0);
  });

  it('demonstrates raw rollback resurrecting closed holds in global and per-user quota', async () => {
    // Only test fixtures are closed; financial history and provider IDs survive.
    await db.query(`UPDATE "payments" SET "checkoutClosedAt" = now()
      WHERE "id" = ANY($1::uuid[])`, [[failedLinkId, uncertainId]]);
    // SQL equivalent of the verified 1.39.1 reservation predicate.
    const historicalPredicate = `p."couponId" = $1 AND (
      p."status" = 'PENDING'
      OR (p."status" = 'PAID' AND NOT EXISTS (
        SELECT 1 FROM "coupon_redemptions" r WHERE r."paymentId" = p."id"))
      OR (p."status" = 'FAILED' AND p."provider" = 'STREAMPAY' AND p."moyasarPaymentId" IS NOT NULL)
      OR (p."status" = 'FAILED' AND p."metadata" #> '{couponHoldActive}' = 'true'::jsonb))`;
    const count = async (closedAware: boolean, buyerId?: string) => {
      const result = await db.query(`SELECT COUNT(*)::int AS count FROM "payments" p
        WHERE ${historicalPredicate}${closedAware ? ' AND p."checkoutClosedAt" IS NULL' : ''}
        ${buyerId ? ' AND p."userId" = $2' : ''}`, buyerId ? [couponId, buyerId] : [couponId]);
      return result.rows[0].count as number;
    };
    // Includes paid-but-unredeemed; excludes the already-redeemed payment.
    // The manual paid fixture also holds quota until redemption completes.
    expect(await count(false)).toBe(5);
    expect(await count(true)).toBe(3);
    expect(await count(false, userId)).toBe(4);
    expect(await count(true, userId)).toBe(2);
    const coupon = (await db.query('SELECT "redemptionCount", "maxRedemptions", "maxPerUser" FROM "coupons" WHERE "id" = $1', [couponId])).rows[0];
    expect(coupon.redemptionCount).toBe(1);
    // Global available quota drops from 3 to 1 without any financial change.
    expect(coupon.maxRedemptions - coupon.redemptionCount - await count(true)).toBe(3);
    expect(coupon.maxRedemptions - coupon.redemptionCount - await count(false)).toBe(1);
    // The buyer appears exhausted only under the historical predicate.
    expect(coupon.maxPerUser - 1 - await count(true, userId)).toBe(2);
    expect(coupon.maxPerUser - 1 - await count(false, userId)).toBe(0);
    expect((await paymentSnapshot()).rows).toEqual(historicalRows);
  });
});
