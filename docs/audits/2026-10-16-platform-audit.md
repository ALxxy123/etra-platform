# Platform audit — 16 October 2026

Scope: email/password incident follow-up and risk-based review of account, payment, learning, administration, storage and operations flows. Release: **1.39.1**. The independently merged 1.39.0 registrations feature is preserved; its admin authorization and query boundary were also reviewed.

## Outcome

The login incident was fixed in 1.38.1: a scoped JSON parser prevented Nest from installing the ordinary global parser, so valid login requests arrived with an undefined body. Explicit parser registration and HTTP regressions protect ordinary JSON limits, announcement imports and exact raw webhook bytes.

The subsequent scan found one high and twelve medium issues. [SECURITY_REVIEW.md](../../SECURITY_REVIEW.md) maps each to its fix and records the sandbox-key revocation still required. Additional functional/operational defects were fixed rather than treating a clean build as proof of correct behavior.

## Changes and evidence

| Area | Behavior now covered |
| --- | --- |
| Accounts | Concurrent reset/OTP has one winner; recovery invalidates prior sessions; delayed refresh cannot restore logout; realtime expiry/reconnect is enforced. |
| Payments | Callback path injection produces no API request; coupon reservation/payment creation serialize across buyers; late settlement retains its hold; duplicate redemption stays idempotent. |
| Accounting/refunds | Waived sub-riyal amounts are excluded from collected revenue, mentor credit and ambassador commissions. Invoices preserve subtotal and show the waiver. Verified payment-only IDs and invoice references support StreamPay refunds without guessing identity. |
| Learning | Revocation wins against in-flight progress and issued-certificate repair; quizzes enforce course/lesson binding, server deadlines and atomic grade/answer persistence. |
| Sessions/verification | Capacity, mentor attendance finality and time after lock waits are enforced. Mentor attendees cannot read peer goals. Proof conflicts roll back approval and verification together. |
| Uploads/privacy | Real SDK signature tests bind approved MIME and declared image length. Analytics sanitation covers nested URLs/referrers and sensitive DOM fields. |
| Startup | Preview validates every database destination before migrations/bootstrap, including host query overrides. Local Compose/static web startup and loopback exposure are corrected. |
| Operations | CranL helper uses current schemas and rejects stale builds; backups clean private temporary data, publish complete ciphertext atomically and fail on missing secrets. API CDN responses retain no-store. |

## Validation record

- Final merged release unit run: **2,829 passed**. The 431 database cases skip in this command when no test URL is supplied; they run separately against PostgreSQL.
- PostgreSQL 18 full run: 429 passed; two newly added deadline tests observed old transforms because source changed during the running process. A fresh run of all 10 session cases passed. Provider effects are mocked.
- Final merged desktop/mobile Playwright run: **225 passed**, one intentionally skipped because the identical live CSP widget check runs on desktop only. Callback injection, checkout, learner/admin flows and the merged registrations feature are covered.
- Final merged root lint/typecheck and API/web production builds passed. One existing web lint warning concerns deliberate full-page navigation on session expiration.
- Production dependency audit: zero known advisories. Whole-workspace audit: one unpatched development-only braces advisory, recorded in SECURITY_REVIEW.md. Vitest is upgraded to 4.1.12; patched overrides and lockfile are committed.
- Local Docker configuration and focused startup/storage helper tests passed. Actual image builds/startup require a daemon, which was unavailable.
- Live verification confirmed healthy database connectivity, strict CSP/headers, restricted CORS and API Cache-Control: no-store after the scoped CranL rule propagated. Final deployment must verify new version/build time; hosting currently omits the commit SHA.

These checks are not a live-provider acceptance pass. No real charge/refund, provider credential rotation, email to users or production restore was performed. Invalid registration checks create no accounts.

## Backup and recovery evidence

Required GitHub secrets were configured with sealed-box encryption without logging values. [Backup run 38915179235](https://github.com/ALxxy123/etra-platform/actions/runs/38915179235) produced encrypted artifact 12052471736 (approximately 7 MB).

The archive was restored into a separate PostgreSQL 18 instance with password authentication on loopback port 55440. Restore/completeness checks passed: 132 public tables, 982 users, 69 payments and 822 enrollments. The instance was stopped and its restored data removed; encrypted archive and Windows DPAPI recovery copy remain outside Git. No restored application was started, and production was never overwritten.

CranL also holds durable safety snapshot `30fa7752-956a-4c5f-8a0e-c71ec86d8f46`, created 16 October and expiring 23 October 2026. This temporary public-schema snapshot does not replace scheduled backups. See [recovery responsibilities](../operations/backups.md).

## Limits and follow-up

Sandbox-key revocation and an independently recoverable owner vault copy of the backup passphrase remain essential. Optional R2 delivery and Sentry are not configured. Proxy trust requires observation of the authenticated live chain. Indefinite coupon holds favor preventing overspend; release requires provider finality rather than a guessed timeout. Historical waived-payment corrections require provider evidence. MIME signatures do not replace content scanning or storage lifecycle controls.

The sealed baseline scan is stored locally in Codex Security state for commit `a3d4ab19c0d1821b2e84455f91db5307bbbb1c74`, scan ID `df40daac-befc-42af-a542-77fc681003f6`. Manual coverage was explicitly partial across critical components, not exhaustive proof. Its immutable artifacts describe the original findings; this document records remediation.

Measured scan usage: 30,134,866 total tokens (30,047,596 input including 28,673,024 cached; 87,270 output), 17,051 reasoning tokens, 9 threads. These are recorded measurements, not a billing estimate.
