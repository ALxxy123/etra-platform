# ETRA Wallet — task context

## Scope / safety
- Current task: user selected Premium and explicitly approved architecture/policy proposals; implement wallet behind default-off flags.
- Additive migration authoring and isolated test database operations authorized; no production operations, merge, or deploy authorized. Provider/legal prerequisites remain binding before sensitive activation.
- Branch supplied by parent: feature/etra-wallet-rewards, base 39943a2. Preserve other agents edits.
- User specification: C:/Users/Gamer/.codex/attachments/f6a631c0-c111-4144-887f-d9dc98e20223/Pasted text.txt.
- Root AGENTS.md: synchronized SemVer for platform changes (root, web, api) and docs/releases/<version>.md; footer uses package version. Discovery-only docs do not change runtime.

## Stack (manifest requirements, not independently resolved install versions)
- pnpm 10.33.2 workspace; Node >=22 (.nvmrc 22); root/web/api 1.45.1.
- Web: Next ~16.4.2, React ^19.3.1, react-router-dom 7.18.4; active UI under prototype/ inside Next export shell.
- CSS: Tailwind ^4.3.3 plus custom CSS tokens; lucide-react ^1.61.0; React Query ^5.104.5, Zustand ^5.0.16.
- API: Nest ^11.1.28, Express ^5.3.0, Prisma ^7.10.1 with adapter-pg, PostgreSQL 18 (compose/CI), Zod ^4.6.7.
- TypeScript ^6.0.3; Vitest ^5.0.5 with SWC decorator metadata; Playwright 1.64.1; ESLint ^9.39.4.
- Redis 7 / BullMQ optional, Socket.io; S3 SDK, Sentry, PostHog integrations in manifests.

## Exact commands from root
- Install: pnpm install --frozen-lockfile
- Dev: pnpm dev (parallel API and web; web 3000); API only pnpm --filter @etra/api dev.
- Build: pnpm build (shared packages -> Prisma generate -> API -> web).
- UI build: pnpm build:web; API build with prerequisites: pnpm build:api.
- Lint: pnpm lint; type checking: pnpm typecheck.
- Unit/integration collection: pnpm test; focused: pnpm exec vitest run <relative-file>.
- Real database tests: pnpm exec vitest run apps/api/test, with dedicated TEST_DATABASE_URL; REQUIRE_E2E_DATABASE=1 prevents silent skip.
- WARNING test harness resets test schema via migrations; never aim it at shared/production DB.
- Browser: pnpm build:web then pnpm test:browser (desktop + Pixel 7, mocked API, exported web).
- Do NOT run pnpm start for inspection: it runs db:deploy and bootstrap-db before API.
- Do NOT run db:migrate/db:deploy or production verification for this stage.

## Relevant map
- apps/api/prisma/schema.prisma + migrations/: persisted domain, constraints and additive migration patterns.
- apps/api/src/modules/payments/: checkout-pricing.ts, checkout-sessions.service.ts, payment-lock.service.ts, payments.service.ts, manual-payments.service.ts, payment-products.ts, providers/.
- modules/enrollments/: enroll/revoke policies, shared course-access-lock.ts; modules/courses/: bootcamp capacity/access.
- modules/coupons/: scoped pricing, transactional reservations and redemption ledger.
- modules/settings/: settings.catalog.ts validated settings, pricing.service.ts fresh student verification eligibility.
- modules/wallet/: EXISTING MENTOR EARNINGS ledger, must remain separate from student rewards.
- modules/auth/, common/guards/: fresh JWT user lookup + roles/permissions; packages/constants/src/index.ts: permission catalog.
- modules/notifications/: durable notifications and dedupe keys; modules/invoices/: receipts/accounting; modules/guidance/: product settlement integration.
- apps/web/prototype/pages/bootcampScreens.tsx: actual purchase UI; pages/mentorWallet.tsx: existing mentor wallet.
- apps/web/prototype/AppRoutes.tsx: real route registration; nav/StudentTabBar.tsx: student navigation.
- apps/web/lib/api.ts: API transport; prototype/lib/checkoutQuote.ts: quote presentation.
- apps/web/prototype/theme/tokens.css, components/: real identity and reusable components.
- docs/operations/payment-link-lifecycle.md + coupon-reservations.md: unresolved provider assumptions and rollback rules.
- .github/workflows/ci.yml: build/unit + PostgreSQL e2e + browser and automatic main migration job.

## Conventions / examples
- Copy architectural structure from modules/wallet/wallet.module.ts and wallet.controller.ts, not its financial semantics.
- Copy pure pricing helper/test pairing from payments/checkout-pricing.ts and checkout-pricing.spec.ts.
- Controllers use @Permissions(PERMISSIONS.*), DTO validation and @CurrentUser; JwtAuthGuard + RolesGuard are global (app.module.ts:138).
- Domain service owns transactions; PostgreSQL advisory locks serialize payment and shared course access.
- Side-effect settlement is durable/retryable (settlementPending, settlementRetryAt); steps deduplicate independently.
- Notification side effects use deterministic dedupeKey. Never tie financial commit success to email delivery.
- Financial snapshots belong to sale, not mutable current settings; migrations include hand-written CHECK/partial unique indexes.
- Monetary legacy APIs currently use number/roundSar while DB uses Decimal; new reward arithmetic should use integer halalas or exact decimal and explicit boundaries.

## Likely future files (after approval only)
- New student-wallet module + shared types/validators; schema and additive SQL migrations; permission/settings catalogs.
- Payment quote/create/settle/refund + checkout lifecycle and manual payment policy; invoice/reporting integration.
- Enrollment locking and product handler boundaries as needed; notifications and outbox/reconciliation worker.
- New student wallet page/styles + actual route/nav and checkout controls; admin wallet pages.
- New concurrency/security/e2e tests and release note + synchronized package versions.

## Critical constraints
- Existing Wallet one-per-user (schema:1802), no purpose/holds/lots; reversal allows negative mentor debt (wallet.service.ts:99). Do not expose that as reward spending.
- Existing payment settlement writes PAID before retryable access/mentor/invoice steps (payments.service.ts:2132); student wallet debit must be atomically committed with funding state before granting access.
- Payment.amount currently serves external captured amount, sale total, mentor basis, reporting and invoice; mixed funding needs explicit order total + funding allocations.
- StreamPay FAILED can still accept retries; checkout timeout cannot alone release wallet hold. Late settlement policy currently grants access and alerts.
- Provider finality/auth/max late-settlement window explicitly UNVERIFIED in operational docs; sandbox verification blocks mixed funding release policy.
- Refund currently full Payment.amount; no split allocations or partial refund ledger.
- Financial relation Cascade deletions exist; new reward ledger must retain audit under account deletion.
- CI main push automatically migrates production, and runtime start migrates; future release approval must control both pathways.

## Services / verification limits
- Payment abstraction: StreamPay/card provider, Moyasar, Tabby, Mock; OFFLINE recorded bank transfers.
- Tabby availability configurable per test allowlist; provider-specific refunds select persisted provider.
- PostgreSQL is financial source of truth; Redis is not financial authority.
- CRANL referenced by CI as manual app deployment target; no live configuration checked.
- No env files/secrets, live APIs or DB consulted. Source-level evidence only; no assertion that production flags/providers are enabled.
