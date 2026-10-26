# Payment-link lifecycle (1.40.0)

How ETRA stops StreamPay payment links, when a coupon reservation may be released, and how to move from dry-run to live safely.

## StreamPay guarantees used — and what is assumed

Source: StreamPay v2 developer documentation, reviewed 2026-10-18. **Integration status: UNVERIFIED. No sandbox or live StreamPay account was exercised**; automated tests use provider stubs. Official endpoint documentation is evidence of intended behaviour, not proof that the organization's credentials, payloads or payment finality satisfy this implementation.

| Behaviour | Status | Evidence / consequence |
| --- | --- | --- |
| `valid_until` on `POST /payment_links` | Field documented; actual acceptance/expiry **UNVERIFIED** | Sent only when `payments.checkout.sendLinkExpiry = true`; TTL comes from `payments.checkout.ttlMinutes`. See [create payment link](https://dev-docs.streampay.sa/api/v2-payment-links-create/). |
| `PATCH /payment_links/{id}/status` stops new payments; in-progress payments remain unaffected | Documented behaviour; actual response **UNVERIFIED** | Used only in `live` mode, including immediate supersession. Require explicit `INACTIVE` confirmation or a verified follow-up read. See [update status](https://dev-docs.streampay.sa/api/v2-payment-links-update-status/). |
| Maximum duration of processing/review/3-D Secure payments after expiry or deactivation | **UNVERIFIED; no documented upper bound established** | The 24-hour grace is a policy margin, not proof of finality. Later settlement is still accepted and flagged. |
| Organization `GET /payment_links/{id}` response | Endpoint documented; exact successful response structure **UNVERIFIED** | The exposed [organization GET page](https://dev-docs.streampay.sa/api/v2-payment-links-get/) contains no successful-response fields. Creation or consumer schemas do not verify this endpoint's envelope/fields. Missing/unknown state remains unverifiable and retains quota. |
| `GET /payment_links/{id}/insights` and `amount_collected` | Exact envelope, amount units, zero semantics and credentials **UNVERIFIED** | The [official insights reference](https://dev-docs.streampay.sa/api/get-payment-link-insights-api-v-2-payment-links-payment-link-id-insights-get/) must be checked against sandbox responses. Missing collection data defers release. |
| Provider authentication | **UNVERIFIED** | Insights documentation's `JWTBearer` requirement conflicts with the API-key based integration assumption. Current adapter sends `x-api-key` containing base64(key:secret); do not infer that it authorizes organization GET/insights/status merely because creation works. Confirm each endpoint's actual header, credential scope and environment with StreamPay. |
| Webhook deliveries are retried (`retry_count`, `next_retry_at`) | Documented | Settlement is idempotent (payment lock, unique redemption/invoice/sale keys); duplicates are covered by tests. |
| Refunds: `POST /payments/{id}/refund` accepts a partial `amount`; webhooks document `PAYMENT_PARTIALLY_REFUNDED` and multiple refunds per payment | Documented (OpenAPI + webhooks page, re-checked 2026-10-25) | `PAYMENT_REFUNDED` refunds the whole ETRA payment. Since 1.46.1 `PAYMENT_PARTIALLY_REFUNDED` is recorded (`gatewayPartialRefundAt`), escalated and freezes wallet cashback; ETRA still has no partial-refund ledger. No idempotency key exists on refunds. |
| Listing payments by link | `GET /invoices?payment_link_id=…&include_payments=true` (used since 1.44.3) and `GET /payments?invoice_id&statuses&from_date` | Gateway reconciliation and, since 1.46.1, wallet hold finality evidence (`docs/wallet/streampay-finality.md`). Payment status meanings and terminality are **not documented**. |
| Failed attempt keeps the link payable (`max_number_of_payments = 1` counts successful payments) | Assumed from 1.39.1 behaviour; not re-verified | A declined attempt keeps its checkout reusable; its reservation is held until the link is confirmed closed. |

### Before enabling expiry, `dry-run` or `live`, verify in an isolated StreamPay sandbox

1. A link with `valid_until` in the past refuses payment, and `GET` returns `valid_until` (and whether `status` changes).
2. `PATCH … INACTIVE` returns the PaymentLink object with `status = INACTIVE`; repeating it is accepted (idempotent) or returns a 4xx (which the job treats as "needs review").
3. A payment started before deactivation (hold at 3-D Secure) — does it complete, and after how long at most? Record the observed bound; lower the grace setting only on evidence.
4. `/insights` reports `amount_collected` for a paid link and `0` for an unpaid one.
5. A declined card attempt leaves the link payable; a second attempt succeeds.
6. Verify authentication separately for creation, organization GET, insights and status updates. Save redacted request/response evidence, including envelopes, field types, amount units, statuses and environment; never record secrets. Resolve `JWTBearer` versus API-key requirements with the provider before enabling reconciliation.
7. Exercise unknown/missing fields, lost creation responses and payments settling after expiry/deactivation. Establish a provider-supported late-settlement bound; a short observed sandbox delay alone cannot prove the maximum.

Use sandbox-only credentials and test customer records with checkout inaccessible to real customers. Validate creation → declined/retried payment → successful capture → webhook → invoice/redemption/enrollment, then expiry/deactivation → final reads → release and late-settlement review. These sandbox calls require explicit approval and are not performed by the mocked suite. Until evidence is recorded, keep new lifecycle integration behaviour disabled as described below.

## Modes — `payments.checkout.linkDeactivationMode`

| Mode | Provider calls | Reservation release |
| --- | --- | --- |
| `off` | lifecycle job: none | lifecycle job: none |
| `dry-run` (default) | lifecycle reads: `GET` + `/insights`; no provider status mutation | **Real local releases occur** for eligible links after verified expiry/closure, grace and final confirmed closure plus zero collection. Legacy and superseded links are reported once (`would_deactivate`) and are not deactivated. |
| `live` | adds `PATCH … INACTIVE` for legacy links and superseded links still inside their validity | as above, plus legacy/superseded links once their deactivation is confirmed |

`off` controls the lifecycle job; checkout creation and webhook/financial settlement remain operational. It does not disable `valid_until` on new checkout requests. Immediate provider deactivation of superseded links is gated by `live`. Set **both** `payments.checkout.linkDeactivationMode = off` and `payments.checkout.sendLinkExpiry = false` for the initial deployment before exposing checkout, until sandbox evidence verifies the new provider behaviours. This limits the new integration surface; it does not independently certify the existing payment integration.

**Dry-run is not independently non-mutating or safe without provider validation:** it writes local lifecycle/audit state and can release coupon reservations. Live also changes payable provider resources. Neither mode is approved for customer exposure by passing mocked tests.

## Retry, outage and review operations

The 5-minute job uses `payments.checkout.linkDeactivationBatchSize` (default 25) and a database-wide singleton lock; only one worker runs lifecycle reconciliation at a time. Never-checked links are selected first, followed by due retries ordered by next-attempt time, creation time and ID. Each provider request, including body parsing, has a **15-second deadline**.

- Network errors, timeouts, 429 and appropriate 5xx responses or unverifiable fields defer the link without releasing quota. Retry delay starts at 5 minutes, doubles and caps at 6 hours. **Automatic attempts stop at 12**; a single escalation audit (`escalated_unresolved`) and deduplicated admin summary are emitted. The first failure records `retry_scheduled`; intermediate attempts update diagnostic state without growing an audit row per retry.
- 401/403 stops the run as an integration incident. A 30-minute pause is persisted in the shared internal setting `internal.checkout.providerAuthPauseUntil`, observed by every worker and retained across restart. Review credentials/scopes. After the pause the next worker probes again; another authentication rejection rearms the pause. This affects lifecycle checks, not all ordinary checkout/settlement traffic.
- 404/deleted resources and non-retryable rejection require controlled manual reconciliation. No HTTP error proves absence of captured money. Collected/completed resources and other permanent flags also retain quota.
- An uncertain creation with no returned provider link ID **never auto-releases**. When the job is enabled and a local `checkoutExpiresAt` exists, it is flagged `unverified_creation` after that expiry plus grace. With mode OFF or expiry disabled (`checkoutExpiresAt = NULL`), no automatic flag is promised: include missing-reference uncertain payments in a read-only manual inventory and reconciliation queue. Use original `metadata.paymentId` and provider evidence to locate all resources/payments before any manual release.

For an exhausted retry, investigate the provider incident and preserve the original errors, escalation timestamp and audit evidence. An authorized operator may explicitly requeue it by resetting `linkCheckAttempts` and `linkCheckNextAt` only after recording the investigation and verifying it is still unresolved. Do not clear `linkCheckLastError`, `linkCheckEscalatedAt`, payment metadata or audit history to hide the incident. A permanent `linkDeactivationError` remains excluded from automatic processing; use the [manual reconciliation procedure](coupon-reservations.md#flagged-reservations--operator-reclaim-after-confirmed-provider-finality) rather than merely resetting retries. Admin alerts are deduplicated, with grouped daily summaries for bulk unresolved states.

## Rollout

1. Before exposing checkout, configure `payments.checkout.linkDeactivationMode = off` **and** `payments.checkout.sendLinkExpiry = false`. Deploy the additive migration `20261018120000_checkout_lifecycle` and corrected code with these effective settings; verify them on every instance. Defaults alone do not satisfy this gate.
2. Complete the isolated sandbox checks above and record evidence. Keep the new expiry/reconciliation behaviours disabled until their provider contracts and financial policy are verified. With approval, enable expiry and then `dry-run` on the validated environment; observe for at least 24 h using `GET /api/payments/admin/checkout-lifecycle` (finance read):
   - `deactivation.legacyLinks`, `legacyHoldingCoupons`, `legacyPossiblyInProgress` — what live would stop.
   - `deactivation.dryRunFindings` — any `would_deactivate` row whose `detail` says `collected_at_provider` is money received without a settlement here: reconcile it **before** going live.
   - Investigate `needsReview` and pending `release.releasableNow` entries; unverifiable or deferred resources must retain quota until their reconciliation conditions hold.
3. Review local releases as financial mutations, all escalation/overlap findings, authentication pauses and provider evidence. Monitoring time alone does not verify late-settlement finality.
4. With explicit approval and satisfied provider/financial gates, set the mode to `live`. Optionally start with a batch size of 5 and watch deactivation, deferred and review outcomes.
5. Incident switch: set mode to `off` and, if creation-time expiry is implicated, `sendLinkExpiry = false`. An in-flight run/request may finish; confirm all workers drain. Existing provider expiries/deactivations are not undone by these settings.

## Monitoring and alerts

- Admin notifications (already wired): "رابط دفع يحتاج مراجعة — حجزه باقٍ" (flagged link), "دفعة متأخرة تجاوزت حدّ الكوبون" / "دفعة وصلت بعد إغلاق عمليتها" (late settlement), "عملية مالية تحتاج استكمالاً" (settlement/refund retries).
- Log lines: `روابط الدفع (<mode>): أُوقف …، رُصد …، تأكّد …، حُرّر …` per run with activity; `⚠️ رابط الدفعة … يحتاج مراجعة`.
- Recommended external alerts (not built): any `payment_link_audits.outcome = 'collected_at_provider'` or `escalated_unresolved`; growth in deferred/retry counts or a future shared authentication-pause timestamp; old checkout keys correlated with retry/review state (age alone is not evidence of job failure); count of `metadata->>'lateSettlementAt'` per day. Intermediate retries intentionally do not emit one audit row each, so audit-row proportions cannot measure the request failure rate.

## Rollback

**An unmodified 1.39.x code rollback is not financially equivalent and must not be used as the incident kill switch.** The additive schema is readable by the old client, but that does not preserve application behaviour.

The 1.39.1 `CouponsService.resolveForPurchase` predicate (commit `1900780a7a1e0fad21a72780fcd915b541752fac`) counts `PENDING`, `PAID` without a redemption, `FAILED` StreamPay payments with a provider reference, and `FAILED` payments with `metadata.couponHoldActive = true`. It does **not** check `checkoutClosedAt`. Consequently a closed `FAILED` payment retaining its provider reference or uncertainty marker becomes a reservation again after a raw code rollback, reducing both global and per-user quota. Its amount, provider reference, metadata and closure timestamp remain stored; the old query simply ignores closure. Provider deactivation is not reversed, so this can reserve quota against an unpayable link indefinitely. Old checkout code also ignores `checkoutKey`/supersession and can create duplicate payable links.

### Safe incident procedure

1. Keep the corrected release deployed and set `payments.checkout.linkDeactivationMode = off`; also set `payments.checkout.sendLinkExpiry = false` if expiry behaviour is unverified or implicated. This stops subsequent lifecycle provider work and reservation releases, and suppresses expiry on newly created links. A run already in progress may finish; confirm all workers have drained before treating the switch as effective. Normal checkout/settlement paths are separate from these settings; existing provider resources retain their expiry/deactivation.
2. Preserve webhook ingestion and financial reconciliation. Disabling the lifecycle job does not prove that a pending provider payment cannot settle. Inventory open, closed, superseded and uncertain payments, unresolved manual/electronic overlaps, and pending settlements/refunds using read-only queries and retained audit evidence.
3. Prefer a forward fix with mode `off`. If older application code is unavoidable, build and review a **compatibility release**, retaining the additive schema and the corrected `checkoutClosedAt IS NULL` coupon-hold predicate in every global and per-user count. Also retain shared checkout/manual/settlement locks, overlap handling, and paid/refund entitlement safeguards. Verify it against the current data shape in an isolated copy with sensitive data removed. This is a reviewed backport, not a guaranteed code-only rollback.
4. Drain all newer workers before replacing binaries; do not run old and new checkout writers together. Keep a compatible settlement/webhook path available during the transition. Recheck quota counts and outstanding provider settlements before reopening checkout; retain mode `off` until provider compatibility and reconciliation gates are satisfied.
5. Keep all payment, redemption, invoice, manual audit and lifecycle audit records, provider references, metadata and the additive columns. Do not clear `couponId`, rewrite payment statuses, reset redemption counters, delete rows, or reactivate closed links to make old counts appear correct. Do not reverse this migration or drop its columns/tables.

### When raw rollback is prohibited

- Any released coupon hold exists whose row matches the historical predicate. The old code will reserve it again.
- Superseded/expired provider links, manual overrides with possible electronic overlap, late settlements, unsettled paid payments, or refund/entitlement reconciliation still need the new safeguards.
- Newer workers remain active, or nobody has verified the exact target binary, its coupon predicates and financial behaviour against the retained schema and fixtures.

Even when a read-only inventory finds none of these conditions, schema compatibility alone cannot certify an unmodified 1.39.x downgrade. Without a separately reviewed compatibility release, **there is no guaranteed safe code-only rollback**; remain on the corrected release with lifecycle mode `off` and issue a forward fix. The isolated migration/rollback fixtures in `apps/api/test/checkout-rollback.e2e.spec.ts` demonstrate preserved historical rows/defaults and the quota regression without modifying production records. They do not exercise a real provider or certify an older application binary.
