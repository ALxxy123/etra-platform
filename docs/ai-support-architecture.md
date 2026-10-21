# ETRA AI Support — architecture, operations and Phase 3B–3G handoff

**Status as of v1.42.2 (2026-10-21).** This document describes what is **actually merged** on `main` for the AI Support work, what is **not** built, and the constraints for the next phases. Where the earlier design records (`docs/superpowers/specs/2026-10-20-*`) differ from the merged code, **this document and the code win**.

> **One-sentence summary:** an internal, admin-only, read-only, public-catalog AI sandbox exists and is **off by default**; there is **no WhatsApp integration, no customer-facing AI, no automatic reply, no knowledge base and no account-specific support**.

Related records: `docs/ai-support-sandbox-local.md` (sandbox runbook) · `docs/ai-support-sandbox-validation.md` (Gate 1/Gate 2 evidence, synthetic data) · `docs/superpowers/specs/2026-10-20-etra-automation-hub-phase3-architecture.md` (full Phase 3 proposal, cost model, threat model) · `docs/superpowers/specs/2026-10-20-etra-ai-support-phase3a-integration-plan.md` (how Phase 3A was integrated) · `docs/superpowers/specs/2026-10-19-etra-ai-support-foundation.md` (original foundation note).

---

## 1. Implemented versus not implemented

| Capability | State |
|---|---|
| Internal AI module `apps/api/src/modules/ai-support/` (PR-B, v1.42.0) | **Implemented, inactive** (`AI_SUPPORT_MODE=off` by default) |
| `POST /api/admin/ai-support/test` (admin-only sandbox endpoint) | **Implemented**; returns 404 unless the mode is `test` |
| OpenRouter client, model `openai/gpt-4.1-mini`, ZDR routing flags | **Implemented**; exercised only with mocks in CI; paid runs were manual, synthetic data only |
| Two read-only public-catalog tools | **Implemented** |
| Language policy, Riyadh time, unsupported-promise guard, contact redaction | **Implemented** |
| Monitoring privacy for the sandbox route (PR-A, v1.41.1) | **Implemented** |
| Isolated synthetic sandbox harness + `node:test` CI step (PR-C, v1.42.1) | **Implemented** |
| Knowledge base of approved policies | **Not implemented** (Phase 3B) |
| Public-catalog factual-answer verification against real catalog | **Not implemented** (Phase 3C) |
| WhatsApp Cloud API webhook / outbound | **Not implemented** (Phase 3D). The only WhatsApp code in the repo is the pre-existing outbound-only notification channel, unrelated to AI |
| Human inbox, assignment, escalation | **Not implemented** (Phase 3E) |
| Shadow AI / supervised replies / automatic replies | **Not implemented** (Phase 3F) |
| Independent outbound safety gate (`OutboundGuard`) | **Not implemented — mandatory before any automatic reply** |
| Account-specific support (orders, payments, enrollments, certificates) | **Not implemented** (Phase 3G); the AI cannot read any private data today |
| Persistence of AI questions/answers, usage ledger, budgets | **Not implemented** (the sandbox stores nothing; per-day/month budgets are a Phase 3D/3F requirement) |
| Any customer-facing AI surface | **None exists** |

---

## 2. Components (merged)

```
 admin (JWT, role ADMIN)
        │  POST /api/admin/ai-support/test   {question, conversationLanguage?}
        ▼
 global guards: Throttler(120/min) → [GuidanceKillSwitch] → JwtAuthGuard → RolesGuard
        ▼
 AiSupportController      @Roles(ADMIN), @Throttle 5/min, strict zod body, 404 unless mode=test
        ▼
 AiSupportService.ask     orchestration: language, system prompt, ≤N rounds, tools, guards
        ├── OpenRouterClient (LlmClient)   → https://openrouter.ai/api/v1/chat/completions
        └── tools → BootcampsService (CoursesModule)  → PostgreSQL read (published bootcamps only)
```

