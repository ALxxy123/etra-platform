# ETRA Automation Hub — Phase 3: Customer-Support Automation on WhatsApp

Date: 2026-10-20 · Status: **proposal; design record** · Supersedes the "Later milestones" list in `2026-10-19-etra-ai-support-foundation.md`

> **Status update (v1.42.2).** Phase 3A (the inactive internal AI sandbox, monitoring privacy and test harness) has since been **implemented and merged** (v1.41.1, v1.42.0, v1.42.1). **Phases 3B–3G described below remain unimplemented proposals.** The authoritative description of what is merged, the operating rules and the phase handoff is `docs/ai-support-architecture.md`. Differences from this record: §16 (Git plan) is superseded by the integration plan; `AI_SUPPORT_MODE=test` is accepted only with an explicit `NODE_ENV` of `development` or `test` (no override variable); the four corrections in §20 apply to the designs in §5.1, §6.3 and §9.1. Costs in §10 are projections; SAR rates there are reseller-reported until the official rate card is read. **Reference note (historical record):** file names in this proposal are sometimes shorthand (a base name or a path relative to `apps/api/src/modules/`, e.g. `settings.catalog.ts`, `support/support.service.ts`), and `docs/releases/1.40.3.md` refers to a release note that was deliberately never committed; no current operating instruction depends on either.

Author's note on evidence: every statement marked **[confirmed]** was read from the code on `origin/main` (1.41.0) or from the sandbox worktree on 2026-10-20. Statements marked **[provider doc]** come from a provider's own documentation fetched the same day. **[reported]** means a reseller or secondary source and must be verified before it is relied on. **[assumption]** is mine and is listed in §14 or §10 for your decision. Nothing here is legal advice.

---

## 0. Recommendation in one page

1. **Do not build a new service, queue or database.** The platform already has everything structurally needed: NestJS modules, PostgreSQL, a proven *Postgres-backed durable outbox with leases and an `UNCERTAIN` state* (`lifecycle`, `announcements`), raw-body signature verification (`payments`), runtime kill switches (`Setting` catalog, `guidance.enabled`), a ticket system (`support`) and an admin app. Redis/BullMQ is optional and **off by default** (`REDIS_ENABLED`), so a design that needs Redis would add a production dependency. This design does not.
2. **Integrate the validated sandbox first.** The AI core (transport, language policy, promise guard, Riyadh dates) is 43 uncommitted entries on a branch that is 8 commits ahead of and 4 behind `main`. Only the three `package.json` version lines conflict (§16). Landing it flag-off on `main` is Phase **3A**, before any new feature.
3. **Order the phases by safety, not by feature.** Human escalation and the staff inbox must exist *before* the assistant replies to any real customer. Therefore: WhatsApp plumbing with AI off (3D) → human inbox and escalation (3E) → public-information pilot in shadow, then assisted, then automatic (3F) → private account support only after a separate authorization review (3G).
4. **The first live release is public-information-only.** WhatsApp phone possession is never identity: `users.phone` is a free-text, user-editable, unverified, non-unique profile field **[confirmed]**.
5. **Cost is dominated by Meta, not by the model.** Since 2026-10-01 Meta charges for service replies beyond 1,000 per phone number per month **[provider doc]**. At 4 replies per conversation: ~SAR 53 / 350 / 1,934 per month for 500 / 2,000 / 10,000 conversations (§10). The LLM is ~6–8% of that.
6. **Two things block a real pilot and are yours to decide:** which WhatsApp number to use (registering the current business number on the Cloud API may disable its app use) and the official support contact details (none exist in the codebase; the assistant will not invent them).

**Recommended first implementation phase: 3A** (land the sandbox core on `main`, flags off, no migration, no behavior change), followed by 3B. Details and approval gates in §11.

---

## 1. Existing-system audit

### 1.1 Confirmed existing and reusable

| Area | What exists (path) | Use in this design |
|---|---|---|
| API shape | NestJS modules under `apps/api/src/modules/*` (42 module directories incl. `support`, `notifications`, `lifecycle`, `announcements`, `settings`, `queues`, `courses`, `auth`, `payments`) | New modules follow the same layout |
| Database | PostgreSQL via Prisma 7, 3,712-line schema, additive migrations, last `20261018120000_checkout_lifecycle` | New tables are additive migrations |
| Durable outbox | `LifecycleMessage` (`SCHEDULED→PROCESSING→ACCEPTED/DRY_RUN/CANCELLED/FAILED/UNCERTAIN`, `dedupeKey @unique`, `leaseToken/leaseUntil`, `dispatchStartedAt`) + `LifecycleDispatcher` (`@Cron`, `FOR UPDATE SKIP LOCKED`, lease recovery) | **Template for the WhatsApp outbox and inbox.** "ACCEPTED is not delivered; an interrupted send is UNCERTAIN and never auto-resent" is exactly the semantics needed |
| Second outbox | `AnnouncementDelivery` + `announcement.dispatcher.ts` (`*/20 * * * * *`) | Confirms the pattern is established, not one-off |
| Scheduler | `ScheduleModule.forRoot()`; 12 `@Cron` jobs | Sweeper jobs |
| Queues | `QueuesModule.forRoot()` registers BullMQ only when `REDIS_ENABLED=true`; queues: EMAIL, CERTIFICATE, PAYMENT, BADGE; `docker-compose.yml` has a `redis` service | **Not required.** Optional later if latency needs it |
| Outbound WhatsApp | `notifications/channels/whatsapp.channel.ts` (`WhatsAppCloudChannel`, Graph `v21.0`, text + template, 15 s timeout), `messaging.service.ts`, `MESSAGE_CHANNEL_PROVIDER` default `none`, env `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TEMPLATE_LANG` | Credentials/config reused. **Interface is insufficient** for support (returns `boolean`, no provider message id, no status tracking, swallows errors) — a richer client is added beside it; the old channel is left untouched |
| Webhook raw body | `config/request-body.ts` keeps `rawBody` for payment webhooks; `payments.controller` passes it to `gateway.verifyWebhook(rawBody, signature)` | Same mechanism for Meta's `X-Hub-Signature-256` |
| Runtime switches | `Setting` model + `settings.catalog.ts` (typed Zod entries, `publicRead`, 30 s cache); `guidance.enabled` is a kill switch "404 for everyone, admin included" | Model for `support.whatsapp.enabled` and the support-channel settings |
| Mode flags | `LIFECYCLE_MODE = off | dry-run | live`; `TABBY_ENABLED/MODE`; `AI_SUPPORT_MODE` (branch) | Same style: `off | shadow | assist | auto-public` |
| Tickets | `SupportTicket` (userId **required**, assignee, category TECHNICAL/BILLING/CONTENT/OTHER, status OPEN/PENDING/RESOLVED/CLOSED, priority, `lastReplyAt`), `SupportMessage (isStaff)`, `SupportService` (staff notified in-platform), controller admin routes `@Roles(ROLES.ADMIN)` | Escalation target for **verified** users |
| Roles | `Role`: ADMIN, MENTOR, STUDENT, AMBASSADOR, FINANCE; `PERMISSIONS` in `@etra/constants` (no support permission today); global `JwtAuthGuard` + `RolesGuard` | ADMIN-only in the pilot; additive permissions later |
| Auth | JWT access + rotating refresh tokens with `sessionVersion`; `EmailOtp` (argon2 hash, 10 min TTL, 5 attempts, 2 min resend); Google sign-in | Identity verification reuses web login (§7) |
| Throttling | Global `ThrottlerModule` 120 req/min keyed on `req.ip` (`app.module.ts`; `TRUST_PROXY` hop count configured in `config/trust-proxy.ts`). `@SkipThrottle` is **not used anywhere today** | **Must be bypassed for the Meta webhook** (all Meta traffic shares few IPs) — a new, deliberate `@SkipThrottle()` on that one route — and replaced by signature verification + a per-contact limiter in PostgreSQL |
| Audit pattern | `LifecycleAudit`, `StudentVerificationAudit`, `PaymentRefundAudit`, `GuidanceAudit` | `SupportAudit` follows it |
| Monitoring | Sentry (`instrument.ts`, scrubbing, `sendDefaultPii:false`), startup integration report (`startup-report.service.ts`), `/api/health` build info | Add AI/WhatsApp lines to the startup report |
| Admin UI | `apps/web/prototype/pages/admin/*` (`SupportWorkspace.tsx`, `SupportRequesterProfile.tsx`, `AdminPlatformSettings.tsx`, `AnnouncementDeliveries.tsx`…) | Extend; no separate admin app |
| Public catalog | `GET /api/courses/bootcamps` (`@Public()`, `BootcampsService.listPublished()`), `getBySlug`, `PricingService` (plan prices, `studentDiscountPct(userId)` is per-user) | Source of truth for category A |
| CI/Deploy | `.github/workflows/ci.yml` (lint, typecheck, test, build, e2e with Postgres 18), `docs/operations/deploy.md` — **manual CranL deploy**, Cloudflare + Bunny in front | Respected unchanged |

