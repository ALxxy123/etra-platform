# ETRA — PostgreSQL / Prisma performance audit (2026-10-25)

Scope: audit ref `6c47189` (1.45.1) + committed wallet code of `feature/etra-wallet-rewards@4ebadf0` (read via `git show`; the uncommitted wallet work was not touched).
Method: static analysis (TypeScript AST), schema/migration review, and measurement on an **isolated** PostgreSQL 18.4 restored from the 25 Oct backup, scaled ~50x with synthetic rows.
Nothing was executed against CranL. No production values appear in this document or its data files.

## Ground truth

| Item | Value |
|---|---|
| Production size (25 Oct backup) | 136 tables, 37 MB; largest table `notifications` 6 MB / 7.6k rows; 1,014 users, 833 enrollments, 94 payments |
| Scaled test copy | 51k users, 100k enrollments, 1.0M notifications, 20k payments, 150k refresh tokens, 300k lesson-progress rows (487 MB) |
| Applied production migrations | 81 = `main@1.45.1` (70) + 11 `guidance_*` migrations from `feature/guidance-v2` (code for them is not on `main`) |
| Schema drift beyond those 11 | 2 foreign keys lack `ON UPDATE CASCADE` (cosmetic): `mentor_application_cvs.applicationId`, `student_proof_files.requestId` |
| Database-level timeouts | defined by `bootstrap-db.ts` (statement 30s, lock 10s, idle-in-tx 60s) — **not verifiable from a dump**; collector section 02 checks it live |

Honest headline: **there is no current performance problem.** At 50x today's volume every measured query stays under 100 ms. The findings below are growth risks and cheap wins, ranked by expected value.

## Findings (by severity)

### M1 — Admin payments list and admin users list degrade linearly (measured)

- Evidence: `EXPLAIN` + pgbench, 8 clients, scaled copy.

| Query | p50 | p95 | p99 | buffers/run |
|---|---|---|---|---|
| admin payments list (`status` filter, newest first, join users) | 23.6 → **0.66 ms** | 80.5 → **1.0 ms** | 97 → 19.9 ms | 1325 → 93 |
| admin users list (`role`, newest first) | 9.4 → **0.24 ms** | 29.9 → **0.5 ms** | 43.8 → 1.5 ms | 888 → 22 |
| Tabby reconciliation scan | 1.86 → **0.52 ms** | 11.6 → **0.76 ms** | 19.4 → 4.4 ms | 426 → 110 |

- Cause: no index serves `ORDER BY createdAt DESC` within a status/role; Postgres hash-joins 10k payments to all 51k users and sorts.
- Files: `apps/api/src/modules/payments/payments.service.ts` (`listPageForAdmin`, `reconcileTabbyPending`), users admin list, `prisma/schema.prisma` (`Payment`, `User`).
- Proposal (experiment E2/E3, `scripts/db-audit/experiments.sql`): `payments (status, "createdAt" DESC, id DESC)` and partial `users (role, "createdAt" DESC) WHERE "deletedAt" IS NULL`. Index sizes 3.9 MB and 1.6 MB at 20k/51k rows.
- Expected improvement on production today: negligible (94 payments). It matters once payments pass ~10k rows. **Hypothesis for production — confirm with the read-only snapshot before shipping.**
- Risk: write amplification measured at +14% on a 30k-row bulk insert (≈3 µs/row); `CREATE INDEX` without `CONCURRENTLY` locks writes — use `CONCURRENTLY` (Prisma migrations cannot, so it needs a hand-written migration outside a transaction) and mind `statement_timeout=30s`.
- Tests: re-run `scripts/db-audit/bench/run-bench.sh`; existing admin-list API tests; `EXPLAIN` shows the new index in use.
- Rollback: `DROP INDEX CONCURRENTLY payments_status_created_idx; DROP INDEX CONCURRENTLY users_role_created_idx;`.

### M2 — Connection and transaction envelope is unspecified for most code paths

