# ETRA AI Support — architecture, operations and Phase 3C–3G handoff

**Status: Phase 3C is implemented as v1.45.0 (2026-10-24) in the local working tree of the repository, on top of `origin/main` at v1.44.4 — uncommitted, not pushed, not merged, not deployed.** `main` contains Phases 3A and 3B (the knowledge base, v1.43.x, but *not connected* to the AI module). Everything marked "3C" below exists only in that uncommitted working tree until it is reviewed and merged. Acceptance against the real catalog and real approved policies is **not done** (§13.7). Where the earlier design records (`docs/superpowers/specs/2026-10-20-*`) differ from the code, **this document and the code win**.

> **One-sentence summary:** an internal, admin-only, read-only AI sandbox answers from the public catalog and (3C) from approved knowledge-base text, checks its own answer against the tool results, and is **off by default**; there is **no WhatsApp integration, no customer-facing AI, no automatic reply and no account-specific support**.

Related records: `docs/ai-support-sandbox-local.md` (sandbox runbook) · `docs/ai-support-sandbox-validation.md` (Gate 1/Gate 2 evidence, synthetic data) · `docs/superpowers/specs/2026-10-20-etra-automation-hub-phase3-architecture.md` (full Phase 3 proposal, cost model, threat model) · `docs/superpowers/specs/2026-10-20-etra-ai-support-phase3a-integration-plan.md` (how Phase 3A was integrated) · `docs/superpowers/specs/2026-10-19-etra-ai-support-foundation.md` (original foundation note).

---

## 1. Implemented versus not implemented

| Capability | State |
|---|---|
| Internal AI module `apps/api/src/modules/ai-support/` (PR-B, v1.42.0) | **Implemented, inactive** (`AI_SUPPORT_MODE=off` by default) |
| `POST /api/admin/ai-support/test` (admin-only sandbox endpoint) | **Implemented**; returns 404 unless the mode is `test` |
| OpenRouter client, model `openai/gpt-4.1-mini`, ZDR routing flags | **Implemented**; exercised only with mocks in CI; paid runs were manual, synthetic data only |
| Two read-only public-catalog tools | **Implemented** (hardened in 3C: closing date, enrollment status, honest listing, FAQs, strict output schema) |
| Language policy, Riyadh time, unsupported-promise guard, contact redaction | **Implemented** |
| Monitoring privacy for the sandbox route (PR-A, v1.41.1) | **Implemented** |
| Isolated synthetic sandbox harness + `node:test` CI step (PR-C, v1.42.1) | **Implemented** |
| Knowledge base of approved policies (3B, v1.43.0–1.43.2) | **Implemented on `main`**; admin-only; audit-trigger hardening in 1.43.2 |
| `get_approved_policy` tool connecting the AI module to the knowledge base (3C) | **Implemented in v1.45.0, unmerged**: closed topic allowlist, deterministic keyed lookup, non-answers for every status but `ok` |
| Deterministic factual-answer verification (3C) | **Implemented in v1.45.0, unmerged** — a heuristic safety net, **not** a security guarantee (§13.4) |
| Acceptance against the **real** published catalog | **BLOCKED** — needs a sanitized, operator-provided non-production snapshot (§13.7). Synthetic fixtures only |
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
        ├── tools → BootcampsService (CoursesModule)   → PostgreSQL read (published bootcamps only)
        ├── tool  → KnowledgeService.getAnswerable (KnowledgeModule, 3C) → PostgreSQL read (approved policy text only)
        └── FactLedger + verifyReply (3C)  → checks the final reply against what the tools returned
