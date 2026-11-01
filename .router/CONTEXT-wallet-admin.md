# Wallet admin redesign / grants recon — 2026-10-25

## Scope and invariants
- User asks for professional admin wallet UI and crediting one, selected, or all students; complete relevant missing admin flows.
- Do not deploy, merge main, run production migrations, grant real balances, or change live flags for this implementation task.
- Preserve untracked docs/operations/cranl-wallet-startup-incident-2026-10-25.md and existing .router state.
- AGENTS.md: synchronize root/apps/web/apps/api SemVer and add docs/releases/<version>.md. Current manifests all 1.46.3; bulk functionality is compatible new feature => MINOR.
- Prior .router/CONTEXT.md describes original wallet implementation and stale 1.45.1 state; use this task-specific supplement.

## Stack / commands
- pnpm 10.33.2; Node >=22 (.nvmrc 22); TS ^6.0.3; Vitest ^5.0.5; Playwright 1.64.1.
- Web: Next ~16.4.2, React ^19.3.1, react-router-dom 7.18.4, lucide-react ^1.61.0, Tailwind ^4.3.3 plus incumbent component CSS.
- API: Nest ^11.1.28, Prisma/client/adapter-pg ^7.10.1, pg ^8.23.1, Zod ^4.6.7; PostgreSQL 18 tests.
- Root `pnpm dev` runs API and web; web `pnpm --filter @etra/web dev` port 3000.
- `pnpm lint`; `pnpm typecheck`; `pnpm test` (Vitest, DB e2e skipped without TEST_DATABASE_URL).
- Focus API: `pnpm exec vitest run apps/api/test/student-wallet.e2e.spec.ts apps/api/test/student-wallet-concurrency.e2e.spec.ts` with isolated TEST_DATABASE_URL and REQUIRE_E2E_DATABASE=1.
- `pnpm -r --filter "./packages/*" build`; `pnpm --filter @etra/api db:generate`; `pnpm --filter @etra/api build`; `pnpm build:web`.
- `pnpm exec playwright test apps/web/e2e/student-wallet.e2e.ts` after build:web; desktop 1440x900 and Pixel7 projects. Static apps/web/out served by scripts/serve-web-out.mjs on 4173 (WEB_OUT_PORT override).
- API tests e2e-setup.ts reset public schema from real migration files; NEVER set TEST_DATABASE_URL to production. fileParallelism=false.

## Existing surfaces and contracts
- `/admin/wallet`: apps/web/prototype/AppRoutes.tsx lazy-loads pages/adminWallet.tsx through StudentWalletGate admin; nav/config.ts entry label محافظ الطلاب.
- adminWallet.tsx combines lookup, balances, wallets list, detail modal, adjustments and policies; adminWalletOps.tsx combines reports, hold reviews, late payments.
- adminWallet.css is two compressed lines of thin list/form styles; no overview hierarchy, sections/tabs, professional recipient grant flow.
- Shared UI to preserve: components/Card, Button, Modal, PageHeader, ResourceState; useBackendResource loading/error/empty/retry; backendPost/backendErrorMessage/useBackendUser.
- Student wallet reusable WalletMoney/formatWalletMinor/walletDate/WalletTransactions live in pages/studentWallet.tsx. Amounts are exact minor-unit decimal strings; use BigInt, never floating arithmetic for balances.
- capabilities shape in lib/studentWalletAvailability.ts: visible/creditsEnabled/spendEnabled/cashbackEnabled/refundToWalletEnabled plus optional admin permission booleans.
- Single grant entry exists but hidden unless canCreateAdjustment && creditsEnabled. Flags default off; this explains missing admin action to user. Better show action with explanatory disabled state rather than silently hide.
- Existing student lookup calls `/users?role=STUDENT&pageSize=20&page=<n>&q=<search>`; requires users.read, so wallet-only operator needs dedicated scoped recipient API rather than this generic endpoint.
- Wallet list contains only already-created wallets. Student search can select a student without a wallet, and existing detail/read creates wallet lazily.
- Existing admin detail offers CREDIT/DEBIT, GIFT/COMPETITION/COMPENSATION/SPECIAL/SETTLEMENT, category, positive SAR, reference, reason, before/after, submit for approval; no batch path.
- Existing global policy panel allows only seven keys; APIs support more catalog keys. Pending adjustments are visible only inside each student's modal, no global queue UI.
- Reports UI includes liabilities and reconciliation, but no activity date form/export and no normal operational section navigation.

