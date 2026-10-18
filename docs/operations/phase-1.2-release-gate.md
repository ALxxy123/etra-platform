# Phase 1.2 release gate — 1.40.1

Date: 2026-10-18 (Asia/Riyadh). Worktree: `C:/tmp/etra-sec-phase1`, branch `security/checkout-lifecycle-phase1`. This report supersedes the earlier 1.40.0 validation/rollout notes.

## 1. Implemented fixes

| Area | Implementation and regression files |
| --- | --- |
| B1 authorization, preserved amounts and overlapping sources | `apps/api/src/modules/payments/manual-payments.service.ts`, `manual-payments.service.spec.ts`; `apps/api/test/manual-payment-value.e2e.spec.ts` |
| Checkout serialization and current paid/access recheck | `apps/api/src/modules/payments/checkout-sessions.service.ts`, `apps/api/src/modules/enrollments/course-access-lock.ts`; `apps/api/test/checkout-lifecycle.e2e.spec.ts` |
| B2 strict response parsing and total request deadline | `apps/api/src/modules/payments/providers/streampay.provider.ts`, `streampay.provider.spec.ts`, `payment-provider.interface.ts` |
| B2 final closure/grace validation and uncertain creation retention; B3 retry scheduling/auth pause/alerts | `apps/api/src/modules/payments/payments.service.ts`, `link-reconciliation.ts`, `link-reconciliation.spec.ts`, `payment-lock.service.ts`; `apps/api/test/checkout-lifecycle.e2e.spec.ts` |
| Independent entitlement sources through refund and grant revocation | `apps/api/src/modules/enrollments/enrollments.service.ts`, `apps/api/src/modules/access-grants/access-grants.service.ts`, their unit suites; `apps/api/test/refund-entitlement.e2e.spec.ts` |
| D1 quota/rollback semantics and additive historical migration | `docs/operations/payment-link-lifecycle.md`, `coupon-reservations.md`; `apps/api/test/checkout-rollback.e2e.spec.ts`; `apps/api/prisma/migrations/20261018120000_checkout_lifecycle/migration.sql` |

## 2. Verification evidence

All checks below completed successfully on 2026-10-18. Database runs used dedicated disposable PostgreSQL 18 at loopback port 55491 (`etra_phase12_codex_1018`, `etra_phase12_codex_final`, and a separate historical baseline), never the separate instance on port 5432. Payment/email network calls in E2E were stubbed; no real provider compatibility is inferred.

| Check | Evidence |
| --- | --- |
| Full API E2E | `pnpm exec vitest run apps/api/test --reporter=dot`: **43 files / 491 tests passed**, no skipped files/tests. Log: `.router/e2e-full.log`. This full run started before final review additions; affected suites were rerun after the relevant changes below. |
| Expanded affected E2E | Checkout lifecycle, manual value authorization, refund entitlement, historical rollback and payment flow: **5 files / 84 tests passed**. After the last null-collection/fresh-grace additions, final lifecycle rerun: **43/43 passed**. Manual: 13; refund: 11; historical migration/rollback: 2. Logs: `.router/affected-final.log`, `.router/lifecycle-last.log`. Counts overlap; do not add them together as independent tests. |
| Full unit suite (all workspaces) | `pnpm exec vitest run --exclude '**/*.e2e.spec.ts'`: **288 files / 2,887 tests passed**. Final affected unit rerun: **20 files / 389 tests passed**. Logs: `.router/unit-final.log`, `.router/affected-unit-last.log`. |
| Type checks | Root workspace/package, API and web type checks passed; final API check passed after review changes. Logs: `.router/typecheck-final.log`, `.router/api-typecheck-last.log`. |
| Lint | Root API/web lint passed with **0 errors**, one pre-existing web warning at `apps/web/lib/api.ts:91` (relative navigation). Final API lint passed. Logs: `.router/lint-final.log`, `.router/api-lint-last.log`. |
| Production builds | Root shared packages + Prisma generation + API + web production build passed at 1.40.1. Final API build passed after source review changes. Logs: `.router/build-final.log`, `.router/api-build-last.log`. Web emits its existing static-export warning. |
| Migration verification | Historical fixtures replayed the actual migration and verified unchanged financial fields/defaults, then demonstrated global/per-user rollback quota regression. `prisma migrate status`: **67 migrations, up to date**. Schema diff matches an independently replayed HEAD historical baseline **exactly**: two existing unrelated foreign-key action differences (`mentor_application_cvs`, `student_proof_files`); no new drift. Logs: `.router/migration-status.log`, `.router/migration-baseline-diff.log`, `.router/migration-current-diff.log`. Diff SQL was read-only output, never applied. |
| Resulting diff review | Independent financial and reconciliation reviewers found the initial grant, creation-release, grace and preflight race defects; all were fixed and re-reviewed with **no remaining actionable findings** in B1/B2/B3/F03 paths. Final `git diff --check` passed. Existing uncommitted work was preserved. |