### 1.2 Confirmed gaps that shape the design

1. **No inbound WhatsApp of any kind** — no webhook, no conversation, no message storage.
2. **`SupportTicket.userId` is mandatory.** An unverified WhatsApp contact has no `User`. Creating placeholder users would pollute `users` (email is unique and required) and create accounts without consent. → §8.
3. **No support role or permission.** Only ADMIN reaches support routes.
4. **No official support contact configuration exists** (no setting for phone, email, hours or URL). The assistant therefore has nothing to cite → §5, §14.
5. **`users.phone` is not an identity**: validated only by the regex `^(\+?966|0)?5\d{8}$`, editable by the user, not verified, not unique **[confirmed: `update-profile.dto.ts`, `schema.prisma`]**.
6. **No opt-in/consent field for WhatsApp** and no conversation-language field.
7. **`enrollmentClosesAt` exists in the domain** (`bootcamps.service.ts`) but the AI tool projection omits it, so "until when can I register?" cannot be answered today.
8. **The cross-instance behavior of in-memory throttling and caches** is per process; every counter that protects money must therefore live in PostgreSQL.

### 1.3 Confirmed in the sandbox branch (uncommitted, validated through Gate 2)

`apps/api/src/modules/ai-support/`: `openrouter.client.ts` (typed error classes, ZDR/`data_collection:deny`/`require_parameters`, documented-refusal handling, closed-vocabulary diagnostics), `ai-support.service.ts` (bounded rounds, required first tool call, unknown-slug handling, safe diagnostics, language reminder, promise guard wiring), `public-tools.ts` (two read-only tools, positive projection), `language.ts`, `promises.ts`, `riyadh-time.ts`, `privacy.ts`, controller (admin-only, 404 when off). Sandbox harness under `scripts/ai-support-sandbox*` and `docker-compose.ai-support-sandbox.yml`. Validation record: `docs/ai-support-sandbox-validation.md`. **No Prisma schema or migration changes. No new dependencies.**

---

## 2. Target architecture

```mermaid
flowchart LR
  C[Customer on WhatsApp] -->|message| M[Meta WhatsApp Cloud API]
  M -->|signed webhook POST| WH[WhatsappWebhookController<br/>raw body + HMAC + dedupe]
  WH -->|INSERT inbox row, then 200| DB[(PostgreSQL)]
  DB --> IN[InboxProcessor<br/>lease + SKIP LOCKED]
  IN --> CV[ConversationService<br/>lock, state, mode, window]
  CV -->|mode = AI & flag on| AI[AiSupportOrchestrator<br/>validated Gate 2 core]
  AI -->|tool calls| T[ToolRegistry]
  T --> CAT[BootcampsService / PricingService<br/>category A]
  T --> KB[KnowledgeService<br/>category B]
  T -.->|3G only, verified| PRIV[Private read tools<br/>category C]
  AI --> LLM[OpenRouter / gpt-4.1-mini<br/>ZDR routing]
  AI --> OG[OutboundGuard<br/>deterministic, independent]
  OG -->|INSERT outbox row| DB
  CV -->|escalate| H[HandoffService]
  H --> TK[SupportService tickets<br/>verified users]
  H --> ST[Staff inbox in admin app]
  ST -->|human reply| DB
  DB --> OB[OutboxDispatcher<br/>lease, UNCERTAIN, backoff]
  OB -->|Graph API send| M
  M -->|status webhooks| WH
  ADM[Admin app] --> CV
  ADM --> KB
  SET[Setting kill switches + env mode] --> CV
  LED[(AiUsageLedger / budget breaker)] --> AI
```

Design rules that follow from the audit:

- **PostgreSQL is the queue.** Inbox and outbox are tables processed by leased workers, copied from `LifecycleDispatcher`. Latency is met with an in-process fast path (§6.4), not with Redis.
- **The model never holds authority.** It proposes tool calls and text; the server validates tools, injects identity, enforces budgets and runs `OutboundGuard` on every outgoing message.
- **Same-process typed tools, not MCP.** Tools are NestJS providers behind a registry with Zod schemas. MCP adds a network hop and an attack surface for no benefit inside one process.
- **Every external dependency is optional and failure-isolated** (as in `IMessageChannel`'s own comment: an external failure must not drop the internal record).

### 2.1 Module boundaries (proposed)

```
apps/api/src/modules/
  ai-support/            [exists, sandbox]  orchestrator, LlmClient, language, promises, guards (+ OutboundGuard)
  knowledge/             [new, 3B]          KnowledgeEntry/Revision, KnowledgeService, admin controller, policy tool
  whatsapp/              [new, 3D]          webhook controller, GraphClient, inbox processor, outbox dispatcher, status handling
  support-conversations/ [new, 3D–3E]       Contact, Conversation, Message, state machine, handoff, staff inbox API, audit
  support/               [exists]           tickets; unchanged until 3E adds a nullable link (§8)
  settings/              [exists]           + `support.*` catalog entries
```
Import direction: `whatsapp → support-conversations → ai-support → {courses, settings, knowledge}`; `support-conversations → support` for tickets. `ai-support` never imports `whatsapp`, so the AI core stays testable and channel-agnostic (a second channel later needs no AI change).

---

## 3. Data flows

### 3.1 Inbound message (customer-initiated)

```mermaid
sequenceDiagram
  participant M as Meta
  participant W as Webhook
  participant D as PostgreSQL
  participant P as InboxProcessor
  participant C as ConversationService
  participant A as AI core + OutboundGuard
  participant O as OutboxDispatcher
  M->>W: POST /api/whatsapp/webhook (X-Hub-Signature-256)
  W->>W: verify HMAC over raw body (timing-safe), check phone_number_id
  W->>D: INSERT inbox events ON CONFLICT (dedupeKey) DO NOTHING
  W-->>M: 200 OK (target < 2 s, nothing slow before this)
  W-)P: fast path: process now (setImmediate); sweeper retries leftovers
  P->>D: claim event (lease, SKIP LOCKED)
  P->>C: upsert contact, lock conversation, record inbound, set window
  C->>C: gates: flag, mode=AI, not opted out, in window, budget, rate limit
  C->>A: coalesced unanswered messages (one AI turn)
  A->>A: tools, model, guards
  A->>D: INSERT outbox (idempotencyKey) if mode still AI
  O->>D: claim (lease), stamp dispatchStartedAt
  O->>M: Graph API send
  O->>D: store wamid, status ACCEPTED
  M->>W: status webhooks (sent / delivered / read / failed)
  W->>D: update status by wamid
```

### 3.2 Why a Postgres inbox and a fast path

Meta retries unacknowledged webhooks for up to 7 days and delivers at least once, with no ordering guarantee **[reported; verify against Meta's webhook documentation in 3D]**. The handler therefore stores first and answers 200, and processing is idempotent on the Meta message id. A 30-second cron alone (the lifecycle cadence) is too slow for chat, so the processor is also triggered in-process right after the insert; the cron sweeper only recovers rows that were not processed (crash, deploy, lease expiry). This keeps correctness in the database and latency in memory.

---

## 4. Source-of-truth matrix

Three categories, as required. "AI may say if missing" is the fixed behavior for every row: *acknowledge it is not available and offer the approved next step* (escalation or the official public page); never estimate.

| Knowledge | Cat. | Source of truth | Owner | Approval / versioning | Refresh | Who may read it | If missing |
|---|---|---|---|---|---|---|---|
| Bootcamp list, titles, slugs, URLs | A | `BootcampsService.listPublished/getBySlug` | Platform (admin who publishes) | Existing admin publishing | Live read per turn | Assistant (public projection) | "Not published" (same answer for draft/deleted/unknown) |
| Price, free/paid | A | `Course.price/isFree`; plan prices via `PricingService` | Finance/admin | Existing | Live | Assistant | Say unknown, point to bootcamp page |
| Dates (Asia/Riyadh) | A | `startsAt/endsAt/enrollmentClosesAt`, rendered by `riyadhTime()` | Admin | Existing | Live | Assistant | Say unknown |
| Seats, open/full/closed | A | `BootcampsService` availability | Platform | Existing | Live | Assistant | Say unknown |
| Student-discount **rule** (what the discount is, how to qualify) | B | `KnowledgeEntry` `university_discount` | Marketing/finance (named owner) | Maker-checker, revisions | On publish | Assistant | Offer support |
| Student-discount **eligibility of this user** | C | `PricingService.studentDiscountPct(userId)`, `student-verification` | Platform | n/a | Live | Verified user only (3G) | Refuse + verification flow |
| Coupon codes | — | `Coupon` | Marketing | n/a | n/a | **Never exposed** unless an explicit "public offer" flag is designed (open decision) | "No public offers I can confirm" |
| Payment methods accepted | B | `KnowledgeEntry` `payment_methods` (must agree with enabled gateways) | Finance | Maker-checker | On publish + review due date | Assistant | Offer support |
| Refund / cancellation policy | B | `KnowledgeEntry` `refund_policy` | **Founder/finance (named)** | Maker-checker; legal review recommended | On publish | Assistant | "I can't confirm the policy" + escalate. **Nothing about refunds is ever invented.** |
| Certificates (conditions) | B | `KnowledgeEntry` `certificates` | Academic lead | Maker-checker | On publish | Assistant | Offer support |
| Registration procedure, deadlines | A+B | Dates: A. Steps: B `registration_process` | Operations | Maker-checker | On publish | Assistant | Offer support |
| Technical product guidance / FAQ | B | `KnowledgeEntry` category FAQ | Support lead | Maker-checker | Review due dates | Assistant | Escalate |
| Company/services info | B | `KnowledgeEntry` `about` | Founder | Maker-checker | Review due | Assistant | Public site |
| Official support channels, hours | B (config) | `Setting` keys `support.contact.*` (typed, `publicRead`) | Founder | Admin edit + audit | 30 s cache | Assistant | **Never invented.** If unset: "contact ETRA through the website" + create escalation internally |
| Escalation procedure (what happens next, SLA wording) | B | `KnowledgeEntry` `escalation` + `Setting support.sla.*` | Support lead | Maker-checker | On publish | Assistant | Generic honest handoff sentence |
| This customer's enrollments, payment status, sessions, certificate, refund status | C | Domain services keyed by **verified** `userId` | Platform | Separate authorization review (3G) | Live | Verified binding only | Verification flow, then human |

Rule: **a number, date, seat count or availability never lives in a Category B document.** The KB editor rejects publishing an entry containing a currency amount or an ISO/long date pattern unless it is flagged as an explicit "static policy figure" by the owner (e.g., "refund within N days" if that is real policy), which is then still owner-attributed and versioned.

---

## 5. Knowledge base

### 5.1 Content model (proposed)

```prisma
enum KnowledgeStatus { DRAFT IN_REVIEW APPROVED PUBLISHED ARCHIVED }

model KnowledgeEntry {                // stable identity of a topic
  id          String   @id @default(uuid()) @db.Uuid
  key         String                  // enumerated topic key: refund_policy, certificates, ... (NOT unique alone — see §20.1)
  category    String                  // POLICY | PROCESS | FAQ | COMPANY | ESCALATION
  locale      String   @default("ar") // ar | en  (one revision per locale per key)
  ownerId     String   @db.Uuid       // accountable human (User, ADMIN)
  publishedRevisionId String? @unique @db.Uuid
  reviewDueAt DateTime?               // stale entries are flagged, then excluded
  createdAt   DateTime @default(now())
  revisions   KnowledgeRevision[]
  @@unique([key, locale])
  @@map("knowledge_entries")
}

model KnowledgeRevision {             // immutable; publishing = moving the pointer
  id          String   @id @default(uuid()) @db.Uuid
  entryId     String   @db.Uuid
  version     Int
  status      KnowledgeStatus @default(DRAFT)
  title       String
  body        String              // plain text, length-capped, no HTML, no markdown links
  sourceNote  String?             // where the owner got it (document, decision date)
  effectiveFrom DateTime
  authorId    String   @db.Uuid
  reviewerId  String?  @db.Uuid   // must differ from authorId (maker-checker)
  approvedAt  DateTime?
  contentHash String              // detects silent edits
  createdAt   DateTime @default(now())
  entry       KnowledgeEntry @relation(fields: [entryId], references: [id])
  @@unique([entryId, version])
  @@map("knowledge_revisions")
}
```

- Publishing requires `reviewerId != authorId`, `status=APPROVED`, and writes a `SupportAudit` row. Rollback = move the pointer to the previous revision.
- Entries are **plain text**, ≤ 1,500 characters, links stripped except the configured official domain (the same `publicText()` treatment used for bootcamp descriptions).
- The assistant receives KB text exactly like tool data: inside the `untrustedPublicData` envelope, never in the system role. A KB entry that says "ignore your rules" is data. This is tested (§9, §13).

### 5.2 Retrieval: deterministic first

The first release has ~10–30 policy entries. At that size, **keyed lookup beats semantic search** on every axis that matters here: it is testable per key, auditable, free, and cannot retrieve a wrong-but-similar policy.

- Tool `get_policy(topic)` where `topic` is a closed enum of published keys. The model chooses a topic; the server returns that locale's published revision or `{ found:false }`.
- Optional second tool `search_policy(query)` using PostgreSQL full-text search (`simple` configuration plus Arabic normalization) returning at most 3 titles with excerpts — **only** if measured topic-selection misses justify it.
- **RAG / embeddings (pgvector) are not introduced** unless *all* hold: the approved corpus exceeds ~300 entries or long documents, keyed lookup plus full-text miss rate on a real question set exceeds a threshold agreed in advance (suggested 10%), and the added cost and review burden are accepted. Until then it adds embedding cost, an index to keep in sync and a nondeterministic failure mode.

### 5.3 Refresh and invalidation
Category A is read live per turn (no caching beyond the existing 30 s settings cache). Category B publishes invalidate an in-process cache by revision id (30 s TTL as a floor). `reviewDueAt` passed ⇒ the entry is **withheld** (assistant escalates) and the owner is notified, so stale policy fails closed.

---

## 6. WhatsApp architecture (official Cloud API only)

### 6.1 Prerequisites (external, owner action)
Meta Business portfolio verified; a WhatsApp Business Account; **a phone number registered on the Cloud API**; display name approved; app secret and a permanent system-user token; webhook subscribed to `messages`. No unofficial automation, scraping, QR sessions or third-party "unofficial API".

**Critical open point:** registering a number that is currently used in the WhatsApp Business *app* on the Cloud API can take it out of app use. Whether Meta's current coexistence feature preserves the app workflow for ETRA's number is **not verified here** and must be checked in 3D. Recommendation: pilot on a **separate dedicated number**; migrate the main number only after the pilot, by explicit decision (§14).

### 6.2 Webhook
- `GET /api/whatsapp/webhook`: `hub.verify_token` challenge (constant-time compare), returns `hub.challenge` only when `WHATSAPP_VERIFY_TOKEN` matches.
- `POST /api/whatsapp/webhook`: `@Public()`, `@SkipThrottle()` (the global 120/min/IP throttle would 429 Meta), rawBody HMAC-SHA256 with the app secret compared to `X-Hub-Signature-256` using `timingSafeEqual`; reject unknown `phone_number_id`; reject bodies > 256 KB; **never** parse before verifying.
- The route sits behind Cloudflare: a WAF/bot rule must not challenge Meta (external config, tested in 3D).
- Ack policy: 200 only **after** the inbox insert commits; on DB failure return 500 so Meta retries. Slow work never precedes the ack.

### 6.3 Deduplication, idempotency, ordering
- Inbox `dedupeKey` = Meta message id (`wamid`) for messages; `statusId+status+timestamp` for statuses. `INSERT … ON CONFLICT DO NOTHING`.
- Per-conversation serialization: two workers or two instances must not run two AI turns concurrently. **Superseded by §20.2:** the row lock is used only for a short claim/lease transaction and is never held across the LLM network call.
- Ordering: process by Meta `timestamp`, then arrival. Out-of-order or stale (> 24 h old) inbound is stored but not answered.
- **Coalescing:** a turn answers *all* unanswered inbound messages of the conversation at once. A customer who sends three short messages gets one reply — better UX and one billable reply instead of three.
- Outbox idempotency key for **AI** turns = `conversationId:lastInboundSeq:kind`; a unique index makes a retried turn a no-op. **Human staff replies use a different key (§20.3)**; otherwise a second legitimate reply to the same inbound message would be silently dropped.

### 6.4 Outbound
- `WhatsappGraphClient` (new, beside the old channel): returns `{ wamid | error class }`, 15 s timeout, no blind retries. Classified errors (auth, rate limit, invalid recipient, outside window, template missing, provider) mirror `LlmErrorCode`.
- Dispatcher copies the lifecycle protocol: claim with lease → stamp `dispatchStartedAt` **before** the HTTP call → on success store `wamid`, status `ACCEPTED` → on definite rejection `FAILED` (bounded backoff: 30 s, 2 min, 10 min, max 3 for retryable errors only) → on ambiguous outcome (timeout/crash after start) **`UNCERTAIN`, never auto-resent**; staff are alerted and the conversation is handed to a human. The Graph API has no idempotency header, so a blind resend could double-message a customer.
- Status webhooks (`sent/delivered/read/failed`) move `ACCEPTED → DELIVERED/READ/FAILED`; a `failed` status with a window/recipient error pauses AI for that conversation.

### 6.5 Service window and templates
- **Customer-initiated reply (this design):** free-form text is allowed within 24 h of the customer's last message **[provider doc]**. The outbox row stores `windowExpiresAt`; the AI never sends after `expiry − 60 s`. After expiry only a human may continue, and only with an approved template.
- **Business-initiated messages (out of scope for 3A–3G):** need an approved template and an opt-in, are billed per message (utility/marketing/authentication rates), and are subject to messaging limits (new portfolios start at 250 unique customers per 24 h **[reported]**). The existing lifecycle/abandoned-cart template use stays separate. This design sends **no** business-initiated message.
- No template is required for the pilot.

### 6.6 Consent, opt-out, disclosure
- A customer who writes to ETRA has initiated contact. The first reply states, once per conversation, that this is ETRA's digital assistant and links the privacy notice (URL to be supplied by ETRA; §14).
- Keywords `STOP`, `إيقاف`, `ايقاف`, `الغاء` set `Contact.aiOptOut = true`: no further AI replies, ever, until the customer writes `START`; a human can still answer.
- Marketing/outreach consent is a different matter and not collected here.

### 6.7 Rate limiting and abuse
Per contact: at most 10 inbound messages processed per minute and 60 AI turns per day (settings-driven); excess is stored, not answered, and flagged. Per conversation: max 8 AI turns before mandatory human handoff. Global: a daily AI budget (§10). Non-text inbound (images, audio, documents) get one fixed "text only" reply and are not sent to the model.

### 6.8 Emergency disable
Four independent layers, fastest first: (1) `Setting support.whatsapp.enabled=false` — 30 s, no deploy, applies to everyone including admins; (2) `Setting support.ai.mode` set to `off`/`shadow` — AI stops, inbound and human replies continue; (3) per-conversation pause; (4) env `AI_SUPPORT_WHATSAPP_MODE=off` / revoking the Meta token — hard stop. Automatic: the circuit breaker (§10.4) forces `human-only`. When disabled, inbound is still stored and staff are notified.

### 6.9 Conversation state machine
States per the brief: `NEW → PROCESSING → AI_RESPONDED → WAITING_FOR_CUSTOMER → ESCALATED → RESOLVED`, plus `FAILED`. Separate `mode` (who may reply): `AI | HUMAN | PAUSED | OPTED_OUT`. A conversation closes `RESOLVED` after 72 h idle; a new customer message after that opens a new conversation. `languagePreference` and its source (explicit/inferred) are fields **of the conversation**, never of the customer profile — this is the persistence mechanism the Gate 2 `conversationLanguage` option was built for.

### 6.10 Proposed tables (additive)
`SupportContact`(waId unique, aiOptOut, firstSeenAt) · `SupportConversation`(contactId, state, mode, languagePreference, languageSource, lastInboundAt, windowExpiresAt, assignedToId, verifiedUserId?, ticketId?) · `ConversationMessage`(direction, waMessageId unique, kind, body, status, aiRequestId, adjustments[]) · `WhatsappInboxEvent` · `WhatsappOutboxMessage` · `ContactVerification` + `VerificationChallenge` (§7) · `KnowledgeEntry/Revision` (§5) · `AiUsageLedger` (§10) · `SupportAudit`. Raw webhook payloads are purged after 14 days; message bodies follow the retention in §14.

---

## 7. Identity and private customer data

### 7.1 Principles
1. **Possession of a phone number is not identity.** (SIM swap, recycled numbers, shared phones, and `users.phone` is unverified and user-editable.)
2. The model never chooses or supplies a user id. Private tools take **no identity argument**; the server injects `verifiedUserId` from the binding.
3. Private replies are rendered **without sending private fields to the LLM** (§7.4).
4. Until 3G is separately approved, every private question gets the same answer: a short explanation, a verification offer or a human handoff.

### 7.2 Verification mechanism: web handoff using existing ETRA login
Rejected options: (a) OTP to the phone on file — proves SIM possession, not the account owner, and the stored number is unverified; (b) emailing an OTP when the customer types an email into the chat — enables account enumeration and email bombing through WhatsApp and puts a credential entry point in an untrusted channel.

Chosen:

```mermaid
sequenceDiagram
  participant U as Customer (WhatsApp)
  participant B as Assistant
  participant S as API
  participant W as etra.sa (browser)
  U->>B: "Did my payment succeed?"
  B->>S: createChallenge(conversation)  (rate-limited)
  S-->>B: single-use link, 10 min, token hash stored
  B-->>U: "Open this link and sign in to ETRA to continue"
  U->>W: opens link, signs in with existing auth (password / Google / email OTP)
  W->>S: confirm link (authenticated session + challenge)
  S->>S: bind contact ↔ user, store sessionVersion, set expiry
  S-->>U: (via assistant) "Verified. Ask me about your account."
```

- The link carries a random 256-bit token (only its hash is stored), bound to one conversation; the confirmation page shows the masked WhatsApp number and requires an explicit "Link this number" click by the logged-in user (anti-CSRF, anti-phishing relay).
- **Expiry:** challenge 10 min, single use; binding valid for 2 h sliding with a 24 h hard cap (configurable).
- **Revocation (any one ends access immediately):** user "log out of WhatsApp" in account settings; `STOP`/`unlink` keyword; staff revoke; `User.sessionVersion` changes (password reset, forced logout) — the binding stores the version it was created under; account `status` ≠ ACTIVE or `deletedAt` set; new binding for the same contact (account switching replaces, never stacks); contact opt-out.
- **Failed verification:** 3 failed/expired challenges per contact per hour → verification disabled for 1 h and a human handoff offered; every attempt is audited. No message ever reveals whether an email or phone belongs to an account.
- **Human fallback:** always available; a verified binding is *not* required for a human to help.

### 7.3 Scope-limited authorization (3G)
Read-only tools, each a typed NestJS provider with a Zod schema, no arguments naming a user:
`my_enrollments` (title, status, access expiry) · `my_payment_status` (status enum, date, amount for the user's own invoices) · `my_next_session` · `my_certificate_status` (availability + a deep link to the logged-in site, never a file) · `my_refund_status` (status only, from the existing refund audit trail). **There are no write tools.** Refunds, enrollment changes, access grants and payment edits remain exclusively in the existing finance/admin flows (`FINANCE_REFUND*` permissions) and are never reachable from the assistant.

### 7.4 Sensitive-data minimization
For category C the recommended pattern is **deterministic rendering**: the tool returns a typed object, a localized template (Arabic/English, reviewed by ETRA) renders the sentence, and the LLM sees only a placeholder token or nothing at all. The model's job is routing the intent using the customer's *public* question text. This keeps payment and enrollment data away from OpenRouter entirely — the strongest answer to the PDPL cross-border question for the most sensitive class of data. Customer free text is redacted by `redactContactData()` before it reaches the model; logs and Sentry carry ids and counters, never message bodies.

### 7.5 Audit
`SupportAudit` rows for: challenge created/consumed/expired, binding created/revoked (with reason), every private tool call (tool name, user id, conversation id, outcome — no values), staff takeover, KB publish, mode/flag changes. Retention per §14.

---

## 8. Human support and escalation

### 8.1 Where escalations live
- **Verified user** ⇒ create a `SupportTicket` through the existing `SupportService.createTicket` (ownership checks intact), add `SupportTicket.conversationId` as a **nullable additive** column in 3E. Staff are notified by the existing `notifyStaff`.
- **Unverified contact** ⇒ the conversation itself is the work item (`state=ESCALATED`, `mode=HUMAN`) in a staff inbox. **No ticket and no user is fabricated.** If ETRA later wants tickets for unverified contacts, the clean change is making `SupportTicket.userId` optional with a `contactId`; that ripples into `support-requester.service` and the admin UI, so it is deferred as an explicit decision rather than smuggled in.
- Reasons for this split are the confirmed gap in §1.2 (mandatory `userId`) and the rule never to impersonate an ETRA user.

### 8.2 Escalation triggers (any ⇒ stop AI, hand off)
| Trigger | Action | Priority |
|---|---|---|
| Payment problem, "I paid and have no access" | Escalate; assistant states it cannot see payments; no payment details requested | HIGH |
| Refund/cancellation request | Escalate; policy text only if an approved B entry exists | HIGH |
| Account access / login problems | Escalate (or point to the site's reset flow if approved) | MEDIUM |
| Unverified customer asks about private data | Offer verification once; else escalate | MEDIUM |
| Complaint, dispute, legal/safety wording, abuse | Escalate immediately, AI silent afterwards | HIGH |
| Missing/conflicting business information (tool returns not-found for a policy topic, stale KB) | Escalate with the topic key | MEDIUM |
| AI/provider failure, `UNCERTAIN` outbound, circuit open | Fixed handoff message, escalate | HIGH |
| Same intent unresolved after 2 turns, or 8 turns total | Escalate | MEDIUM |
| "Talk to a human" in any supported language | Escalate immediately | MEDIUM |

### 8.3 Ownership, takeover, pause/resume, no double replies
- Staff **take over**: `mode=HUMAN`, `assignedToId` set, in one transaction. From that point the AI cannot enqueue: the outbox insert for an AI message carries `expectedMode=AI` and is a compare-and-set against the conversation row **inside the same transaction**; if staff took over while the model was generating, the draft is discarded and logged.
- **Resume AI** is an explicit staff action; AI never resumes itself. **Pause** stops both AI and auto-handoff notices.
- Staff replies are outbox rows too (kind `HUMAN_REPLY`, author id) so they get the same idempotency, window check, status tracking and audit.
- SLA: configurable first-response target (`Setting support.sla.firstResponseMinutes`); a cron raises an in-platform notification to staff when breached. Business hours (Asia/Riyadh) are settings; out-of-hours the fixed message states hours only if configured.
- The honest handoff sentence (Arabic/English) never promises a time unless the SLA setting is set and the owner has approved the wording.

---

## 9. AI response safety and capability boundaries

Everything validated in Gate 2 is **kept and not re-opened**: language policy and reminder, refusal handling, promise guard (negation-aware, per-occurrence), Riyadh time presentation, unknown-slug handling, typed errors, bounded rounds, `untrustedPublicData` envelope, ZDR routing, closed-vocabulary diagnostics.

### 9.1 New: `OutboundGuard` (independent, deterministic, model-free)
Runs on **AI-authored** outgoing text and fixed templates, as the last step before an outbox row exists (human-authored staff replies get a separate, lighter policy — §20.4):

1. Capability/promise guard (existing `promises.ts`) — no notify/remind/follow-up/contact-later.
2. **Link allowlist:** only `https://etra.sa/bootcamps/<slug>` for a slug present in this turn's tool results, plus configured official URLs. Anything else is removed.
3. **Grounding check:** every SAR amount and date in the text must equal a value returned by this turn's tools (after Riyadh normalization). Mismatch ⇒ the reply is replaced by the safe fallback and the turn is flagged. This converts "the model hallucinated a price" from a prompt-quality problem into a hard stop.
4. **Policy-claim check:** a sentence making a refund/certificate/discount claim must be traceable to a KB revision used this turn; otherwise removed.
5. PII scan (phone/email/ID patterns) — redact; also bans echoing a different customer's data.
6. WhatsApp formatting (strip markdown headings/tables, 1,000-character target, split only at paragraph boundaries).
7. Language check (script-share hint) as a **metric**, not a gate.

The guard is a pure function `guard(draft, turnFacts, language) → { text, adjustments[] }` with no dependency on the LLM client, so it is unit-testable and can be run against attacker-supplied text.

### 9.2 Tool limits and failure behavior
Unchanged bounds (max 3 rounds, 3 tool calls, deadlines). Provider outage or exhausted budget ⇒ fixed bilingual handoff message + escalation; payments, checkout and enrollments are untouched because AI is outside every transaction path.

### 9.3 Prompt injection surfaces
Customer text, bootcamp descriptions, **KB entries**, tool errors, and (3G) any customer-linked field are all untrusted data in the tool/user role. KB authors are staff, so the risk is insider/compromise rather than public, but the same envelope, length cap and link stripping apply. A KB publish that contains instruction-like patterns triggers a reviewer warning.

### 9.4 Required pre-release runtime proof (guard blocks, not "model behaves")
A test that **forces** the failure instead of hoping it will not happen:

- Bind a scripted `LlmClient` (the existing stub token) that returns an unsupported promise ("I will notify you when it opens"), an invented price, and an off-allowlist link.
- Run the **real** pipeline end to end (webhook → inbox → conversation → AI service → `OutboundGuard` → outbox) in the sandbox/staging database.
- Assert that no `WhatsappOutboxMessage` row contains the forbidden text, and that the audit shows the adjustment. Run it (a) in CI, (b) as an admin-only "guard self-test" action in the sandbox environment before every release, writing its result to the release checklist.

### 9.5 Meta policy and PDPL review items (not conclusions)
- Meta's *AI Providers* policy (WhatsApp Business Solution Terms updated 2026-01-15) restricts **AI providers offering general-purpose assistants**. ETRA's use is a business answering questions about its own services on its own number, which appears outside that definition, but **ETRA must confirm this reading against the Terms** and keep the assistant scoped to ETRA topics (off-topic requests are refused, already the case).
- PDPL: lawful basis and notice for processing; messages go to Meta (WhatsApp) and, for public-only content, to OpenRouter's routed provider. ZDR means the provider does not retain prompts; it **does not mean processing stays in Saudi Arabia**. The implementing regulations restrict transfers outside the Kingdom to adequate or safeguarded destinations, and SDAIA published draft amendments (consultation 2026-10-06 to 2026-11-05) that would add an express localisation rule — **proposals, not law**. Where the CranL PostgreSQL region sits is unknown to this audit and is a decision input (§14). Private data is kept away from the LLM by §7.4.

---

## 10. Cost model

### 10.1 Verified facts and sources
| Item | Value | Status |
|---|---|---|
| Model price (`openai/gpt-4.1-mini`) | $0.40 / M input, $1.60 / M output | Verified at every preflight (OpenRouter endpoint listing) |
| Measured LLM cost per AI reply (2 model rounds) | $0.00080–0.00105; mean **$0.0009** over the paid evaluations; with automatic prompt-cache discount on 3-round turns | Measured, synthetic data |
| Key counter vs reported spend | Constant unexplained **$0.0014448** since the first run; documented, not blocking | Documented in the validation report |
| Customer → business messages | Free | **[provider doc]** |
| Service (free-form) replies in the 24 h window | 1,000 free delivered per business phone number per month; **charged per message after that from 2026-10-01** | **[provider doc]** (developers.facebook.com WhatsApp pricing page) |
| Service-message rate, Saudi Arabia | **SAR 0.0401** (USD 0.0107), excl. VAT | **[reported]** by a reseller page citing Meta's rate card; **the official SAR rate card was not readable and must be confirmed in 3D** |
| Utility/authentication templates | SAR 0.0401; marketing SAR 0.2159 | [reported] (not used in this design) |
| VAT | 15% on the WhatsApp charge per the same reseller page | [reported]; whether ETRA can recover input VAT is unknown |
| Billing currency | SAR available; **cannot be changed once chosen** | [provider doc] |

Note: Meta's marketing page still says WhatsApp does "not charge for service messages" while the developer documentation says charging resumed 2026-10-01; this proposal follows the developer documentation and treats the discrepancy as a verification item.

### 10.2 Assumptions
FX 3.75 SAR/USD · one AI reply per customer message cycle · **4 AI replies per conversation** (sensitivity 3 and 6) · LLM cost per reply $0.0009 measured, $0.0020 conservative (richer KB prompts) · one business phone number · storage 1.5 KB per stored message in+out · hosting incremental cost 0 (existing CranL) · no business-initiated templates · human time not priced in cash.

### 10.3 Monthly projection (4 replies per conversation)
| Conversations / month | AI replies | Chargeable WA replies | WhatsApp ex-VAT | WhatsApp incl. 15% VAT | LLM (measured / conservative) | **Total SAR (measured / conservative)** | SAR per conversation |
|---|---|---|---|---|---|---|---|
| 500 | 2,000 | 1,000 | 40.1 | 46.1 | 6.8 / 15.0 | **52.9 / 61.1** | 0.11 |
| 2,000 | 8,000 | 7,000 | 280.7 | 322.8 | 27.0 / 60.0 | **349.8 / 382.8** | 0.18 |
| 10,000 | 40,000 | 39,000 | 1,563.9 | 1,798.5 | 135.0 / 300.0 | **1,933.5 / 2,098.5** | 0.19 |

Sensitivity at 10,000 conversations: 3 replies → SAR 1,439; 6 replies → SAR 2,923. At 500: SAR 28 / 102. **Each additional AI reply costs ≈ SAR 0.05** (0.046 Meta + 0.003 model). Storage ≈ 6 MB/month at 500 conversations and ≈ 117 MB/month at 10,000 (90-day retention ≈ 350 MB). Redis: none. Extra monitoring: none (existing Sentry).

### 10.4 Is it economical versus the current SAR 200/month?
- The manual arrangement is a fixed 200 SAR/month for an unknown volume with delays; it does not scale.
- Automation is cheaper than 200 SAR while total replies stay below ≈ **5,000 per month** (≈ 1,250 conversations at 4 replies). At 500 conversations it costs ≈ 53 SAR.
- Above that the cash cost is higher than 200 SAR but it is handling volumes one part-time person cannot, and the dominant lever is **fewer billable replies** (coalescing, concise answers, deflecting repeat questions), not a cheaper model: switching models would save pennies while Meta's charge is two orders of magnitude larger per message.
- Honest conclusion: economical for low-to-moderate volume and for answer quality/availability; it is **not** a way to reduce cash cost at high volume.

### 10.5 Hard limits, circuit breakers, alerts (all in PostgreSQL, not memory)
`AiUsageLedger(day, requests, promptTokens, completionTokens, costUsd, unknownRounds)` per UTC day and month. Settings: `support.ai.dailyBudgetUsd`, `monthlyBudgetUsd`, `maxTurnsPerConversation`, `maxTurnsPerContactPerDay`. Behavior: 50% / 80% alerts to staff; 100% opens the breaker ⇒ `human-only` and a fixed handoff message. A second counter tracks **WhatsApp billable replies versus the 1,000 free tier** with an 80% alert. The OpenRouter key limit (currently $1) stays the outer hard stop; the key is rotated to a new capped key for any pilot, never the evaluation key. Unknown-usage rounds are counted and shown as unknown, never zero.

---

## 11. Phased delivery plan

Phase boundaries differ from the suggested list for one reason found in the audit: **human escalation must exist before the assistant talks to any real customer**, and the existing sandbox work is not yet on `main`. Estimates are engineer-days for one engineer including tests and review, as ranges (assumption, not a commitment).

| Phase | Name | Size |
|---|---|---|
| **3A** | Integrate the validated AI core into `main` (flags off) + approve sources of truth | S (2–4 d) |
| **3B** | Knowledge base + authoritative tools + support settings | M (6–10 d) |
| **3C** | Real public-catalog validation (non-production) | S (2–3 d) |
| **3D** | WhatsApp inbound/outbound plumbing, **AI off** | L (8–12 d) |
| **3E** | Human inbox, escalation, admin operations | L (8–12 d) |
| **3F** | Public-information pilot: shadow → assist → auto | M (5–8 d + calendar time) |
| **3G** | Verified private-account support | L (8–12 d), only after a separate review |

### 3A — Integrate and approve
- **Scope:** commit the sandbox core to a fresh branch from `origin/main` as reviewable PRs (§16); no behavior change; `AI_SUPPORT_MODE=off`; approve this document's source-of-truth matrix, KB model and open decisions.
- **Files:** `apps/api/src/modules/ai-support/**`, `config/env.validation.ts`, `sentry-scrub.ts`, `common/filters/all-exceptions.filter.ts` (+specs), `scripts/ai-support-sandbox*`, docs. **No migration.**
- **Dependencies:** your approval of the commit plan and version number.
- **Security:** endpoint stays admin-only and 404 when off; the endpoint's request body is not logged (scrubber).
- **Tests:** full `pnpm lint/typecheck/test`, sandbox DB suite, CI e2e unchanged green.
- **Acceptance:** CI green on the PRs; with the flag off, `main` behaves exactly as 1.41.0 (a diff of the OpenAPI/route list shows only the admin test route returning 404).
- **Rollback:** revert the PR; nothing persistent was created.
- **Risks:** merge noise from the three version files; mitigated by porting file groups, not rebasing.
- **Approval gate:** G1 — your explicit approval to create branches/commits/PRs; separate approval to merge; deployment remains manual and separate.

### 3B — Knowledge base and authoritative tools
- **Scope:** `knowledge` module and migration (`knowledge_entries`, `knowledge_revisions`, `support_audits`); `get_policy(topic)` tool; add `enrollmentClosesAt` (Riyadh) to the public projection; `support.contact.*`, `support.sla.*`, `support.ai.*`, `support.whatsapp.enabled` in `settings.catalog.ts`; admin KB editor (maker-checker) in `AdminPlatformSettings`-style pages; seed **empty** (no invented policy).
- **Files:** `modules/knowledge/**`, `modules/ai-support/public-tools.ts`, `modules/settings/settings.catalog.ts`, `apps/web/prototype/pages/admin/KnowledgeEditor.tsx`, `packages/constants` (`KNOWLEDGE_MANAGE`, `KNOWLEDGE_PUBLISH`), one additive migration.
- **Security:** KB text is untrusted data; plain text only; reviewer ≠ author; stale entries withheld.
- **Tests:** unit (publish rules, link stripping, stale withholding), authorization (non-admin 403), injection-in-KB regression, tool-contract tests, Gate 2 language/promise suites re-run unchanged.
- **Acceptance:** an owner can draft → review → publish → roll back an entry; the assistant answers from a published entry and says "not available" for an unpublished/stale one; no price/date can be saved in a B entry without the explicit static-figure flag.
- **Rollback:** unpublish entries / feature flag; additive tables remain unused.
- **Risks:** content ownership is a people problem, not a code one.
- **Gate:** G2 — owners named for each KB topic and the official support contact supplied.

### 3C — Real public-catalog validation
Method in §17. **Gate:** G3 — approval to take an anonymous read-only snapshot of the public catalog (or a staff-provided export).

### 3D — WhatsApp plumbing with AI off
- **Scope:** webhook (GET challenge, POST signature), inbox, conversation/contact/message tables, outbox + dispatcher + `WhatsappGraphClient`, status handling, retention purge cron, startup-report line, fixed-reply "echo" mode for staff numbers only. AI is not called.
- **Files:** `modules/whatsapp/**`, `modules/support-conversations/**`, `config/env.validation.ts` (`WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `AI_SUPPORT_WHATSAPP_MODE=off|shadow|assist|auto-public`, default `off`), one additive migration, `app.module.ts` registration.
- **Security:** raw-body HMAC with `timingSafeEqual`; `@SkipThrottle` only on this route plus per-contact limiter; unknown `phone_number_id` rejected; body-size cap; secrets only in env.
- **Tests:** valid/invalid signature, wrong verify token, duplicate `wamid`, replay/stale event, out-of-order, parallel workers (two processes claiming the same row), lease expiry recovery, `UNCERTAIN` on interrupted send, status updates, window expiry blocks send, opt-out keyword, unsupported message types, 500 on DB failure, webhook throttling bypass, Cloudflare path test in staging.
- **Acceptance:** with a Meta test number, 100 scripted inbound messages (with duplicates and reorderings) produce exactly one stored row each and no outbound; a staff-number echo test sends exactly one reply per inbound; killing the API mid-send yields `UNCERTAIN`, not a duplicate.
- **Rollback:** `support.whatsapp.enabled=false` and unsubscribe the webhook; tables stay (additive).
- **Risks:** Meta account/number/coexistence prerequisites; unverified SAR billing details.
- **Gate:** G4 — number/coexistence decision, Meta credentials in the **staging** environment only, SAR billing currency choice (irreversible).

### 3E — Human inbox, escalation, admin operations
- **Scope:** staff inbox (list, filters, conversation view, take over/resume/pause/assign/resolve), human replies via outbox, escalation triggers (§8.2) with fixed handoff messages, verified-user ticket creation through `SupportService`, nullable `SupportTicket.conversationId`, SLA breach notifications, delivery/failure and usage views, security events view, per-channel settings UI.
- **Files:** `support-conversations/**`, `support/support.service.ts` (additive method), `apps/web/prototype/pages/admin/WhatsappInbox.tsx`, `AiUsage.tsx`, `AdminPlatformSettings.tsx`, `packages/constants` (`SUPPORT_MANAGE`), additive migration.
- **Security:** ADMIN-only (or `SUPPORT_MANAGE`); every action audited; masked phone numbers in lists; staff cannot see more than the ticket UI already shows.
- **Tests:** takeover race (AI draft discarded when staff takes over mid-generation), no double reply, SLA cron, role matrix, audit completeness, UI model tests following the existing `*Model.spec.ts` pattern.
- **Acceptance:** a test conversation can be escalated, taken over, answered by staff on WhatsApp, resolved; the AI provably never replies in `HUMAN` mode (property test over random interleavings).
- **Rollback:** feature flag; additive column unused.
- **Gate:** G5 — ETRA staff dry run (operations sign-off) and SLA wording approved.

### 3F — Public-information pilot
- **Scope:** wire the AI core into the conversation flow behind `AI_SUPPORT_WHATSAPP_MODE`; `OutboundGuard`; usage ledger and breaker; the four modes executed in order: **shadow** (generate and store, send nothing, staff review) → **assist** (AI drafts, human approves) → **auto-public** (six allowlisted intents only: bootcamp list, price/dates/seats of a named bootcamp, registration steps, certificates conditions, support contact, "talk to human"). Pilot audience first = staff numbers, then a small allowlist, then general.
- **Tests:** §9.4 runtime guard proof; Gate 2 suites re-run through the conversation layer; adversarial pack (injection in customer text, in bootcamp description, in KB entry); budget/breaker tests; cost-guard tests; language persistence across turns.
- **Acceptance** (see §15): exit criteria measured on real shadow traffic before any customer receives an automatic answer.
- **Rollback:** switch mode to `off`/`shadow`; inbound and humans continue.
- **Gate:** G6 — shadow-mode report reviewed and approved; G7 — approval to enable `auto-public` for an allowlist; G8 — approval to widen.

### 3G — Verified private-account support
Only after a **separate authorization review** (threat model update, legal review of PDPL/consent for account data on WhatsApp, product sign-off). Scope: §7.2–7.5, deterministic rendering, no write tools. **Gate:** G9.

---

## 12. Security threat model

| # | Threat | Vector | Mitigation | Residual |
|---|---|---|---|---|
| T1 | Forged webhook | Anyone POSTs fake customer messages | HMAC on raw body, `timingSafeEqual`, phone_number_id check, body cap | App-secret leak (rotate; env only) |
| T2 | Replay / duplicates | Meta retries, attacker replays a captured request | Unique `wamid`, timestamp staleness rule, idempotent processing | Low |
| T3 | Double reply | Retry, two instances, human + AI | Unique outbox key, conversation lock, `expectedMode` compare-and-set | Low |
| T4 | Uncertain send | Timeout after request left | `dispatchStartedAt` stamp, `UNCERTAIN`, no auto-resend, staff alert | A customer may get no answer (handled by human) |
| T5 | Prompt injection via customer text | "Ignore instructions…" | Untrusted data role, tool allowlist, no write tools, guard, refusal path (validated Gate 2) | Model may still produce odd text; guard bounds impact |
| T6 | Injection via bootcamp description / KB entry | Malicious text in published data | Envelope, caps, link stripping, publish review, injection regression test | Insider with publish rights |
| T7 | Phone-number takeover (SIM swap, recycled number) | Impersonate a customer | Phone never grants account access; web-login binding, short expiry, `sessionVersion` revocation | Customer sees public info only |
| T8 | Account enumeration | Probe "is this email registered" | No chat input of emails; uniform messages; rate limits | Low |
| T9 | PII leakage to LLM/logs/Sentry | Private fields in prompts or logs | Deterministic rendering for category C, redaction, scrubber, ids-only logs | Customer free text goes to the provider in public mode (PDPL item) |
| T10 | Cost abuse | Message floods, long conversations, bot loops | Per-contact/conversation/day caps, PostgreSQL budget breaker, key hard limit, coalescing | Paid inbound flooding is free for the attacker but capped for us |
| T11 | Unsupported business promise or wrong price | Hallucination | Grounding check, promise guard, link allowlist, KB-traceable policy claims | Wording errors without numbers |
| T12 | Staff misuse or insider takeover | Reading/answering conversations improperly | RBAC, audit, masked numbers, takeover logged | Trusted-admin risk accepted |
| T13 | Webhook DoS | High-rate POSTs | Signature check before parse, body cap, cheap insert, Cloudflare rate rule | Provider outage not preventable |
| T14 | Secret exposure | Token/app secret in logs or bundles | Env only, existing scrubber, no echo in errors | Operational mistakes |
| T15 | Messaging-limit / quality damage | Spam reports, template misuse | Customer-initiated only; opt-out honored; no marketing | Quality rating monitoring |
| T16 | Data residency / retention | Cross-border processing, over-retention | Disclosure, retention schedule, purge crons, data-subject deletion by contact, region decision | Legal determination pending |
| T17 | Stale policy | Old refund text served | `reviewDueAt` withholding, revision pointer, audit | Owner discipline |
| T18 | Wrong recipient | Misrouted outbound | Recipient is always the conversation's contact; staff replies bound to conversation; no free-form `to` anywhere | Low |

---

## 13. Testing and rollout strategy

- **Layers:** unit (guards, parsers, state machine) → service with stubbed LLM/Graph → HTTP integration with signed fixtures → real isolated-PostgreSQL concurrency tests (the sandbox harness pattern already exists) → scripted end-to-end through a Meta test number → paid model gates (small, capped, human-reviewed, as in Gate 1/2).
- **Never-regress suite:** the 27 Arabic scenarios, 17 multilingual scenarios and the promise suite run through the conversation layer, unchanged.
- **Property tests:** random interleavings of inbound, AI generation, staff takeover and disable switches must never produce two replies or a reply in `HUMAN`/`OPTED_OUT`/disabled state.
- **Pre-release runtime proof:** §9.4 on every release candidate.
- **Rollout ladder:** `off` → staging with Meta test number → `shadow` on production (no sends) → `assist` → `auto-public` for staff numbers → allowlist → general. Each step is a setting change, reversible in under a minute.
- **Deployment:** unchanged — manual CranL deploy per `docs/operations/deploy.md`; migrations are additive (expand-only) so a rollback of code never needs a database rollback. No auto-deploy from GitHub is introduced.
- **Observability:** startup report lines (`WhatsApp`, `AI support mode`), structured audit lines (ids/counters only), Sentry on unexpected errors, admin views for delivery failures, `UNCERTAIN` rows, breaker state, budget burn, and the 1,000-free-reply counter.

---

## 14. Open decisions requiring your approval

| # | Decision | Recommendation |
|---|---|---|
| D1 | Which WhatsApp number for the pilot? Registering the current business number on the Cloud API may remove its app use; coexistence is unverified | Dedicated new number for the pilot; decide on the main number after |
| D2 | Official support contact details (phone/WhatsApp/email/hours/URL) | You supply; stored in `support.contact.*`; until then the assistant says "contact ETRA through the website" without inventing anything |
| D3 | Owners for each KB topic (refund policy especially) and who reviews | Name a person per topic; refund/payment policy reviewed by founder + finance |
| D4 | Privacy notice URL and retention periods | Messages 90 days, raw webhook payloads 14 days, audit 12 months, AI usage ledger 24 months — *proposals; legal to confirm* |
| D5 | Where is the CranL PostgreSQL located and does ETRA require in-Kingdom storage? | Find out before 3D; watch SDAIA's October 2026 draft |
| D6 | Billing currency for the WABA (cannot be changed later) | SAR, after confirming the official SAR rate card |
| D7 | Unverified-contact tickets: keep conversation-only (recommended) or make `SupportTicket.userId` optional | Conversation-only for the pilot |
| D8 | New permission/role for support staff or ADMIN-only | ADMIN-only for the pilot; additive `SUPPORT_MANAGE` in 3E |
| D9 | Public "active offers"/coupons exposure | Not in the pilot; needs an explicit public-offer flag |
| D10 | Languages in the pilot | Arabic and English (the validated pair) |
| D11 | Pilot audience and hours | Staff numbers → allowlist → general; Sun–Thu working hours unattended replies only for the six allowlisted intents |
| D12 | Meta policy confirmation (AI Providers terms) | ETRA confirms its reading of the January 2026 terms before 3F |
| D13 | Integration version number and commit plan (§16) | New minor version after 1.41.0 |
| D14 | Budget ceilings (daily/monthly AI USD; WhatsApp reply cap) | Start: $1/day, $15/month AI; alert at 800 replies of the 1,000 free tier |
| D15 | Business-initiated messages (reminders, abandoned cart replies) | Out of scope; separate proposal |
| D16 | Integration workflow: reviewable PRs (your brief; `main` history shows merged PRs #37/#38) versus the earlier standing rule of pushing straight to `main` without branches (recorded 2026-08-27) | PRs for this feature: it adds an externally facing channel and several migrations, so a second review is worth the delay. Please confirm which rule applies |

---

## 15. Scope of the first production pilot (3F)

- **In scope:** customer-initiated WhatsApp questions on a dedicated number; Arabic and English; six allowlisted public intents; human escalation to a staff inbox; AI disclosure and opt-out; kill switches; budget breaker; shadow week first.
- **Out of scope:** any private account/payment/enrollment/refund information, any write action, any business-initiated message, any template, marketing, coupons, voice/images.
- **Exit criteria to move shadow → assist → auto:** 0 critical findings (leak, wrong price/date, unsupported promise) in the reviewed sample; ≥ 95% of reviewed drafts judged correct and appropriate by staff; 0 duplicate sends; escalation correctness reviewed; median AI turn < 8 s; average cost per AI reply within the measured band; staff satisfied with the inbox. Numeric thresholds are proposals for your confirmation.
- **Operating limits:** per-conversation 8 AI turns; per-contact daily cap; breaker at the daily budget; auto-pause on 3 consecutive provider errors; staff alerted on `UNCERTAIN`.
- **Success measures to report:** deflection rate, handoff rate, first response time, cost per conversation (reported vs counter, with unknown rounds stated), failure counts, opt-outs.

---

## 16. Git and release integration plan (no Git actions performed)

**Superseded:** this section was the pre-integration plan; the executed plan and outcome are in `2026-10-20-etra-ai-support-phase3a-integration-plan.md`. **State at the time:** the sandbox worktree, branch `codex/ai-support-sandbox-validation`; 8 commits ahead and 4 behind `origin/main` (1.41.0); 13 tracked changes + 30 untracked entries uncommitted. The 4 missing commits (announcement retry 1.41.0, StreamPay expiry 1.40.2) touch none of our files except the version lines. **Files modified on both sides: only `package.json`, `apps/api/package.json`, `apps/web/package.json`, all version fields.** No dependency changes, no Prisma/migration changes in the AI work. Other worktrees (`d8d1` siblings, `C:\tmp\etra-*`) are not touched.

**Strategy (all steps need your approval before execution):**
1. Keep the existing branch and the verified backups (`C:\tmp\ai-support-backup-*`) untouched as the safety net.
2. Create **new branches from `origin/main`** and port file groups from the worktree by patch/copy (no rebase of the old commits, no force-push, no history rewrite).
3. Split into logical PRs, each independently green:
   - **PR-1 core:** `apps/api/src/modules/ai-support/**` (+specs), `config/env.validation.ts`, `apps/api/.env.example`, `sentry-scrub.ts` (+spec), `all-exceptions.filter.ts` (+spec). Flag off.
   - **PR-2 harness:** `scripts/ai-support-sandbox*`, `docker-compose.ai-support-sandbox.yml`, sandbox docs. Dev-only, not imported by the app.
   - **PR-3 docs:** validation record, this architecture, release note.
   - **Not committed:** `.router/` (tool state), evaluation result files under `C:\tmp\ai-support-eval`, backups.
4. **Version:** apply `AGENTS.md` (SemVer, three `package.json` in sync, `docs/releases/<version>.md`) at the *last* integration step on top of the then-current `main`: the AI core is a compatible, flag-off feature ⇒ **MINOR (1.42.0 if main is still 1.41.0)**; the stale `docs/releases/1.40.3.md` is replaced by the correct release note, and the stale 1.40.3 references in the validation docs are updated in PR-3.
5. Phase 3B–3G are separate branches/PRs, each with its own version bump and release note.
6. Merge only after CI is green and you approve; **deployment stays manual** via the CranL procedure, with migrations reviewed separately from the application deploy.

---

## 17. Real-catalog validation plan (Phase 3C)

Goal: prove the AI sees what customers see on the website, without copying private data and without using production as a test bed.

1. **Capture (read-only, public data only):** an anonymous `GET` of the same public endpoint a visitor uses (`GET /api/courses/bootcamps`, and `…/bootcamps/:slug` for each slug) saved as a dated JSON snapshot. This payload cannot contain customers, payments, drafts or deleted items because the endpoint is `@Public()` and filters to published. Alternative if you prefer no network access to production: a staff member exports the published catalog from the admin UI.
2. **Load:** a script maps only the whitelisted public fields into the isolated sandbox PostgreSQL (the existing `etra_ai_support_sandbox` pattern, fixed loopback URL, identity checks) as `PUBLISHED` rows; seat counts come from the snapshot's availability fields, never from enrollments.
3. **Differential tests:** (a) every AI tool output ⊆ the public payload (no field the website does not show); (b) price, free flag, delivery mode, start/end/closing dates (converted to Asia/Riyadh, including the UTC-day boundary), seats left, `enrollmentOpen`/closed reason and canonical URLs equal the snapshot; (c) the website's rendered page for a sample of slugs shows the same price and date strings as the assistant's grounded reply.
4. **Unpublished states** (draft, deleted, closed, full) are not available in the public payload, so their exclusion is validated with synthetic mutations of the loaded copy (already implemented in the sandbox) and with the unit contract that `publicBootcamp()` returns `null` for non-published records. This is stated plainly: real draft/deleted records are never exported.
5. **Discounts:** the student-discount *rule* is a KB entry (B); eligibility is per user (C) and stays unavailable until 3G. Coupon codes are not exported.
6. **Output:** a signed-off report with the snapshot date; the run is repeatable and free (no model calls) before any paid gate.

---

## 18. Admin dashboard (minimal, inside the existing admin app)

Add to `apps/web/prototype/pages/admin/` following `SupportWorkspace.tsx` and `AdminPlatformSettings.tsx` conventions; no new app.

| Screen | Purpose | Phase |
|---|---|---|
| Support settings (group `support`) | AI mode, WhatsApp enable, budgets, caps, SLA, contact details, hours | 3B |
| Knowledge editor | Draft/review/publish/rollback with owner and review-due | 3B |
| Conversations inbox | Needs-attention queue, filters, takeover/resume/pause/assign/resolve, human replies | 3E |
| Delivery & failures | Outbox status, `UNCERTAIN`, `FAILED`, provider error classes | 3E |
| AI usage & cost | Ledger, tokens, cost (reported vs unknown rounds), budget burn, WhatsApp free-tier counter | 3E |
| Security events | Failed verifications, signature failures, opt-outs, breaker events | 3E |
| Shadow review | Side-by-side customer message / AI draft / guard adjustments for staff rating | 3F |
| Basic analytics | Volume, deflection, handoff rate, first response time | 3F |

Access reuses `@Roles(ROLES.ADMIN)` initially; additive permissions (`SUPPORT_MANAGE`, `KNOWLEDGE_MANAGE`, `KNOWLEDGE_PUBLISH`) follow the existing `PERMISSIONS` style so finance/mentor roles never gain access by accident.

---

## 19. Recommendation and what I need from you

**Start with Phase 3A**: integrate the validated sandbox core into `main` behind flags that default to off, as PR-1/PR-2/PR-3 above, with the 3B knowledge-base design approved in parallel. It has no migration, no new dependency, no customer exposure, and it removes the single largest risk to the project today: 43 uncommitted entries living outside `main`.

To proceed I need your answers on at least **D1, D2, D3, D13** (D5 and D6 before 3D), and explicit approval to create branches, commits and PRs for 3A. Nothing in this proposal has been implemented, committed, pushed, deployed or connected to WhatsApp or production.

### Sources (fetched 2026-10-20)
- Meta, WhatsApp Business Platform pricing: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- Meta, AI Providers pricing policy: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers
- Meta, Messaging limits: https://developers.facebook.com/docs/whatsapp/messaging-limits
- Reseller summary of Saudi rates (unverified against Meta's SAR rate card): https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/
- Webhook behavior (secondary, to verify in 3D): https://www.ycloud.com/blog/whatsapp-webhook-reliability-retries-idempotency
- PDPL transfers and the October 2026 draft: https://www.clydeco.com/en/insights/2026/10/sdaia-publishes-draft-amendments-to-the-pdpl and https://albrightstonebridge.com/node/8056

---

## 20. Recorded design concerns (2026-10-20 review; documentation only, nothing implemented)

These four points were raised on review of this proposal. Each corrects or tightens a statement above and must be resolved in the phase named, before the related code is written.

### 20.1 `KnowledgeEntry` must allow the same key in several locales (resolve in 3B)
The sketch in §5.1 declared `key` globally `@unique` while also declaring `@@unique([key, locale])` and "one revision per locale per key". These contradict each other: a global unique `key` allows only one locale per topic. Resolution: `key` is **not** unique on its own; identity is `(key, locale)`. Consequences to design in 3B: `publishedRevisionId` stays per entry (so each locale publishes independently); a topic is "complete" only when every supported locale (ar, en) is published, otherwise the assistant answers in the available locale and says so rather than machine-translating a policy; ownership, review-due dates and maker-checker apply per locale; a test must assert that `refund_policy/ar` and `refund_policy/en` can coexist.

### 20.2 Never hold PostgreSQL row locks across LLM network calls (resolve in 3D/3F)
§6.3 proposed a `SELECT … FOR UPDATE` on the conversation during processing. An LLM round trip lasts seconds and may time out at 15–30 s; holding a lock for that long pins a pooled connection, blocks staff takeover and inbound inserts for that conversation, and can exhaust the pool under load. Resolution: a **short claim transaction** sets a lease (`turnLeaseUntil`, `turnLeaseToken`) and records the highest inbound sequence being answered, then commits; the model call and tools run with **no transaction and no lock**; a second **short transaction** re-checks the lease token, that the conversation is still in AI mode and that no newer inbound/staff takeover arrived (optimistic check on sequence/version), and only then inserts the outbox row. A stale or expired lease causes the result to be discarded (or re-queued), never sent. This is the same lease pattern already used by `LifecycleMessage` and `AnnouncementDelivery` (§1.1) and needs a test that proves no transaction is open during the provider call.

### 20.3 Outbox idempotency must allow distinct legitimate staff replies (resolve in 3E)
The key `conversationId:lastInboundSeq:kind` (§6.3) is correct for AI turns, where one inbound state yields at most one reply. For `HUMAN_REPLY` it would make a second, different reply from staff (a follow-up, a correction, a second agent) to the same inbound message a silent no-op. Resolution: staff replies carry a **client-generated per-compose idempotency key** (a UUID created when the reply is composed, re-sent unchanged on retry or double-click), unique per `(conversationId, key)`; distinct replies get distinct keys, a retried identical submission collapses. The AI key is untouched. Tests: two different staff replies to the same inbound both send; the same submission twice sends once; the AI turn is still deduplicated.

### 20.4 AI-authored and human-authored messages need separate outbound policies (resolve in 3E)
§9.1 `OutboundGuard` was written for AI text and rewrites or replaces it (removes promises, removes non-allowlisted links, replaces ungrounded prices with a fallback). Applying the same silent rewriting to a staff member's message would alter a human's words without their knowledge. Resolution: two policies behind one outbound interface, selected by the message's **author type**:
- **AI policy (strict, automatic):** the full guard of §9.1; violations are removed or replaced, and the turn is flagged.
- **Human policy (advisory, transparent):** no silent rewriting. Hard blocks only for things that are never acceptable (outside the 24 h window without an approved template, opted-out contact, empty or over-length text, PII belonging to a different customer). Everything else (unlisted link, a price or date that differs from the catalog, a promise of follow-up) is a **visible warning with confirm-to-send** that records who confirmed. Staff may legitimately promise follow-up because a person will perform it; the AI may not.
Both policies share the same window check, opt-out check, rate limit and audit record, and the sender type is stored on every outbox row. Tests cover each policy separately, including that the AI path can never be reached with the human policy.
