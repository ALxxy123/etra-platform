# StreamPay sandbox validation — 1.40.1 RC

**Status: NOT EXECUTED / provider compatibility UNVERIFIED.** This is an approval checklist, not permission to send requests. During the RC freeze, do not call either production or sandbox payment endpoints. An authorized operator must obtain separate explicit approval before executing this checklist.

## Preconditions and evidence boundary

- Obtain StreamPay's written confirmation of a sandbox-only API base, merchant/organization, test product, payment instruments and endpoint-specific credentials/scopes. Do not infer that a documented `dev-*` hostname is a safe sandbox. This document intentionally supplies **no executable provider hostname**.
- Define `SANDBOX_API_BASE` as the approved URL **including `/api/v2`**; `SANDBOX_WEB_ORIGIN` and `SANDBOX_ETRA_API_ORIGIN` must point to isolated ETRA infrastructure with disposable test data. Use no production IDs, customers, cards, webhooks or databases.
- Before any APP-* request, configure and independently verify **effective** `STREAMPAY_API_BASE = SANDBOX_API_BASE` on every isolated ETRA instance, sandbox-only `STREAMPAY_API_KEY`, `STREAMPAY_API_SECRET` and `STREAMPAY_WEBHOOK_SECRET`, plus `WEB_ORIGIN = SANDBOX_WEB_ORIGIN`. The adapter otherwise has a production URL fallback: an unset/mistyped base **prohibits execution**. Enforce an outbound allowlist for the provider-confirmed sandbox host and deny production destinations; template variables alone do not configure the application.
- Record the RC source fingerprint, Node/pnpm versions, effective settings, provider environment and provider confirmation reference. Use an operator-generated UTC run ID, dedicated ETRA test student/course/coupon and distinct payment IDs for each scenario.
- Begin with ETRA `payments.checkout.linkDeactivationMode = off` and `payments.checkout.sendLinkExpiry = false`. Enable new behaviour only within the approved isolated test environment for its specific scenario. DRY-RUN can release local quota and is a financial mutation.
- Authentication is an explicit gate: the adapter currently sends `x-api-key: base64(api-key:api-secret)`. The general documentation describes this header, while some endpoint references show `Authorization: Bearer`. Obtain an endpoint-by-endpoint answer. **Do not guess a Bearer token, silently switch headers, or infer GET/insights/PATCH access from successful creation.** If the approved credential contract differs from the adapter, stop and report incompatibility for a separately reviewed change.
- Product setup: pre-provision a sandbox-only one-time SAR product with a known price of `100.00` using the provider's approved procedure. Set `PRODUCT_ID` to its confirmed ID. ETRA checkout fixtures must remain payable at **at least 1 SAR after every discount**, avoiding zero/sub-riyal waiver paths. Validate separately that the adapter's product creation/update path targets this same sandbox account; do not repurpose an existing production product.

Each HTTP template below omits host and secret values intentionally. `PROVIDER_AUTH_HEADER` denotes the **provider-confirmed header name and value for that endpoint**, not a literal string to transmit. Use JSON request bodies exactly as shown after replacing test-only placeholders. Keep secrets in the approved credential store; no `curl -v`, shell history, HAR export or screenshots containing credentials.

## A. Provider contract requests

### SP-01 — Baseline checkout creation without expiry

```http
POST {SANDBOX_API_BASE}/payment_links
Content-Type: application/json
{PROVIDER_AUTH_HEADER}

{
  "name": "ETRA RC 1.40.1 sandbox baseline",
  "currency": "SAR",
  "items": [{ "product_id": "{PRODUCT_ID}", "quantity": 1 }],
  "custom_metadata": { "paymentId": "{ETRA_TEST_PAYMENT_ID}", "rcRunId": "{RUN_ID}" },
  "success_redirect_url": "{SANDBOX_WEB_ORIGIN}/payment/callback?paymentId={ETRA_TEST_PAYMENT_ID}",
  "failure_redirect_url": "{SANDBOX_WEB_ORIGIN}/payment/callback?paymentId={ETRA_TEST_PAYMENT_ID}&status=failed",
  "max_number_of_payments": 1
}
```

**Expected pass criteria:** authenticated success in the provider-confirmed 2xx contract, correct sandbox organization/product/currency/amount, one payable test link, metadata retained and redirects confined to the isolated ETRA site. The adapter requires top-level `id` and `url`; capture the actual response without assuming a wrapper or mapping a different identifier. Contradictory documentation/examples are insufficient evidence. A missing/changed field is an integration failure, not permission to patch the frozen candidate ad hoc.

### SP-02 — Expiry accepted and enforced