## 3. Remaining risks

- No provider-supported upper bound for in-progress settlement has been established. The grace interval is a policy margin, not proof that a later capture is impossible. Late/duplicate money is retained, settled and escalated; no automatic refund is invented.
- Partial or currency-mismatched electronic capture requires manual review through the existing amount-mismatch alert path; it cannot silently grant full access. Provider dashboard partial-refund semantics remain unverified.
- Uncertain creation without a provider ID, deleted resources and exhausted retries intentionally retain quota until authorized reconciliation. Customer service may use the explicitly approved administrative manual-transfer path, preserving the overlap reason/audit.
- An in-flight job can finish after mode changes; drain workers before treating OFF as effective. Shared locks require all writers to run compatible code against the same PostgreSQL database. Do not mix old checkout writers with the corrected release.

## 4. Provider assumptions still UNVERIFIED

Actual `valid_until` acceptance/enforcement; organization GET response envelope/fields; insights envelope, `amount_collected` units and zero semantics; status update response; late settlement after expiry/deactivation; endpoint-specific authentication/scopes and environment. Public organization GET docs expose the endpoint without a successful response schema. The insights reference describes JWTBearer while the adapter sends `x-api-key: base64(key:secret)`; this must be resolved with actual sandbox evidence/provider confirmation, not a guessed envelope or header change.

Official references: [organization GET](https://dev-docs.streampay.sa/api/v2-payment-links-get/), [creation/expiry](https://dev-docs.streampay.sa/api/v2-payment-links-create/), [status updates](https://dev-docs.streampay.sa/api/v2-payment-links-update-status/), [insights](https://dev-docs.streampay.sa/api/get-payment-link-insights-api-v-2-payment-links-payment-link-id-insights-get/). Documentation was reviewed through Context7 and official pages; no authenticated provider request was made.

## 5. Rollback assessment

The migration is additive, but an unmodified 1.39.x binary ignores `checkoutClosedAt` and can count closed FAILED StreamPay/uncertain rows as reservations again, exhausting global and per-user quotas. It also drops checkout/manual/refund safeguards. A guaranteed safe raw code-only rollback is unavailable. Keep corrected code with OFF, or review a compatibility backport retaining the closed-hold predicate and financial locking/entitlement logic. Preserve financial rows, provider IDs, metadata, redemptions, audits and schema. Full restrictions and the drain procedure are in [the rollback runbook](payment-link-lifecycle.md#rollback).

## 6. Production configuration requirements

Before exposing checkout: explicitly configure `payments.checkout.linkDeactivationMode = off` and `payments.checkout.sendLinkExpiry = false` and verify effective values on every instance. Current defaults are dry-run and expiry enabled, so defaults are not an approved rollout. Keep webhooks and normal financial reconciliation available. Retain the additive schema and monitor paid-settlement retries, overlap alerts, unresolved link reports and quota holds.

To enable the new integration later, obtain explicit authorization and sandbox-only credentials; isolate test customer records from real customers; record redacted creation → capture/webhook → invoice/redemption/access evidence, declines/retries, expiry, deactivation, zero/positive insights, malformed/missing states and late/duplicate settlement. Confirm credential requirements and finality with the provider. Only then approve expiry, DRY-RUN local releases and eventually LIVE deactivation. No live or sandbox payment-provider endpoint was called in this task.

## 7–10. Mode decisions and final verdict

| Decision | Verdict | Conditions |
| --- | --- | --- |
| Code readiness | PASS for local remediation scope | Automated checks and independent source review passed. This does not certify a real provider or approve deployment. |
| Deploy with OFF | CONDITIONAL GO | Only OFF **plus** expiry sending disabled, additive migration applied, compatible workers, operational review and existing payment integration already accepted. This is a technical assessment, not deployment authorization. |
| DRY-RUN independently safe | NO-GO | It performs real local coupon releases and provider reads; contract/finality must first be validated. No PATCH does not imply no financial mutation. |
| LIVE safe | NO-GO | Real provider resources may be deactivated; all provider gates and explicit approval are required. |
| Final production verdict | NO-GO for enabling the new provider lifecycle | Provider integration remains UNVERIFIED regardless of automated test success. Restricted OFF deployment is conditional as above. |
