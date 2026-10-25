SELECT * FROM payments WHERE "settlementPending" AND ("settlementRetryAt" IS NULL OR "settlementRetryAt" <= now()) AND status IN ('PAID','REFUNDED') ORDER BY "settlementRetryAt" ASC, id ASC LIMIT 50;
