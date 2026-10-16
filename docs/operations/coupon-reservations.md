# Coupon checkout reservations

Coupon quota is reserved when the pending payment is committed. Validation and payment creation lock the coupon row in one short transaction; provider requests happen after commit. Both the global limit and the per-user limit include reservations.

Reservations no longer expire after 60 minutes. A StreamPay link can remain payable after that time, and an attempted payment marked `FAILED` can still be retried through the same link. `PAID` payments awaiting coupon-redemption settlement also retain quota. A definitive checkout rejection releases quota; a network timeout or other uncertain provider outcome retains it.

This deliberately means an abandoned checkout can occupy a coupon indefinitely. There is no learner-facing release operation and no automatic cleanup based on age. Monitor limited coupons for abandoned reservations. Do not promise a one-hour release to customers.

## Operator reclaim after confirmed provider finality

1. Identify the payment, its coupon, and every provider link/payment attempt associated with it. For a request whose response was lost, locate the provider resource using the original `metadata.paymentId`; absence of a local provider ID is not evidence that creation failed.
2. Deactivate the link in the provider dashboard or through its documented status API. StreamPay explicitly says deactivation stops new payments but **does not stop payments already in progress**. Link expiry alone is also insufficient evidence of finality.
3. Obtain provider evidence that all existing attempts are terminal, no money was collected, and no attempt can still settle. If that cannot be established, retain the reservation. If money was collected, reconcile/refund it through the ordinary financial flow instead.
4. A database operator can then reclaim the reservation in a transaction: lock the coupon row first, lock and re-read the payment, verify its status is `PENDING` or `FAILED` and that it has no redemption, preserve the coupon ID/code and the provider finality evidence, operator ID, and timestamp in `payment.metadata.couponReservationRelease`, then set `status = FAILED` and `couponId = NULL`. Preserve the discount amounts, provider references, and all other metadata. Do not delete the payment or reset the coupon redemption counter.

This manual operation is intentionally conditional on provider evidence; neither a customer assertion nor a deactivated link by itself authorizes release. It must not race a payment settlement or be used for a paid/refunded payment.

## Historical waived payments

New waived checkouts store zero collected revenue plus `gatewayWaived`/`waivedAmount` metadata. Older sub-riyal `PAID` records have no reliable waiver marker. Do not infer that they were uncollected from their amount alone or automatically rewrite prior revenue, invoices, wallet credits, or ambassador sales; reconcile those records against provider evidence first.

Provider references: [update payment link status](https://docs.streampay.sa/api/v2-payment-links-update-status/) and [create payment link / valid_until](https://docs.streampay.sa/api/v2-payment-links-create/).