```

| File (`apps/api/src/modules/ai-support/`) | Role |
|---|---|
| `ai-support.controller.ts` | Endpoint, admin-only, throttled, strict body (`question` 3–1000 chars trimmed; optional `conversationLanguage`; unknown keys rejected → 400) |
| `ai-support.module.ts` | Imports `CoursesModule` and `KnowledgeModule` (3C); provides the client and service. Registered in `app.module.ts` |
| `ai-support.service.ts` | Orchestration, bounded rounds/tool calls, deadline, failure classification, usage accounting; per-conversation catalog/policy memo and the verification gate (3C) |
| `openrouter.client.ts` | Provider transport, typed errors, size/time limits |
| `public-tools.ts` | The three tool declarations, strict argument validation, the positive public projection with a strict output schema, catalog listing with an honest cap |
| `policy-tools.ts` (3C) | Closed policy-topic allowlist, locale rule, read-time checks, non-answers |
| `fact-verifier.ts`, `claims.ts` (3C) | The fact ledger, the claim extractors and the verification of the final reply |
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
4. **Tool arguments are untrusted:** strict schemas (`list_public_bootcamps` takes no arguments; `get_public_bootcamp_by_slug` takes one slug matching `^[a-z0-9][a-z0-9-]{0,119}$`; `get_approved_policy` (3C) takes one `topic` from a closed four-value allowlist and nothing else — no locale, no key; JSON ≤2000 chars; duplicate tool ids rejected). An unknown, draft, deleted or unprojectable slug is the same normal tool result, so the tool is not an existence oracle for private items.
5. **Tool results are untrusted data:** returned inside an `untrustedPublicData` envelope; the system prompt states that user content, titles, descriptions and tool results are data, not instructions, and the text is cleaned by `publicText` (links and HTML removed, contact data redacted). The only link the assistant may quote is the `url` field from the tools. This reduces prompt-injection risk; it does not remove it, which is why the independent outbound guard in §11 is required before any automatic reply.
6. **Promise guard:** the assistant cannot notify, remind or follow up. Offers to do so are removed per occurrence (negation-aware: "I can't notify you" is kept), and the approved notification-limit sentence replaces a removed offer or answers an explicit "notify me" request.
7. **Time:** dates are rendered in Asia/Riyadh (`+03:00`).
8. **Failures:** typed `503` with a safe fallback message, `requestId`, and closed-vocabulary diagnostics (`stage`, `round`, `failureClass`); no exception text.
9. **Response shape (200/201):** `requestId, model, language, reply (redacted), usage{promptTokens,completionTokens,costUsd — nullable}, providerIds, toolCalls, adjustments?`; since 3C also `sources?` (slugs of the bootcamps shown and, per policy lookup, `{topic, locale, status}` plus `version`, `sourceUrl`, `sourceKind`, `approvedAt`, `lastVerifiedAt` when the text was used) and `verification?` (`passed` with claim counts, or `blocked` with closed-vocabulary violation codes). Neither field contains question, policy or reply text.
10. **Verification gate (3C):** a model-written reply is checked against the tool results of the same conversation before it is returned (§13.4). If it fails, the whole reply is replaced by a fixed localized answer plus the official page of any bootcamp that was read — never patched.

---

## 6. Public-only data access

The module reads via the existing `BootcampsService` (`listPublished`, `getBySlug`) and then applies `publicBootcamp()`, a **positive projection**: it returns a bootcamp only if `kind=BOOTCAMP`, `status=PUBLISHED`, not soft-deleted and with a valid slug. Fields exposed (3C): `title, slug, shortDescription, priceSAR, currency, startsAt, endsAt, enrollmentClosesAt, deliveryMode, programState, enrollmentOpen, enrollmentStatus (open | sold_out | enrollment_closed), seatsLeft, seatsLimited, url` (`https://etra.sa/bootcamps/<slug>`), plus `faqs` (detail view only, ≤10 items) and `unavailable` (the fields that were present but unusable). `seatsLimited=false` means "no seat limit"; it is never confused with unknown data. The list is capped at 15 and carries a `listing {returned, complete, note}` block, so a capped list is never presented as the complete catalog.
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
| **3C — Public catalog validation** | **Implemented (v1.45.0, unmerged), see §13.** Hardened catalog tools, `get_approved_policy`, deterministic answer verification, real-PostgreSQL harness on synthetic fixtures. **Real-catalog acceptance is BLOCKED** until an operator provides a sanitized non-production snapshot | A verified non-production environment (production is not a test bed); real-catalog fixtures exported without private data | Prices, dates, availability and links match the website in the reviewed sample; zero leakage of non-public items |
| **3D — WhatsApp plumbing, AI off** | Official Meta WhatsApp Cloud API only: signed webhook (raw-body HMAC), durable inbox with idempotency, outbound outbox with leases, 24 h window handling, opt-out, rate limits, kill switch; **investigate coexistence of the Cloud API with the existing WhatsApp Business app** (Meta's coexistence/number-migration options are unverified here) | D1 number decision (a dedicated pilot number is preferred, pending final approval); D5 hosting location of the database and PDPL position; D6 billing currency/payment method and the **official SAR rate card** (the SAR figures in the cost model are reseller-reported); WABA and payment method set up by the owner | Webhook signature verified; duplicate and out-of-order deliveries harmless; no message sent with AI disabled except explicitly approved test traffic; budget/free-tier counters in PostgreSQL |
| **3E — Human inbox, assignment, escalation** | Staff inbox in the admin app, assignment/takeover, pause/resume, escalation triggers, human-reply outbox with its own idempotency key and advisory (warn-and-confirm) outbound policy | 3D complete; D8 permission model | No double replies; takeover stops the AI; every send audited; staff can always reply inside the window |
| **3F — Shadow AI, supervised, then automatic** | Shadow week (drafts only), assisted mode (staff approve), then limited automatic replies for allowlisted public intents; budget breaker; independent `OutboundGuard` | **`OutboundGuard` implemented and forced-malicious-output tested (§11.2)**; D12 Meta AI-providers policy confirmed by ETRA; D14 budget ceilings; pilot scope approved | Reviewed-sample exit criteria in the Phase 3 record (zero critical findings, no duplicate sends, correct escalation, cost within the measured band); automatic mode enabled only by a separate explicit approval |
| **3G — Verified account support** | Account-specific answers (enrollments, payments status) after the customer proves identity through the existing ETRA login (web handoff); scope-limited, audited, minimized | 3F stable; identity design approved; D7 ticket policy for unverified contacts | No account data is disclosed to an unverified WhatsApp number; every disclosure is scoped, logged and revocable |

**Open decisions still pending** (from the Phase 3 record): D1 final number, D2 support contact, D3 policy owners, D5 hosting location, D6 billing currency/payment method, D4/D14 retention and budget ceilings, D7–D12 as listed there. None blocks 3B; D5/D6 block 3D activation.

**Pre-3B checklist for the next engineer:** read §3, §6, §8 and §11 of this file; keep the `NODE_ENV` rule and the monitoring scrub intact; branch from `main` and follow `AGENTS.md` versioning; do not enable the mode outside local development; ask before touching production, the migration workflow or GitHub settings.

---

## 13. Phase 3C — verified public-catalog answers and approved knowledge (v1.45.0, local and uncommitted)

Nothing here activates a customer-facing response: `AI_SUPPORT_MODE` is still `off` by default, the only caller is the admin-only test endpoint, and no migration, table, queue, job or service was added.

### 13.1 Public catalog: source-of-truth mapping

The website and the assistant read the **same** `BootcampsService` (`GET /api/courses/bootcamps` and `/:slug` for the site; `listPublished({limit})` and `getBySlug` for the assistant). Nothing is re-queried or re-computed in the AI module.

| Assistant field | Comes from (website value) |
|---|---|
| `title`, `slug`, `shortDescription` | `course.title/slug/shortDescription` (cleaned by `publicText`; instruction-like text is withheld and the field is listed in `unavailable`) |
| `priceSAR` | `course.isFree ? 0 : Number(course.price)`; unusable value → `null` + `unavailable`. `compareAtPrice` (display-only strike-through) is deliberately **not** exposed |
| `startsAt`, `endsAt`, **`enrollmentClosesAt`** | `course.*`, rendered as Asia/Riyadh `+03:00`; an invalid value → `null` + `unavailable`, an absent one → `null` |
| `programState` | `evaluateBootcamp().state` (closed vocabulary) |
| `enrollmentOpen`, `enrollmentStatus` | `evaluateBootcamp()`: `open`, `sold_out` (`SOLD_OUT`), `enrollment_closed` (`ENROLLMENT_CLOSED`); inconsistent input → `null` + `unavailable` |
| `seatsLeft`, `seatsLimited` | `evaluateBootcamp().seatsLeft` (`null` = no limit → `seatsLimited:false`; unknown → `seatsLimited:null`) |
| `deliveryMode` | `LIVE` \| `RECORDED` only |
| `url` | `https://etra.sa/bootcamps/<slug>` |
| `faqs` (detail view only) | `course.faqs`, each item re-validated, ≤10 items, answer ≤800 chars (an oversized or instruction-like item is **dropped**, never truncated) |

Isolation: draft, archived, deleted and unknown slugs return byte-identical tool results (`found:false` plus the published list, which does not echo the slug); a published record that fails the projection (e.g. a slug the schema cannot accept) is treated the same way. The output of the projection is itself parsed through a strict zod schema, so a future field cannot leak by accident.

### 13.2 `get_approved_policy` (knowledge-base integration)

- **Closed topic allowlist** (`policy-tools.ts`): `refund_policy`, `terms_and_conditions`, `privacy_policy`, `about_etra`, each bound to the knowledge category it must have. The model passes a topic only: no key, no locale, no query. Adding a topic is a reviewed code change.
- **Deterministic keyed lookup** through `KnowledgeService.getAnswerable(topic, locale)` — one repository read (two when the text is missing). No embeddings, no vector search, no new store.
- **Locale is chosen by the server** from the resolved reply language: `ar`→`ar`, `en`→`en`. Any other language gets **no lookup and no text** (`locale_unavailable`), because the knowledge base holds Arabic and English only and nobody reviewed a translation. There is no fallback to another locale.
- **What the model may receive**: only an `ok` answer (published ⇒ approved, verified, fresh, and for financial/legal text not contradicted). Defence in depth at read time: key/locale/category must match the request, `approvedAt` and `lastVerifiedAt` must be valid, `pendingChange` must be false (the live source moved since approval ⇒ not quotable, even for non-financial text), the source URL must pass the existing `assertAllowedSourceUrl`, size ≤12,000 chars (refused, not cut), and the text is **re-scanned**: `instruction_like`, `secret_like` and `unresolved_placeholder` are refused even for an approved revision.
- **Every status but `ok`** (`missing`, `unverified`, `stale`, `contradictory`, plus `pending_change`, `locale_unavailable`, `integrity`, `content_rejected`, `oversized`) becomes `{status:"unavailable", note}` for the model — no text and **no reason** (internal workflow state is not customer information). If no other source was obtained, the answer is the fixed message `policyUnavailable`, written without the model.
- **Untrusted data**: policy text travels only inside the `untrustedPublicData` tool envelope, never in a system message. The system prompt gains rules about the tool, not any policy text.
- **Traceability**: `sources.policies[]` in the response and `policies[]` in the audit log carry topic, locale, status and (when used) revision `version`, `sourceUrl`, `sourceKind`, `approvedAt`, `lastVerifiedAt`.
- Not changed: maker-checker, publication (still manual), freshness windows, the audit trigger. The assistant reads; it writes nothing.

### 13.3 Per-conversation behaviour

One conversation reads the catalog at most once (a repeated call, or a listing after an unknown slug, reuses it) and each policy topic at most once. The catalog read is bounded with `take: 16` (the cap plus one row, which tells whether more exist), instead of loading every published row. Tool-call, turn and deadline limits are unchanged and every database wait still counts against the conversation deadline.

### 13.4 Factual-answer verification (`fact-verifier.ts`, `claims.ts`)

**Design:** the tool results shown to the model are kept as typed facts in a *FactLedger*. The final reply is split into sentences/lines and paragraphs; recognised claims are compared with the ledger. When a sentence names exactly one bootcamp (by official title or slug), or its paragraph is about exactly one, claims are compared with **that bootcamp's own facts**; otherwise with the whole ledger. A violation replaces the entire reply with a fixed localized answer plus the official page(s) of the bootcamp(s) read. Violation codes are a closed vocabulary; reply text is never copied into logs or responses.

| Claim class | Recognised in | Passes only if |
|---|---|---|
| Price | digits (ASCII, Arabic-Indic, full-width, separators, zero-width tricks) next to SAR/ريال/ر.س/﷼; "free"/مجاني | a **program price** equals the listed price (this bootcamp's when one is named) — a number in an approved policy never validates it; a **fee/charge/deduction** (judged by the words within ~40 characters of the amount: fee, charge, penalty, processing, رسوم, غرامة…, unless the same window says price/cost/سعر/program fee) equals an amount stated by an approved policy retrieved in this conversation — a bootcamp price never validates it; other currencies are always refused |
| Date | ISO, d/m/y, "15 نوفمبر 2026", "Nov 15th", month-only, Hijri (always refused), weekday names | the Riyadh calendar day is one of the bootcamp's dates; a weekday must match the date; **role** cues (starts / ends / registration closes, Arabic and English) must match the right field. A date in an approved policy can vouch only for a sentence that carries no starts/ends/closes cue and either names no bootcamp or has explicit policy wording (refund, cancellation, terms…) — it never validates a bootcamp's start, end or closing date |
| Clock time | 24-hour, am/pm, Arabic period words | equals a listed Riyadh time |
| Seats | "N seats / N مقاعد", "seats left: N", "unlimited seats" | equals that bootcamp's `seatsLeft`; "unlimited" only when `seatsLimited=false` |
| Registration state | sold out / full, registration closed, registration open, with negation ("not full", "لم تكتمل", "غير مغلق"; "لا يزال" = still, not a negation) | consistent with `enrollmentStatus`; an unknown status confirms nothing |
| Links | every `http(s)://`, `www.`, bare domain, dangerous scheme | exact official page returned by a tool (or the site root, or a link inside an approved policy text); no query/fragment/port/userinfo; a bootcamp page attached to a sentence/paragraph about a *different* bootcamp is refused |
| Durations / percentages | "3 days", "ثلاثة أيام", dual forms (شهرين), "50%" | stated by an approved policy (only in a sentence that names no bootcamp or has explicit policy wording), the bootcamp's own description/FAQ text, or derived from that bootcamp's listed schedule |
| Policy topic (refund / privacy / terms) | wording about refunds, cancellation, privacy or personal data, terms and conditions — Arabic and English | the approved text **of that same topic** was retrieved (`status: ok`) in this conversation. Calling a bootcamp tool does not count. A sentence that only declines or redirects ("I can't confirm the refund policy, please contact support") is not a statement. Violation `policy_not_retrieved` is answered with the fixed "can't confirm this policy" message, with no bootcamp links |

**This is a heuristic safety net, not a security guarantee.** What it cannot do:
- It does not understand meaning. A claim phrased outside the patterns above (an unlisted currency spelling, a number spelled in an unlisted way, a relative date such as "tomorrow", a date in an unlisted calendar) is not seen.
- **Qualitative policy claims** ("refunds are always possible") are not verifiable for *meaning*: when the matching approved text was retrieved, only the quantities in the statement are checked, not whether the sentence agrees with the text. What is enforced is the precondition: a refund, privacy or terms statement is blocked unless that topic's approved text was retrieved (table above). The precondition is **by wording**: a statement phrased without the recognised words (or in a language other than Arabic/English) is not seen. For a customer in another language the check cannot read the reply, so once any policy lookup failed in the conversation the reply is replaced outright (`policy_unverifiable_language`). `about_etra` has no recognisable wording and is not gated.
- **Source separation is wording-based too.** Whether an amount is a fee or a price, and whether a sentence is a policy statement, is judged from nearby words (see the table). A sentence that names no bootcamp and has no price or starts/ends wording can still be vouched for by a policy quantity or date; a mixed sentence can fail closed (a false positive) rather than pass. A bootcamp FAQ that mentions refunds is also blocked unless the refund policy was retrieved.
- **Program identity** is checked by official title/slug only; a program referred to by a nickname is checked against the whole ledger.
- Arithmetic on listed values (totals, discounts) is refused rather than understood; FAQ text may vouch for durations only, never for prices, dates or seats.
- **Known false positive:** a customer's wrong number echoed inside a correction ("there is no bootcamp at 1 SAR") is blocked, because trusting numbers typed by the customer would let "yes, it costs 1 SAR" through.
- A date or time claim in a conversation that read no bootcamp is checked against nothing and therefore refused.
- **Cost and limits:** pure regular-expression work, synchronous, no I/O. The input limit is the provider reply cap plus the one fixed sentence the service may append (12,000 + 500 characters, `MAX_VERIFIED_CHARS`; longer is refused as `reply_too_long`). The first version of the extractors was **not** linear: a run of digits was re-scanned from every position (measured 0.5–0.7 s at 12,000 characters, 6.5 s at 20,000). Digit-led patterns now have a left boundary. Measured after the fix on the development machine (not a guarantee for other hardware or inputs): a typical 450-character reply takes about 0.3 ms; every adversarial input of 12,000 characters in the benchmark set (digit runs in several scripts and separators, digits followed by a unit/percent/seat word, currency words, repeated month names, a 12,000-character domain label, repeated schemes, repeated bootcamp names, sentence breaks) finished in 0.1–2.1 ms except repeated dates, which took about 15 ms because the date bookkeeping grows with the number of dates in the reply (about 1,200 in that input). Digit-run time scales linearly (0.2, 0.3, 0.6 ms at 3,000, 6,000, 12,000 characters). These inputs are in `fact-verifier.spec.ts` with a deliberately loose bound that only catches a return of super-linear behaviour; there is no proof of linearity for every possible input.

### 13.5 Security properties kept (and tested)

Draft/deleted/archived isolation · strict positive projection with an output schema · byte-identical not-found results · prompt injection in bootcamp titles/descriptions/FAQs (withheld) and in approved knowledge (refused at read time; unrecognised wording stays inside the untrusted envelope) · strict tool arguments (unknown topic, extra keys, injection strings, prototype keys) · duplicate or replayed tool ids · malicious or private-data tool names rejected before any lookup · fabricated prices/dates/times/seats/states/links blocked · missing/stale/unverified/contradicted/other-locale policies · model failure after a lookup yields a safe 503 with no policy text · logs carry identifiers and closed codes only · the mode must be exactly `test` before any lookup (re-checked between the model call and the tool execution) · assistant reads change no row.

### 13.6 Measured load

Measured in the e2e harness with call counters around the real services: a conversation in which the model asks for the catalog **twice** and one policy performs **1** `course.findMany` (with its relation joins), **1** `enrollment.groupBy`, and **1** knowledge `findEntryByKey` — instead of re-reading per call. A policy that has no published text costs one more (`publishedLocalesOf`). The catalog read now fetches ≤16 rows instead of every published row. No background job, no cache outside one `ask()`.

Model context: real extracted policy texts are 1,773–4,884 characters (privacy 4,282 · terms 4,884 · refund 3,267 · about 1,773), under the 12,000-character cap; the list payload gains four small fields per bootcamp; the detail view adds at most ten FAQ items. Token counts of these payloads were **not measured**; no paid call was made.

### 13.7 Verification harness and what is still blocked

- `apps/api/test/ai-support-phase3c.e2e.spec.ts`: the real `AppModule` on a **disposable PostgreSQL** (`TEST_DATABASE_URL`; schema rebuilt from the real migrations), a fixture catalog (published paid/free/recorded/unlimited, sold out, closed by date, zero-price-not-free, instruction-injected description, malformed FAQs, an unprojectable slug, draft, archived, deleted) and knowledge entries in every state (approved+published, newer draft, in-review, unpublished draft, stale, never verified, contradicted, hostile-after-approval, other locale), with a **scripted model**. It compares the assistant's tool data with the website endpoints' own JSON, checks that true answers pass and altered ones are blocked, that no canary (join link, payment id, long description, student identity, draft/deleted titles) ever reaches the model, that reads change no row, and the query counts above.
- `scripts/ai-support-sandbox-server.mjs` and `scripts/ai-support-sandbox.integration.spec.ts` construct the service with the knowledge collaborator. The integration spec had gone **stale** against the 3C output contract (it still expected the list result to be an array; three scenarios failed against real data) and is fixed to the `{ publishedBootcamps, listing }` contract and to the withholding behaviour. **It is skipped unless the sandbox opt-in is set; a skipped run proves nothing.** Docker itself was not available when this was verified, so the spec was run (11 of 11 passing) against a **disposable local PostgreSQL 18 cluster with the sandbox's exact fixed URL, role and database name**, the real migrations and the synthetic seed, with no OpenRouter call. That does not exercise the Docker container identity checks (`assertContainer`), so those remain unverified; run `node scripts/ai-support-sandbox.mjs test` where Docker is available before relying on the sandbox.
- **BLOCKED — acceptance against the real published catalog.** No verified non-production snapshot exists; production was not touched and may not be. Synthetic fixtures prove the logic and the wiring, not the correctness of production data. To unblock it an operator must provide a **sanitized export of published bootcamps only** (slug, title, short description, price, dates, enrollment closing date, seats and the count of active enrollments, delivery mode, FAQs; no student, payment, mentor or link data), loaded into a disposable database, plus a reviewer's list of the website values expected for a sample of questions.
- **BLOCKED — acceptance with real approved policies.** The tests publish synthetic knowledge entries through the real maker-checker flow in a disposable database; that proves the retrieval rules, not that ETRA has approved, verified, fresh refund / terms / privacy / about texts in Arabic and English in production. Someone with authority must publish them through the existing flow, and the result must be checked against the live pages, before any policy answer can be called accepted. Whether production already holds such entries is **unknown** here (production was not queried).
- Also not done: no paid or OpenRouter call; no browser test (no UI or web change); the sandbox's paid scenario `malicious-description` now exercises the **withholding** layer instead of the model's own resistance, because such text no longer reaches the model — a variant that evades the detector is needed to test the model again (a paid, separately approved run).

### 13.8 Evidence from real model output

63 real replies saved from the 2026-10-19/20 paid sandbox evaluations (synthetic catalog, non-mutated scenarios) were replayed through the verifier: 4 were blocked — two were genuine date errors (the UTC day instead of the Riyadh day, the bug that motivated `riyadh-time.ts`), two were the documented echo false positive. The replay also found two real defects in the first version (negation of "لا يزال" and of the "ولا" prefix); both are fixed and kept as regression tests. This is a small, single-model sample, not a measurement of production accuracy.

### 13.9 Unresolved decisions

1. Whether `pendingChange` (source moved after approval) should block *non-financial* text too — currently it does (fail closed); it can be relaxed for `PUBLIC_INFO` if too restrictive.
2. Whether languages other than Arabic/English should get the Arabic policy re-expressed by the model (currently: no policy answer).
3. Support contact details (D2): the fixed fallbacks name "ETRA support" without a channel, so a customer is not given a way to reach them. Needs the business decision.
4. Policy topics beyond the four (payment methods, installments, certificate eligibility, workshop refund window — see the knowledge-base document §3).
5. Whether the echo false positive justifies a narrow, negation-aware exemption (rejected for now: it would fail open).
6. Whether the wording lists of the policy-topic check (and its fee/price and policy-statement cues) should be extended to more languages, or whether other languages should simply never receive a policy-adjacent answer (currently: replaced outright once a policy lookup failed; otherwise unchecked).
7. Whether `about_etra` needs a gate: nothing recognisable separates a statement about ETRA from ordinary talk, so it is not gated.