| File (`apps/api/src/modules/ai-support/`) | Role |
|---|---|
| `ai-support.controller.ts` | Endpoint, admin-only, throttled, strict body (`question` 3–1000 chars trimmed; optional `conversationLanguage`; unknown keys rejected → 400) |
| `ai-support.module.ts` | Imports `CoursesModule`; provides the client and service. Registered in `app.module.ts` |
| `ai-support.service.ts` | Orchestration, bounded rounds/tool calls, deadline, failure classification, usage accounting |
| `openrouter.client.ts` | Provider transport, typed errors, size/time limits |
| `public-tools.ts` | The two tool declarations, strict argument validation, the positive public projection |
| `language.ts` | Language resolution and reminder text (§5) |
| `promises.ts` | Removes offers the assistant cannot keep; approved notification-limit sentence |
| `privacy.ts` | Contact/secret redaction, public-text cleaning |
| `riyadh-time.ts` | Dates shown as Asia/Riyadh (`+03:00`), never raw UTC |
| `*.spec.ts` (8) | Unit/regression tests, providers mocked |

---

## 3. Feature flag and production safety

### 3.1 Configuration (all optional or defaulted; no deployment variable is required)

| Variable | Default | Limits |
|---|---|---|
| `AI_SUPPORT_MODE` | `off` | `off` \| `test` only |
| `OPENROUTER_API_KEY` | unset | ≥10 chars when set; blank is treated as unset |
| `OPENROUTER_MODEL` | `openai/gpt-4.1-mini` | enum of exactly that slug |
| `AI_SUPPORT_MAX_COMPLETION_TOKENS` | 500 | 128–1000 |
| `AI_SUPPORT_MAX_TOOL_CALLS` | 3 | 1–5 |
| `AI_SUPPORT_MAX_TURNS` | 3 | 2–4 |
| `AI_SUPPORT_REQUEST_TIMEOUT_MS` | 15000 | 1000–30000 |
| `AI_SUPPORT_CONVERSATION_TIMEOUT_MS` | 30000 | 1000–60000 |

Validation: `apps/api/src/config/env.validation.ts` (Zod). Documented placeholders: `apps/api/.env.example` (mode `off`, empty key).

### 3.2 `test` mode is refused outside an explicit development/test `NODE_ENV`
`AI_SUPPORT_MODE=test` is accepted **only** when the raw `NODE_ENV` is exactly `development` or `test`. Production, a missing or blank `NODE_ENV`, or any invalid value **prevents the API from starting**. There is deliberately **no override variable**. This check reads the raw value because the schema defaults a missing `NODE_ENV` to `development`.
Limits of this protection: it does not detect a production host that is itself started with `NODE_ENV=development`; operators must keep `NODE_ENV=production` on CranL.

### 3.3 Defence in depth when the mode is not `test`
1. Controller → `404 Not Found`, before any validation or work.
2. Service → refuses (`503`, Arabic "assistant disabled").
3. Orchestration loop re-checks the mode before every model round.
4. `OpenRouterClient.complete` throws `disabled` before reading the key or touching the network.
Tests assert zero `fetch` calls in the off state (modes `off`, unset, blank, `live`, `TEST`), even with a key configured.

### 3.4 Other fixed boundaries
- No database writes by the module; no tables, no migration, no queue, no scheduler, no outbound messaging.
- Missing key in `test` mode → controlled `503` (`not_configured`); no network request; no key material in the error.
- Request timeout, response size cap (64 KB), token cap, round cap and tool-call cap are enforced in code, not only in prompts.

---

## 4. OpenRouter integration and provider restrictions

