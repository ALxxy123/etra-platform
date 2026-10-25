-- Admin list screens page "newest first" inside a status / role. No index served that order, so Postgres
-- hash-joined and sorted the whole slice (measured at 20k payments / 51k users: 24 ms -> 0.7 ms and
-- 9 ms -> 0.2 ms p50). Additive; tables are small today, so a plain CREATE INDEX is instantaneous.
CREATE INDEX "payments_status_createdAt_id_idx" ON "payments"("status", "createdAt" DESC, "id" DESC);
CREATE INDEX "users_role_createdAt_idx" ON "users"("role", "createdAt" DESC);