Repeat SP-01 for a **new** payment/run case, add:

```json
{ "valid_until": "{FUTURE_UTC_RFC3339_TIMESTAMP}" }
```

The timestamp must be in the future, with an agreed short sandbox test TTL, e.g. 10 minutes; do not assume the provider accepts already-past timestamps. Save the exact sent value. Before expiry, verify the link is payable. After expiry, attempt a **new** payment using the approved test instrument and verify it cannot capture funds. An already-started payment is a separate SP-07 case. Do not assume expiry changes `status` to INACTIVE; record the actual status and returned expiry. Confirm provider clock/timezone/precision and tolerated timestamp differences.

### SP-03 — Organization GET, before and after expiry/closure

```http
GET {SANDBOX_API_BASE}/payment_links/{LINK_ID}
Accept: application/json
{PROVIDER_AUTH_HEADER}
```

**Expected pass criteria:** response belongs to the requested sandbox link; obtain the provider-verified organization response schema and record the exact envelope, `status` spelling/type and `valid_until` type/timezone/null behaviour. The current adapter understands top-level ACTIVE/INACTIVE/COMPLETED and a parseable top-level `valid_until`; absent/unrecognized state must remain UNKNOWN. Do not borrow the consumer-portal or creation schema as proof of the organization GET schema. Missing fields must never count as confirmed ACTIVE or closed.

### SP-04 — Insights, zero and positive collection

```http
GET {SANDBOX_API_BASE}/payment_links/{LINK_ID}/insights
Accept: application/json
{PROVIDER_AUTH_HEADER}
```

Execute for a fresh unpaid link, a declined-attempt-only link and a successfully captured `100.00 SAR` link. **Expected pass criteria:** the provider verifies the exact envelope, numeric/decimal-string format, currency/units, zero semantics, update latency and whether processing payments can later change the value. Compare the paid value with the confirmed capture, without assuming `100` versus `10000`. The current adapter expects top-level `amount_collected`; missing, invalid or unverifiable data must retain quota. A momentary zero is not independent proof that an in-progress payment cannot settle.

### SP-05 — Deactivation of an unpaid link

Use a **new, still-valid unpaid sandbox link**:

```http
PATCH {SANDBOX_API_BASE}/payment_links/{LINK_ID}/status
Content-Type: application/json
{PROVIDER_AUTH_HEADER}

{
  "status": "INACTIVE",
  "deactivate_message": "ETRA RC sandbox link closed"
}
```

Then perform SP-03 and SP-04 for that same ID and attempt a **new** test payment. **Expected pass criteria:** explicit provider closure confirmation, no new capture accepted and zero collection for the unpaid case. The adapter accepts explicit INACTIVE in the PATCH response or follows with GET. A sent PATCH or HTTP 2xx alone is not proof of closure. Save the actual response; do not assume its envelope.

### SP-06 — Repeat deactivation and failed card retry

Repeat SP-05 once on the same sandbox link. Record whether the provider returns a supported confirmed state or a documented error; **do not assume idempotent success** or interpret a 4xx as evidence of no money. Separately, on another still-valid link perform a documented test-card decline, then a successful retry. Record whether `max_number_of_payments=1` limits successful captures or attempts. The ETRA expectation is that a declined StreamPay attempt can reuse the same link; incompatible provider behaviour blocks enabling the integration.

### SP-07 — In-progress payment across expiry/deactivation

Using only a provider-supported test mechanism, start a payment and hold it at 3-D Secure/processing. While held, let its expiry pass or execute SP-05. Then complete/reject that original attempt. Capture timestamps for initiation, expiry/PATCH, provider capture, insights changes and each signed webhook delivery.

**Expected pass criteria:** every confirmed captured amount is traceable to ETRA and settled once; closure never discards a legitimate later capture. Determine whether an in-progress attempt can settle after the configured grace and obtain the provider's supported maximum finality bound. A short observed delay does **not** establish a maximum; an undocumented bound remains UNVERIFIED and requires financial policy review before enabling automatic releases. If the sandbox cannot reproduce the scenario, mark NOT TESTABLE and retain the integration gate.

### SP-08 — Errors, incomplete bodies and creation uncertainty

Use provider-approved sandbox errors or an isolated response-fault proxy. Do not delete financial records, change merchant-wide permissions or provoke production rate limits.