- Endpoint: `POST https://openrouter.ai/api/v1/chat/completions`, non-streaming, `temperature 0.2`, `redirect: 'error'`.
- Every request carries `provider: { data_collection: 'deny', zdr: true, require_parameters: true }`. If no zero-data-retention endpoint is available for the model, the provider returns an error that the client maps to `privacy_routing_unavailable`. **Do not relax these filters to "make it work".** (ZDR is a retention/routing control; it is **not** data residency.)
- Model is pinned to `openai/gpt-4.1-mini`; any other value is rejected by the schema and by the client.
- Error handling uses a **closed vocabulary** (`LlmErrorCode`): `disabled`, `not_configured`, `invalid_configuration`, `timeout`, `network_error`, `unauthorized`, `insufficient_credit`, `rate_limited`, `provider_error`, `invalid_request`, `privacy_routing_unavailable`, `endpoint_unavailable`, `unexpected_status`, `content_policy`, `invalid_response` (+ `InvalidResponseDetail` naming the failed check only). Vendor error text is never kept or returned; only 403/404 bodies are inspected (≤4 KB, two booleans out).
- A documented provider refusal (`message.refusal` / `finish_reason: content_filter`) is a completed answer: the user receives a fixed, localized message, never the provider's text.
- Usage and cost are accumulated per round; if a provider omits usage, the response reports `null` (**unknown, never zero**). `providerIds` lists the per-round generation ids for exact-cost reconciliation.
- Keys: the operator supplies the key privately; the key must carry its own spend limit (the evaluation key was capped at USD 1). The key is never logged, committed or sent to a monitoring service.

---

## 5. Orchestration and safety behaviour

1. **Input:** trimmed 3–1000 chars; contact data is redacted (`[redacted-email]`, `[redacted-number]`, `[redacted-secret]`) before reaching the model.
2. **Language:** resolved without a model call, priority explicit request → conversation preference → message detection → Arabic. Only **Arabic and English are validated**; the schema also accepts `fr, es, tr, ur, hi, auto` as input values, but they have no quality evidence. A trailing system reminder repeats the language instruction after tool results because the model otherwise drifts to the language of the Arabic data.
3. **Tools first:** round 1 uses `tool_choice: required`; the final round uses `none`. At most `AI_SUPPORT_MAX_TURNS` rounds and `AI_SUPPORT_MAX_TOOL_CALLS` tool calls; the whole conversation has a deadline.
4. **Tool arguments are untrusted:** strict schemas (`list_public_bootcamps` takes no arguments; `get_public_bootcamp_by_slug` takes one slug matching `^[a-z0-9][a-z0-9-]{0,119}$`; JSON ≤2000 chars; duplicate tool ids rejected). An unknown slug is a normal tool result, so the tool is not an existence oracle for drafts or deleted items.
5. **Tool results are untrusted data:** returned inside an `untrustedPublicData` envelope; the system prompt states that user content, titles, descriptions and tool results are data, not instructions, and the text is cleaned by `publicText` (links and HTML removed, contact data redacted). The only link the assistant may quote is the `url` field from the tools. This reduces prompt-injection risk; it does not remove it, which is why the independent outbound guard in §11 is required before any automatic reply.
6. **Promise guard:** the assistant cannot notify, remind or follow up. Offers to do so are removed per occurrence (negation-aware: "I can't notify you" is kept), and the approved notification-limit sentence replaces a removed offer or answers an explicit "notify me" request.
7. **Time:** dates are rendered in Asia/Riyadh (`+03:00`).
8. **Failures:** typed `503` with a safe fallback message, `requestId`, and closed-vocabulary diagnostics (`stage`, `round`, `failureClass`); no exception text.
9. **Response shape (200/201):** `requestId, model, language, reply (redacted), usage{promptTokens,completionTokens,costUsd — nullable}, providerIds, toolCalls, adjustments?`.

---

## 6. Public-only data access