## API / financial boundaries
- student-wallet.controller.ts is controller prefix `/student-wallet`; endpoint paths relative to API client.
- GET admin/wallets => cursor paging, q, limit <=50; admin/wallets/:userId and /transactions => details permission.
- GET admin/adjustments?userId optional => newest50, nextCursor null. POST admin/adjustments takes strict {userId UUID,amountMinor /^[1-9]\\d{0,11}$/,direction CREDIT|DEBIT,category PROMOTIONAL|COMPENSATION|REFUND,kind,reason 5..500,reference1..180}; header idempotency-key <=128 `[A-Za-z0-9:_-]+` required.
- POST admin/adjustments/:id/approve uses wallet.adjustment.approve. POST create checks wallet.credit or wallet.debit by direction. No reject endpoint for adjustments.
- requestAdjustment forbids actor==recipient and category REFUND, validates kind/category, stores pending request+audit, 24h expiry. Its lock lazily creates wallet but does not check user.role.
- approveAdjustment forbids requester or student from approving; amount >1000 SAR fails SENIOR_STEP_UP_REQUIRED. It ALSO caps total requester approved amounts at 500 SAR per Riyadh calendar day; caps all directions/categories. Thus >500 per request cannot currently approve even though separate 1000 cap exists.
- Daily cap is protected by requester advisory lock across recipients. Student lock and shared policy lock serialize money updates; credit/debit preserve immutable journal/postings/lots/outbox and feature flags/frozen status.
- transaction(work,tx?,studentKey?) retries Prisma P2034/P2028; base READ COMMITTED/maxWait10s/timeout20s. Don't call each-recipient transaction from inside another queued transaction.
- credit requires active nondeleted owner, creditsEnabled and allowlist eligibility, active wallet. Core lock/user fetch does not require STUDENT role; new recipient API must enforce role/status/deletedAt.
- Policy preview/request/approve: strict studentWallet catalog keys, reason/evidence, independent approval; mixedSpendEnabled/refundToWalletEnabled true explicitly forbidden pending separate provider review. Do not weaken these gates.
- Permission constants packages/constants/src/index.ts: wallet.read/details/reports/credit/debit/adjustment.approve/policy.manage/export/audit.read plus review permissions; ADMIN all, FINANCE currently no wallet permissions. Never broaden FINANCE automatically.
- Current tables in schema.prisma: StudentWalletAdjustment, StudentWalletAudit, StudentWalletPolicyChange; no campaign/bulk entities or recipient snapshots.

## Original spec / exact gaps
- Full spec: C:/Users/Gamer/.codex/attachments/f6a631c0-c111-4144-887f-d9dc98e20223/Pasted text.txt.
- §8.2 asks student/name/email/accountID/available/reserved/earned/spent/latest activity/status/details; search/filter/sort/paging/export by permission. Current list only name/email/available/status, q+cursor.
- §8.4 asks selected student, valid amount, addition type, clear reason, optional description/reference, before/after preview, confirmation. Types: administrative gift, competition, compensation, special reward, financial settlement; student sees suitable public reason.
- §8.5 corrective debit must retain original transaction, link reversal, prohibit overdraft, document reason, protected permission/approval. Current SETTLEMENT exists but no original journal linkage UI.
- §8.6 distinct privileges, propose amount limits and independent approval for sensitive changes; prevent self-approval and self-awards.
- Original §8.4 is singular student; latest user explicitly expands to all students. Do not treat bulk as merely a CSS change.
- architecture.md proposes <=100 SAR/action and500/day low-tier, independent finance above; >1000 senior step-up deferred. Current implementation uses independent approval for every grant and hard500/day. Must resolve bulk budgeting conservatively without silently bypassing existing policy.

## Suggested safe bulk contract
- Dedicated GET admin/recipients?q&cursor&limit for active nondeleted STUDENT accounts with minimal id/name/email + eligibility/reason; use wallet.credit/details, not users.read.
- POST admin/grants/preview {audience:'SELECTED'|'ALL',userIds?:UUID[],amountMinor,kind:GIFT|COMPETITION|COMPENSATION|SPECIAL,reason,reference?}; return recipient snapshot/token or hash, count, perStudentMinor,totalMinor, exclusions/reasons, explicit independentApprovalRequired and policy limits.
- POST admin/grants with preview id/hash plus idempotency-key; persist recipient snapshot so 'all' never drifts after confirmation. Preview must not create wallets or money movements.
- Persist campaign+recipient rows (additive migration) for durable idempotency, approval and progress; avoid a single long transaction for thousands of students.
- Independent approver executes/resumes with per-recipient deterministic business keys and ledger tx; never approve own campaign or credit approver/requester. Recheck feature/active/frozen/allowlist before execution; expose partial progress/skips/errors honestly.
- If preserving existing500/day cap, preview must clearly block campaign total beyond remaining budget; do not chunk grants to evade it. If approved campaign budget semantics added, document and explicitly distinguish them from existing manual daily policy.
- Global approval queue tab, recipient scope switch, preview summary and accessible confirmation, loading/error/empty states, RTL responsive tables/cards; keep student data out of inappropriate summaries.

## Tests and likely files
- Copy API pattern apps/api/test/student-wallet.e2e.spec.ts: real Nest guards+PG ledger; helper user()/flag()/grant(); createTestApp/resetTestSchema. Concurrency tests already exercise independent approval, requester daily cap, same request double-approve and self award.
- Copy browser fixtures apps/web/e2e/student-wallet.e2e.ts and fixtures.ts: signIn, mockApi, collectPageErrors, expectNoHorizontalOverflow; screenshots under output/playwright. Browser mocks do not prove financial authorization.
- Existing admin journeys cover single grant idempotency, policy previews, disabled writes, holds/reviews, reports; extend for scope modes, preview invalidation, retries, role gating, all count/total, approval.
- Primary UI: pages/adminWallet.tsx, adminWallet.css, adminWalletOps.tsx; likely split new grant composer/overview components, update lib/studentWalletAvailability.ts if new booleans.
- Primary backend: student-wallet.controller.ts/service.ts/module.ts; likely new student-wallet-grants.service.ts; schema.prisma + new migration; constants only if new permissions actually needed.
- Add meaningful tests for recipient filtering (non-STUDENT/deleted/inactive/frozen/allowlist), snapshot consistency, idempotency changed payload, independent actor, same campaign approval concurrency, resume without double-credit, total cap.
- External services: no provider calls needed for admin grants; reuse notification outbox after commit. No production/CranL/StreamPay interaction required to build or test.