- Evidence: `PrismaPg` is created with `pg` defaults (pool max 10, no `connectionTimeoutMillis`); `PaymentLockService` adds a pool of 2 and one extra `Client` per singleton job; 74 interactive transactions, **72 use Prisma's defaults** (5 s timeout, 2 s maxWait) while 23 `FOR UPDATE` and 11 advisory-lock sites can legitimately wait; retry on `P2034` exists in only 4 modules. The wallet module already does this correctly (`maxWait 10s`, `timeout 20s`, retry on `P2034/P2028`).
- Cause: waiting for an advisory/row lock counts against the 5 s transaction budget → `P2028` under bursts instead of orderly queueing.
- Files: `database/prisma/prisma.service.ts`, `payments/payment-lock.service.ts`, long transactions in `certificates.service.ts:291`, `manual-payments.service.ts:175`, `checkout-sessions.service.ts:148`.
- Proposal: set pool `max`, `connectionTimeoutMillis`, `idleTimeoutMillis` explicitly (env-driven); give lock-holding transactions explicit `maxWait/timeout`; reuse the wallet retry helper. Verify `max_connections` on CranL first (section 01/03 of the snapshot).
- Expected improvement: fewer 500s during checkout/webhook bursts. **Hypothesis; needs a burst test on the isolated API (not run here).**
- Risk: a larger pool shifts pressure to Postgres; timeouts that are too short turn waits into errors.
- Rollback: environment variables / revert the commit.

### M3 — Scheduled jobs collide on the same second

- Evidence: 14 `@Cron` jobs; at second 0 of every minute these fire together: access-grant reconciliation, announcement scheduler, certificate reconciliation, payment reconciliation, Tabby (every 2 min), plus the 5/10/15-minute jobs on their boundaries. Only payments use a database-wide singleton lock; announcements/lifecycle use `SKIP LOCKED` claims (good).
- Cause: no jitter; all compete for the 10-connection pool at the same instant.
- Proposal: offset the cron seconds (e.g. 7, 19, 31, 43, 53). Zero logic change.
- Expected improvement: lower p99 on user-facing queries at minute boundaries — **hypothesis**, measurable with the snapshot's connection-saturation section.
- Risk: none functional. Rollback: revert the cron strings.

### M4 — Tables with no retention policy

- Evidence: `notifications` is already the largest table; no `deleteMany` for notifications, `badge_events` or `announcement_deliveries` (only `refresh_tokens`, OTPs and `lifecycle_messages` are purged). Hourly `refresh_tokens` purge is a sequential scan: 61 ms at 150k rows (60k rows deleted in one statement).
- Proposal: define retention with the owner (e.g. read notifications older than 180 days), batch deletes (`LIMIT` per run), add the supporting index only if the purge scan becomes slow.
- Expected improvement: bounded table growth; no near-term latency change.
- Risk: deleting user-visible history is a product decision. Rollback: n/a for deletes — hence the decision first.

### L1 — 13 duplicate indexes and several low-selectivity single-column indexes

- Evidence (schema + restored DB, identical): `@unique` plus `@@index` on the same column in `ambassador_profiles.code`, `password_reset_tokens.token`, `refresh_tokens.tokenHash`, `categories.slug`, `courses.slug`, `payments.moyasarPaymentId`, `coupons.code`, `certificates.certificateNumber`, `certificates.verificationCode`, `blog_categories/blog_posts/blog_tags.slug`, `settings.key`.
- Measured: dropping the duplicate `refresh_tokens_tokenHash_idx` saves **22 MB** at 150k rows but showed **no measurable insert speed-up** (4.0 s vs 4.9 s, noise). The benefit is space and vacuum work, not speed.
- Safe to drop: the plain `@@index` of each pair (the unique index serves identical lookups). Remove the `@@index` lines from `schema.prisma`, then a migration with `DROP INDEX`.
- Candidates needing production `idx_scan` evidence first (do not drop blind): `notifications_isRead_idx`, `notifications_type_idx`, `enrollments_status_idx`, `payments_status_idx` (after M1), `payments_type_idx`, `lesson_progress_status_idx`, `live_sessions_status_idx`; prefix-redundant `enrollments_studentId_idx`, `notifications_userId_idx`, `mentor_students_mentorId_idx`.
- Risk: a "duplicate" removed from the schema but not the database (or vice versa) creates drift; ship both together. Rollback: `CREATE INDEX CONCURRENTLY` with the original definition (kept in the migration history).

### L2 — Foreign keys without a supporting index: no evidence of need