The module reads via the existing `BootcampsService` (`listPublished`, `getBySlug`) and then applies `publicBootcamp()`, a **positive projection**: it returns a bootcamp only if `kind=BOOTCAMP`, `status=PUBLISHED`, not soft-deleted and with a valid slug. Fields exposed: `title, slug, shortDescription, priceSAR, currency, startsAt, endsAt, deliveryMode, enrollmentOpen, seatsLeft, url` (`https://etra.sa/bootcamps/<slug>`). The list is capped at 15 and is not presented as the complete catalog.
**Never exposed:** students, enrollments, payments, invoices, coupons, mentor data, drafts, deleted items, join links, internal ids, or any viewer identity. Adding a field requires extending the projection deliberately.
Known limit: prices and seats come from the same service the website uses, so the assistant is as accurate as the catalog data; verification against the real catalog is Phase 3C.

---

## 7. Authentication, authorization and the admin sandbox

- The route sits behind the global guards (`ThrottlerGuard`, `GuidanceKillSwitchGuard`, `JwtAuthGuard`, `RolesGuard`). `@Roles(ADMIN)` is enforced from the **stored** role, not a stale token claim; suspended or revoked-session admins get 401.
- Extra route limit: 5 requests/minute. Body is strict (extra properties → 400).
- There is **no public or student-facing AI endpoint**. The conversation language field is a presentation hint only; it never affects authorization or tools.
- Tests cover 401 (absent/invalid token), 403 (STUDENT, MENTOR, FINANCE, AMBASSADOR), stale-claim, suspended and revoked sessions, 400 body cases, 429, and the 404-while-off cases.

---

## 8. Privacy, PII and monitoring (Sentry)

- The module stores **nothing** (no questions, answers or transcripts in PostgreSQL or files). Its logger writes only closed-vocabulary JSON (request id, tool name, outcome, token counts, cost, provider ids, latency).
- PR-A (v1.41.1): `monitoringRequestUrl()` canonicalizes `/admin/ai-support/test` (case, trailing slash, query, fragment) in error logs, the error response `path` and Sentry context; `scrubSentryEvent` removes request data, query string, user, breadcrumbs and contexts from events for that route. Other routes keep their existing scrubbing and are unaffected.
- A permanent regression test (controller spec) injects synthetic sensitive values (question text, a key-shaped string, an email, a phone number) through five failure paths and asserts none appears in the HTTP response, any logger call, what the exception filter hands to Sentry, or the scrubbed event; a control test proves the harness would detect a leak.
- Limits: contact redaction is best-effort and is not a general personal-name classifier; the leakage tests cover the sandbox route only. Any future route that carries customer text needs its own monitoring review.

---

## 9. Testing workflow and CI

**CI today** (`.github/workflows/ci.yml`; push/PR to `main`): `build-and-test` (audit → shared builds → Prisma generate → lint → typecheck → `pnpm test` → **AI Support sandbox `node:test` step** → API and Web builds), `e2e` (real PostgreSQL), `browser` (Playwright). `migrate` runs only on push to `main` after all three and is unrelated to AI Support.

**Local, non-billable:**
```
node node_modules/vitest/vitest.mjs run apps/api/src/modules/ai-support        # unit/regression, mocked providers
node --test scripts/ai-support-sandbox.test.mjs scripts/ai-support-sandbox-eval.test.mjs   # 33 harness tests (also in CI)
node scripts/ai-support-sandbox.mjs check      # verify Docker + isolated config (no DB connection)
node scripts/ai-support-sandbox.mjs setup      # first-time dedicated synthetic PostgreSQL 127.0.0.1:55432
node scripts/ai-support-sandbox.mjs prepare    # resume migration + synthetic seed on the verified container
node scripts/ai-support-sandbox.mjs build      # build the API used by the harness
node scripts/ai-support-sandbox.mjs test       # 11 database-backed integration tests (mocked LLM)
node scripts/ai-support-sandbox.mjs serve      # narrow harness server, AI mode off
node scripts/ai-support-sandbox.mjs request    # signed admin request → expect HTTP 404 while off
node scripts/ai-support-sandbox.mjs stop       # stop the dedicated container (volume kept)
```
Paid, **manual only**, never in CI: `node scripts/ai-support-sandbox-eval.mjs --preflight` (free) and `--run --max-spend-usd=<ceiling>` with the key entered privately and an explicit approval. See `docs/ai-support-sandbox-local.md`. The harness server loads no `AppModule`, scheduler, email, payment, WhatsApp or Discord module, drops ambient credentials and refuses any database other than the exact synthetic one. The full-application boot is covered by the CI `e2e` job.
Known limits: `scripts/` is not covered by lint/tsc; the eval runner writes results to a Windows-style `C:/tmp/ai-support-eval` path; synthetic data cannot prove behaviour on the real catalog (Phase 3C).