| Fault on lifecycle SP-03/04/05 (creation uncertainty is a separate final row) | Expected ETRA result |
| --- | --- |
| Missing/unrecognized status; ACTIVE without required expiry evidence; collection missing at final release; malformed JSON or unexpected wrapper | No release on unverifiable evidence; bounded diagnostic retries/escalation, no guessed ACTIVE/CLOSED. Explicit INACTIVE can confirm closure without valid_until. A PATCH result need not include collection; the later final inspection must verify it. Unverifiable final closure invalidates old proof and requires fresh grace after reconfirmation. |
| 401/403 | Stop the lifecycle run, shared 30-minute pause across two instances/restart, one stable incident notification identity; no per-link conclusion about captured money. |
| 404/deleted reference | Manual reconciliation flag, retained quota, no automatic inference that no capture occurred; newer candidates still process. |
| 429, 408, temporary 5xx/network outage | Backoff from 5 minutes, cap 6 hours, stop automatic attempts at 12; first failure and one escalation audit rather than unbounded audit/alert growth. |
| Stalled headers or body | 15-second total request deadline; worker lock eventually released and later candidates can run. |
| Creation request reaches provider but its response is lost | No returned ID is not proof of failure. Retain reservation; reconcile using `metadata.paymentId`. Flag automatically only when enabled-job/local-expiry eligibility holds; otherwise inventory manually. Later valid capture must still reconcile. |

Do not intentionally issue duplicate POST requests after a lost response unless the provider has supplied a verified idempotency contract. No such contract is assumed by this checklist.

These lifecycle error outcomes must not be generalized to creation: a definitive creation rejection is handled by `openGateway` and can release its uncreated checkout reservation. Creation 401/403 does not itself run the lifecycle pause path. Test that separate path using its actual verified contract, and never treat an uncertain/lost creation response as a definitive rejection.

## B. Isolated ETRA end-to-end requests and assertions

These target only `SANDBOX_ETRA_API_ORIGIN`; provider requests behind them remain subject to the same explicit approval and approved sandbox base.

### APP-01 — Mandatory initial settings and OFF boundaries

```http
PATCH {SANDBOX_ETRA_API_ORIGIN}/api/settings/admin
Authorization: Bearer {ETRA_TEST_ADMIN_TOKEN}
Content-Type: application/json

{
  "payments.checkout.linkDeactivationMode": "off",
  "payments.checkout.sendLinkExpiry": false
}
```

Read `GET /api/settings/admin` with the same administrator and verify both effective values on every instance. Trigger the lifecycle worker through the approved sandbox operator harness (there is no public trigger endpoint). Require zero lifecycle provider calls, zero releases and zero supersession PATCHes. Create a checkout below and prove that its provider request omits `valid_until`. OFF does not disable ordinary checkout/webhooks or undo existing provider expiry/deactivation. Defaults alone do not satisfy the deployment gate.

### APP-02 — Checkout, capture and duplicate delivery

```http
POST {SANDBOX_ETRA_API_ORIGIN}/api/payments/course
Authorization: Bearer {ETRA_TEST_STUDENT_TOKEN}
Content-Type: application/json

{ "courseId": "{ETRA_TEST_COURSE_ID}", "couponCode": "{ETRA_TEST_COUPON_CODE}" }
```

The initial OFF/no-expiry baseline asserts only omitted `valid_until`, no lifecycle PATCH/release and correct capture/settlement. It does not promise link reuse: the current reuse guard requires a known expiry, so later requests with expiry disabled can supersede the previous checkout while its provider link remains payable. Record this residual operating limitation; do not approve broad customer exposure on the basis of OFF alone.

For the **separate identity/reuse/concurrency phase**, explicitly enable `sendLinkExpiry=true` only in this isolated environment **after SP-02 and relevant contract gates pass**, retaining OFF unless testing a separately approved mode. Now submit identical concurrent requests: one open key/link/reservation, or an in-progress conflict; no duplicate payable creation under the verified expiry-enabled reuse conditions. Complete the test payment using the provider-approved instrument. Have StreamPay deliver/re-deliver the **original signed event** to:

```http
POST {SANDBOX_ETRA_API_ORIGIN}/api/payments/webhook
Content-Type: application/json
x-webhook-signature: {ORIGINAL_PROVIDER_SIGNATURE}

{ORIGINAL_PROVIDER_RAW_EVENT_BYTES}
```

The signature header name must match the adapter/controller contract (verify it with the provider before delivery). Do not forge a provider event or substitute reserialized JSON as evidence of provider compatibility. Expected: one confirmed PAID payment at the actual amount/currency, one invoice, one redemption when a coupon applies, earning/referral entries only for a configured eligible mentor/ambassador source, and one active enrollment. Capture local IDs and settlement retry state. Duplicate delivery must not duplicate those effects. Wrong amount/currency must raise review and must not silently grant access.

