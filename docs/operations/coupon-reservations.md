# Coupon checkout reservations

Coupon quota is reserved when the pending payment is committed. Validation and payment creation lock the coupon row in one short transaction, under the per-student/per-course access lock; provider requests happen after commit. Both the global limit and the per-user limit include reservations.

## Since 1.40.0

A buyer has at most one open checkout per bootcamp (`payments.checkoutKey`, unique). Repeating checkout with the same terms returns the same link and the same reservation; new terms supersede the old checkout. New links carry `valid_until` only when `payments.checkout.sendLinkExpiry = true`, using `payments.checkout.ttlMinutes`. Immediate provider deactivation on supersession requires lifecycle mode `live`.

A reservation ends automatically only when **all** of these hold — see [payment-link-lifecycle.md](payment-link-lifecycle.md):

1. The provider **confirmed** the link no longer accepts new payments: a deactivation response or a read-only `GET` showing `INACTIVE`, or showing that the link's own `valid_until` has passed. Submitting a deactivation request is never enough.
2. `payments.checkout.lateSettlementGraceHours` elapsed since that confirmation (StreamPay lets payments already in progress complete).
3. A final provider inspection confirms the link is **still closed** and `/insights` reports `amount_collected = 0`. Zero collection alone is insufficient; missing/unknown state, a future expiry or a reactivated link defers release.

The payment is then marked `FAILED` with `checkoutClosedAt`, which removes it from the reservation count. A payment that still completes afterwards is settled and flagged (`lateSettlementAt`, `couponOverQuota` when it exceeded a limit) and admins are alerted; nothing is refunded automatically.

`PAID` payments awaiting coupon-redemption settlement still retain quota. A definitive checkout rejection releases quota. An uncertain creation outcome with no returned provider link ID **never releases automatically**. An enabled job flags `unverified_creation` after expiry/grace only when a local `checkoutExpiresAt` exists. Mode OFF and rows without local expiry require explicit read-only inventory/manual provider reconciliation; no automatic flag is promised, and the hold remains. The missing local ID cannot establish that no link or captured payment exists.

Links created **before** 1.40.0 have no `valid_until`. They are released only after live deactivation is approved and confirmed (`payments.checkout.linkDeactivationMode = live`). Until then their reservations remain, exactly as in 1.39.x.

Mode `dry-run` performs real local reservation releases under the conditions above; provider reads do not make the overall operation non-mutating. Before initial customer exposure keep mode `off` **and** `payments.checkout.sendLinkExpiry = false` until sandbox payload, authentication, expiry and late-settlement evidence is verified. `off` stops the lifecycle job, while ordinary checkout creation and settlement continue. See the [integration gate and rollout](payment-link-lifecycle.md).

## Manual transfer with an unresolved electronic checkout

An expired/abandoned checkout is not evidence that an electronic payment cannot settle. Shared course-access and payment locks serialize manual recording and electronic settlement. A link still known to accept a new payment blocks a transfer that could double-charge the buyer. Where an expired, declined or uncertain electronic source remains unresolved, **finance permission alone is denied**: an administrator with `ACCESS_GRANT` must supply a note of at least 10 trimmed characters authorizing the overlap. Preserve the actual received amount, audit record, expected amount and `overlapsOnlinePaymentIds`; investigate any later electronic capture through the ordinary financial reconciliation flow. Do not silently discard it or revoke independently valid paid access on a refund.

## Rollback and quota compatibility

Released holds do **not** necessarily stay released under 1.39.x. In 1.39.1 the reservation predicate ignores `checkoutClosedAt`; a closed `FAILED` StreamPay payment with its retained provider reference, or a closed uncertain request with `metadata.couponHoldActive = true`, is counted again. Both global quota and the buyer's quota can be exhausted by these historical rows even though the provider link is closed. `PAID` payments without a redemption continue to reserve quota, as intended; completed redemptions remain counted through the redemption ledger.

Do not repair this by deleting payments, clearing provider references/coupon IDs, changing financial statuses or resetting coupon counters. Keep the corrected release with lifecycle mode `off` during an incident. Any older-code compatibility release must retain `checkoutClosedAt IS NULL` in **all** reservation counts and the current financial safeguards, with isolated fixture verification before use. An unmodified downgrade is prohibited where closed matching holds or unresolved payment overlaps exist. Follow the full [rollback procedure and prohibitions](payment-link-lifecycle.md#rollback); leaving the additive schema in place alone is insufficient.

## Flagged reservations — operator reclaim after confirmed provider finality

The job never releases a payment whose `linkDeactivationError` is set (including `unverified_creation`, missing/deleted provider links, rejected deactivation or collected/completed resources). Unverifiable temporary states retry with backoff, stop after 12 attempts and escalate once with deduplicated alerts. Authentication incidents pause lifecycle checks for 30 minutes across workers through a shared internal setting. Exhausted retries may only be requeued after investigation, preserving errors/escalation/audit evidence; permanent flags require the manual procedure below. See [retry and outage operations](payment-link-lifecycle.md#retry-outage-and-review-operations).

1. Identify the payment, its coupon, and every provider link/payment attempt associated with it. For a request whose response was lost, locate the provider resource using the original `metadata.paymentId`; absence of a local provider ID is not evidence that creation failed.
2. If money was collected, reconcile it through the ordinary financial flow (settle the payment from the verified provider event, or refund it) — do not release the reservation.
3. Otherwise obtain provider evidence that all attempts are terminal, no money was collected, and no attempt can still settle. If that cannot be established, retain the reservation.
4. A database operator can then close the reservation in a transaction: lock and re-read the payment, verify its status is `PENDING` or `FAILED` and that it has no redemption, record the evidence, operator ID and timestamp in `payment.metadata.couponReservationRelease`, then set `status = FAILED`, `checkoutClosedAt = now()` and `checkoutKey = NULL`. Keep `couponId`, discount amounts, provider references and the rest of the metadata. Do not delete the payment or reset the coupon redemption counter. Append a `payment_link_audits` row (`phase = release`, `outcome = released_manual`).

This manual operation is intentionally conditional on provider evidence; neither a customer assertion nor a deactivated link by itself authorizes release. It must not race a payment settlement or be used for a paid/refunded payment.

## Historical waived payments

New waived checkouts store zero collected revenue plus `gatewayWaived`/`waivedAmount` metadata. Older sub-riyal `PAID` records have no reliable waiver marker. Do not infer that they were uncollected from their amount alone or automatically rewrite prior revenue, invoices, wallet credits, or ambassador sales; reconcile those records against provider evidence first.

Provider references: [update payment link status](https://dev-docs.streampay.sa/api/v2-payment-links-update-status/), [create payment link / valid_until](https://dev-docs.streampay.sa/api/v2-payment-links-create/), [organization GET](https://dev-docs.streampay.sa/api/v2-payment-links-get/) and [insights](https://dev-docs.streampay.sa/api/get-payment-link-insights-api-v-2-payment-links-payment-link-id-insights-get/). Exact organization response fields, insights authentication (`JWTBearer` versus API-key integration), expiry behaviour and the maximum late-settlement window remain **UNVERIFIED**; mocked tests do not resolve them.