---

## 10. Operations: troubleshooting and rollback

| Symptom | Meaning / action |
|---|---|
| `404` from the route (authenticated admin) | Expected: the mode is not `test`. Nothing to fix. (Unauthenticated callers get `401` first, non-admins `403`.) |
| API refuses to start with `AI_SUPPORT_MODE=test requires NODE_ENV…` | Intended guard. Set the mode to `off` (or unset it) |
| `401` / `403` | Missing/invalid token, suspended or revoked session / not an ADMIN |
| `400` | Body invalid (3–1000 chars, unknown keys, bad language code) |
| `429` | 5/min route limit or global limit |
| `503` `ai_support_unavailable` with `cause` | `not_configured` (no key) · `unauthorized` (bad key) · `insufficient_credit` (key limit reached) · `privacy_routing_unavailable` (no ZDR endpoint — **do not relax privacy filters**) · `timeout` · `rate_limited` · `provider_error` · `invalid_response` + detail. Use `requestId` and `providerIds` to reconcile with the provider dashboard |
| Deployed version looks old after a CranL deploy | Known stale-image trap: verify `version`/`builtAt` on `GET /api/health`; CDN purge does not replace the image |

**Rollback (fastest first):** (1) keep/restore `AI_SUPPORT_MODE=off` or unset it and remove `OPENROUTER_API_KEY` — the route then returns 404, no redeploy is needed if it was never set; (2) revoke the provider key; (3) revert the merges in reverse order (PR-C, PR-B, PR-A) through a normal PR — there is **no schema or data to roll back**; (4) manual CranL redeploy of the previous image, then verify `/api/health`. Merging to `main` runs the production migration job (`prisma migrate deploy`); AI Support PRs add no migration, but that job is never assumed harmless and needs its own review.

---

## 11. Constraints for all next phases (non-negotiable)

1. `AI_SUPPORT_MODE` stays `off` in production until a separately approved activation. No live automatic reply exists or may be enabled by configuration alone.
2. **An independent, deterministic, model-free outbound guard (`OutboundGuard`) must exist, be unit-tested against attacker-supplied text, and be proven by a forced-malicious-output test before any automatic customer reply (Phase 3F).** It covers: the capability/promise guard, link allowlist, grounding of every price/date against that turn's tool results, policy-claim traceability, PII scan and WhatsApp formatting. The tests that exist today prove the sandbox route, not this gate.
3. A phone number from WhatsApp is **not an identity**. `users.phone` is unverified and editable; account data requires verification through the existing ETRA login (Phase 3G), never phone matching.
4. Never hold a PostgreSQL row lock across an LLM or other network call (short claim/lease transaction → call without a transaction → short re-check transaction).
5. Human replies and AI replies use **different** outbound policies and **different** idempotency keys (AI: `conversationId:lastInboundSeq:kind`; human: a per-compose key).
6. Knowledge entries are identified by `(key, locale)`; the same key must exist in several locales.
7. Use the existing Postgres-backed outbox/lease pattern (as in `lifecycle` and `announcements`); do not introduce Redis/BullMQ or new services for this feature.
8. No production database access, secrets or real customer data in tests, documents or examples; synthetic data only. Never commit credentials.
9. Changes ship through feature branches and PRs; deployment to CranL stays manual; migrations are reviewed separately from application changes.
10. Operators must never be instructed to bypass a production safeguard (the `NODE_ENV` guard, ZDR filters, spend limits, or the kill switch).