- 38 in the audit-ref schema (65 in production including `guidance_*`). Every column inspected is written only (`reviewedById`, `actorId`, `createdById`, …) or read by id. Tables are small. An unindexed FK only costs a scan when the parent row is deleted or updated, and `users` are soft-deleted.
- Decision: **add none.** Revisit with the production snapshot (sections 11, 12, 16) if a table passes ~100k rows.

### L3 — Query shapes to watch (no action now)

- `abandoned-checkout` (every 5 min) fetches all `PENDING` payments and filters in memory-side predicates (5,680 rows removed per call in the scaled copy, 1.7 ms). Experiment E1 (partial index on the full predicate) **did not help** (1.77 → 1.75 ms) — hypothesis rejected; leave as is. Revisit only if `PENDING` rows accumulate in the thousands.
- 153 `findMany` without `take` (7 without any `where`): mostly bounded by an id list or one student/course. The ones to paginate before bootcamps grow: `bootcamps.service.ts` (8 enrollment/session/payment reads), `bootcamp-roster.service.ts`, `chat-access.service.ts`, `users.service.ts:99,166,424`.
- 42 queries inside loops (21 writes). Hot-path candidates worth batching: `chat.service.ts:159` (`user.findUnique` per item), `users.service.ts:486`, `ambassadors.service.ts:311,1375`, `invoices.service.ts:105,159`. The scheduler loops are paged with keyset cursors and a time budget — correct.
- `announcements.service.ts:187` runs `Promise.all` inside one interactive transaction; the queries serialise on one connection. Harmless, misleading.
- `$transaction([...])` ignores `isolationLevel` in this Prisma version (documented in `payments.service.ts`); the two remaining `RepeatableRead` uses are interactive and honoured.

### L4 — Locking review (no deadlock found)

- Payments: `PaymentLockService` uses `pg_try_advisory_lock` (never blocks → cannot deadlock) on a dedicated pool; transactions then take `lockCourseAccess` (advisory xact lock) before any row lock (coupon) — order documented and consistent across checkout, manual payments, settlement, refund and access grants.
- Wallet (committed code): shared `(1293,1)` → student lock → requester lock; READ COMMITTED with retry, chosen after measuring `Serializable` queue loss. The only multi-lock path (`approveAdjustment`) always takes student then requester.
- Residual risks (low): a session-level advisory lock is lost silently if its connection drops while `work()` runs on another connection; 6 features share the 32-bit `hashtext()` keyspace without a namespace (`ambassadors`, `mentor-applications`, `intro`, `packages`, `quizzes`, `lifecycle`) so unrelated keys can collide into false contention; the wallet worker has no overlap guard (idempotency via `dedupeKey` makes it safe).
- Not done: a live contention/deadlock test on payment → refund → wallet (needs the API e2e suite on the isolated database).

## Top 20 queries worth tracking

Measured (scaled copy, `perf-audit-data/bench-baseline.csv`): unread count, notification list, refresh-token lookup, settlement scan, Tabby scan, abandoned-checkout scan, student enrollments, lifecycle discovery page, user payments, revenue report, admin payments list, progress by enrollment, admin users list, user search (`ILIKE`, 30 ms at 51k rows — `pg_trgm` only if it grows 10x), token purge.
Identified, not measured: announcement outbox claim (`UPDATE … SKIP LOCKED`), lifecycle outbox claim, certificate completion reconciliation (every minute), access-grant reconciliation (every minute), Discord role reconciliation (10 min), `lastLearningActivity` aggregate per lifecycle page.
The production ranking replaces this list once the snapshot (`pg_stat_statements`) is collected.

## Reproducing

```bash
scripts/db-audit/scale-synthetic.sql        # isolated etra_scale* only (guarded)
scripts/db-audit/bench/_setup.sql           # helper id tables
BENCH_LABEL=baseline scripts/db-audit/bench/run-bench.sh
psql -f scripts/db-audit/experiments.sql    # on a clone named etra_scale_after*
BENCH_DB=etra_scale_after BENCH_LABEL=after scripts/db-audit/bench/run-bench.sh
scripts/db-audit/ast-audit.cjs              # static Prisma/lock audit
scripts/db-audit/collect-readonly.sh        # production snapshot — dry-run until approved
```

Caveats: latency percentiles include the helper id-pick `SELECT`; the token-purge benchmark is invalid under 8 concurrent clients (they contend on the same rows) — use its single-run `EXPLAIN` (61 ms); CPU-per-run column is only populated in the second run.