Each delivery must use the provider's actual signature/timestamp for those exact raw bytes. The adapter has a 300-second signature tolerance: ask the provider how retries are signed, and use a provider-supported fresh signed retry or an authorized replay within the accepted window. Do not rewrite timestamps or assume that an old signature remains valid indefinitely; record stale/invalid-signature rejection separately.

### APP-03 — Manual/online overlap authorization

After a sandbox checkout expires or becomes unresolved, use distinct bank references per attempt:

```http
POST {SANDBOX_ETRA_API_ORIGIN}/api/payments/admin/manual
Authorization: Bearer {ETRA_TEST_FINANCE_OR_ADMIN_TOKEN}
Content-Type: application/json

{
  "studentId": "{ETRA_TEST_STUDENT_ID}",
  "courseId": "{ETRA_TEST_COURSE_ID}",
  "amount": 100.00,
  "reference": "RC1401-{RUN_ID}-TRANSFER-01",
  "transferredAt": "{PAST_OR_CURRENT_UTC_TIMESTAMP}",
  "note": "Approved sandbox overlap review for this test transfer"
}
```

Expected: a still-payable current checkout blocks even the administrator; unresolved overlaps reject finance with 403. An administrator with `access:grant` needs a trimmed reason of at least 10 characters; missing/short reason returns 400. Valid authorized recording preserves actual amount, expected amount, actor/reference/reason and overlapping payment IDs and raises review. Later electronic capture is settled and flagged as a duplicate; no silent double entitlement or automatic refund. Two concurrent transfers and a delayed new checkout must not bypass the shared course lock.

### APP-04 — DRY-RUN/LIVE and independent entitlement checks

Only after the earlier contract checks pass and separate approval is recorded, change the sandbox-only mode with the APP-01 settings endpoint to `dry-run`, then separately `live`. Inspect:

```http
GET {SANDBOX_ETRA_API_ORIGIN}/api/payments/admin/checkout-lifecycle
Authorization: Bearer {ETRA_TEST_FINANCE_READ_TOKEN}
```

Assert no PATCH in DRY-RUN, but expect real local release only after verified closure, complete grace and a fresh closed/zero read. Missing/changed fields, reopened links, positive collection and uncertain creation retain quota. Two worker instances must not run simultaneously. LIVE may PATCH only eligible links and must preserve in-progress/late captures. Run refund-of-one-of-two-payments, grant → late capture → refund, and grant-revocation while independently paid scenarios with the separately approved sandbox refund/grant procedure; preserve the independent entitlement and all audit evidence. Do not invent a provider partial-refund API; dashboard partial-refund semantics remain a separate unverified requirement.

## C. Redacted evidence and release decision

For **every** case, save:

1. Run/case ID, UTC and Riyadh timestamps, RC fingerprint, operator and approval references, sandbox organization/environment confirmation and effective ETRA settings.
2. HTTP method, path, redacted host/environment alias, request body with synthetic IDs consistently aliased, HTTP status and raw response structure. Preserve field names, types, enum spelling, numeric precision/units and missing-vs-null distinctions. Store a hash of original sensitive evidence in restricted storage if required; commit only a redacted derivative.
3. Never retain API keys/secrets/base64 credentials, Authorization values, cookies, access/refresh tokens, card/PAN/CVV, real customer data, signed checkout URLs or complete webhook signatures in the repository. Redact full URL query strings and use stable aliases for cross-reference. Original signed webhook bytes/signatures belong only in approved restricted evidence storage.
4. Correlated ETRA payment/audit/notification/invoice/redemption/enrollment outcomes, provider capture IDs as aliases, retry counts/next times, worker-lock results and duplicate/late-payment review decisions. Evidence must show that no production organization or record was touched.
5. PASS/FAIL/UNVERIFIED/NOT TESTABLE per assertion, actual-vs-required contract differences, provider support answers and named reviewer approval. No real sandbox results are present in this RC.

Do not approve expiry, DRY-RUN or LIVE based on mocks, documentation excerpts, a single happy-path capture or elapsed observation time. Missing evidence leaves the integration **UNVERIFIED**. If provider behaviour differs, preserve this RC unchanged, keep OFF/expiry disabled, report the incompatibility and create a separately reviewed fix candidate.

Official documentation reviewed via Context7 on 2026-10-18: [creation](https://dev-docs.streampay.sa/api/v2-payment-links-create/), [organization GET](https://dev-docs.streampay.sa/api/v2-payment-links-get/), [insights](https://dev-docs.streampay.sa/api/get-payment-link-insights-api-v-2-payment-links-payment-link-id-insights-get/), [status update](https://dev-docs.streampay.sa/api/v2-payment-links-update-status/). These references do not verify live response envelopes, credentials, sandbox boundaries or settlement finality.