---

## 12. Phase 3B–3G handoff

Each phase is a separate branch/PR set with its own version and release note, approved before implementation. Details, schema sketches, threat model and cost model are in the Phase 3 architecture record; the corrections in its §20 apply.

| Phase | Scope | Entry prerequisites | Exit / acceptance |
|---|---|---|---|
| **3B — Knowledge base** | Versioned, owner-assigned, maker-checker KB for approved policies and support information; deterministic retrieval first; review-due flags; admin editing inside the existing admin app; KB tool for the assistant | D2 support contact details and D3 topic/policy owners confirmed (unresolved today); `(key, locale)` identity; additive migration reviewed separately | Only approved, published, in-date content is retrievable; every policy claim traceable to a revision; Arabic and English both present or the gap stated; no unapproved text reaches the model |
| **3C — Public catalog validation** | Read-only validation of the assistant against a verified non-production copy of the real public catalog; factual-answer verification harness | A verified non-production environment (production is not a test bed); real-catalog fixtures exported without private data | Prices, dates, availability and links match the website in the reviewed sample; zero leakage of non-public items |
| **3D — WhatsApp plumbing, AI off** | Official Meta WhatsApp Cloud API only: signed webhook (raw-body HMAC), durable inbox with idempotency, outbound outbox with leases, 24 h window handling, opt-out, rate limits, kill switch; **investigate coexistence of the Cloud API with the existing WhatsApp Business app** (Meta's coexistence/number-migration options are unverified here) | D1 number decision (a dedicated pilot number is preferred, pending final approval); D5 hosting location of the database and PDPL position; D6 billing currency/payment method and the **official SAR rate card** (the SAR figures in the cost model are reseller-reported); WABA and payment method set up by the owner | Webhook signature verified; duplicate and out-of-order deliveries harmless; no message sent with AI disabled except explicitly approved test traffic; budget/free-tier counters in PostgreSQL |
| **3E — Human inbox, assignment, escalation** | Staff inbox in the admin app, assignment/takeover, pause/resume, escalation triggers, human-reply outbox with its own idempotency key and advisory (warn-and-confirm) outbound policy | 3D complete; D8 permission model | No double replies; takeover stops the AI; every send audited; staff can always reply inside the window |
| **3F — Shadow AI, supervised, then automatic** | Shadow week (drafts only), assisted mode (staff approve), then limited automatic replies for allowlisted public intents; budget breaker; independent `OutboundGuard` | **`OutboundGuard` implemented and forced-malicious-output tested (§11.2)**; D12 Meta AI-providers policy confirmed by ETRA; D14 budget ceilings; pilot scope approved | Reviewed-sample exit criteria in the Phase 3 record (zero critical findings, no duplicate sends, correct escalation, cost within the measured band); automatic mode enabled only by a separate explicit approval |
| **3G — Verified account support** | Account-specific answers (enrollments, payments status) after the customer proves identity through the existing ETRA login (web handoff); scope-limited, audited, minimized | 3F stable; identity design approved; D7 ticket policy for unverified contacts | No account data is disclosed to an unverified WhatsApp number; every disclosure is scoped, logged and revocable |

**Open decisions still pending** (from the Phase 3 record): D1 final number, D2 support contact, D3 policy owners, D5 hosting location, D6 billing currency/payment method, D4/D14 retention and budget ceilings, D7–D12 as listed there. None blocks 3B; D5/D6 block 3D activation.

**Pre-3B checklist for the next engineer:** read §3, §6, §8 and §11 of this file; keep the `NODE_ENV` rule and the monitoring scrub intact; branch from `main` and follow `AGENTS.md` versioning; do not enable the mode outside local development; ask before touching production, the migration workflow or GitHub settings.
