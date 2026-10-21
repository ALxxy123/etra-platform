# ETRA AI Support — Foundation (Phase 0 / Phase 1)

Date: 2026-10-19 · Status: design / implementation gate · Branch: `feature/ai-support-foundation`

> **Historical note (v1.42.2).** This is the original Phase 0/1 design note, kept unchanged below. It was implemented and merged through PR-A/B/C (v1.41.1, v1.42.0, v1.42.1) with these naming differences: the sketched `AiSupportOrchestrator` is `AiSupportService` and the sketched `ToolRegistry` is `public-tools.ts` (two read-only tools). The authoritative description of the merged system is `docs/ai-support-architecture.md`; where this note differs, that document and the code win.

## Goal and non-goals

Build a secure, low-cost AI customer-support foundation inside the existing NestJS API, with OpenRouter as a replaceable LLM provider and read-only, allowlisted ETRA tools. Validate it **internally** before connecting live WhatsApp traffic.

**Not in the first release:** MCP server, live customer WhatsApp replies, direct arbitrary SQL, refunds, finance changes, account linking through a phone number alone, automated outbound promotions, social media publishing, additional microservices or hosting changes.

## Confirmed existing code (on `main` at inspection)

- `apps/api/src/modules/notifications/channels/whatsapp.channel.ts`: existing **outbound-only** Meta Cloud API adapter. Its `send()` accepts template or text messages; it is not an incoming webhook or helpdesk.
- `apps/api/src/modules/notifications/notifications.module.ts`: sends through the WhatsApp adapter **only when** `MESSAGE_CHANNEL_PROVIDER=whatsapp`; default is `none`. Do not change that default while developing.
- `apps/api/src/modules/support/support.controller.ts` and `support.service.ts`: authenticated ticket operations and admin operations already exist. Do not bypass their ownership checks.
- `apps/api/src/modules/courses/bootcamps.service.ts`: `listPublished()` and `getBySlug()` are implemented. Output types include enrollment-dependent projections; **never** serialize whole entity/service return values to the LLM. Create an explicit public-field projection.
- `apps/api/src/common/guards/` and `apps/api/src/app.module.ts`: global JWT / roles guard chain and throttling are enabled.
- `apps/api/src/modules/queues/queues.module.ts`: Redis/BullMQ is optional and disabled by default; no requirement to add Redis in Phase 1.
- `apps/api/src/config/env.validation.ts`: centralized Zod environment validation. Follow established patterns and default integrations to off.

## Architecture decision

Use `AiSupportModule` in `apps/api/src/modules/ai-support/`, dependent on a provider-neutral `LlmClient` interface and an ETRA read-only `ToolRegistry`. OpenRouter is an *adapter*, not a domain service. Reuse internal NestJS services through their exported module interfaces, not a public HTTP round trip or direct ad-hoc SQL. Avoid new external dependencies where native fetch + Zod are sufficient.

Flow:
`internal admin test request -> AiSupportOrchestrator -> LlmClient(OpenRouter) -> tool request -> ToolRegistry (validate + authorize + sanitize) -> BootcampsService -> allowlisted JSON -> LlmClient -> validated text reply`.

The model **chooses a requested tool**, but the server executes only registered tools subject to input limits, authorization and execution budgets. Model output must never be treated as code or as an authorization decision.

### Phase 1 scope: internal sandbox only

1. Add environment config:
   - `AI_SUPPORT_MODE=off|test` (default `off`).
   - `OPENROUTER_API_KEY` server secret only; optional when feature off.
   - `OPENROUTER_MODEL` allowlisted/configurable canonical slug.
   - `AI_SUPPORT_MAX_COMPLETION_TOKENS`, `AI_SUPPORT_MAX_TOOL_CALLS`, `AI_SUPPORT_MAX_TURNS` and model request deadline with safe limits.
   - No secrets in Git, JS bundles, logs, Swagger examples or error responses.
2. Implement `OpenRouterLlmClient` with request timeout, typed error mapping, explicit model choice, structured tool calls and a fixed bound on tool iterations. No retries that could duplicate side effects. Validate the exact response shape before consuming it. Provide a stub client for tests.
3. Implement **only public/read-only tools**:
   - `list_public_bootcamps`: list published bootcamps, capped result count and fields.
   - `get_public_bootcamp_by_slug`: fetch an existing published bootcamp.
   - Public projections limited to title, slug, public description, published price/currency, published schedule, eligibility/enrollment status and public canonical URL **as present and verified**. Explicitly exclude session join/Discord links, purchaser identity, raw records, draft/unpublished items, private course materials and any internally sensitive metadata.
4. Add one **admin-only** internal playground endpoint under a non-public URL. Guard with `@Roles(ROLES.ADMIN)` *and* `AI_SUPPORT_MODE=test`; rate-limit requests and reject if disabled. Do not introduce `@Public()` for the test endpoint.
5. Use knowledge-source-first reply rules: facts about available bootcamps MUST come from tools, unknowns must be acknowledged, prices and seat counts must not be fabricated. No live WhatsApp send in this phase.
6. Record **minimal**, privacy-safe audit fields: request ID, tool name, model, token usage, latency and outcome; redact phone numbers, names, payment details and prompt content. Enable key-level spending guardrails on OpenRouter. Prefer zero-data-retention eligible routing where usable; that does **not** equal keeping processing inside Saudi Arabia.
7. Admin-only kill switch. Production default disabled. If secrets or provider calls fail, existing ETRA routes must work unchanged. Public routes/payments unaffected.

### Before WhatsApp live integration (separate Phase 2 gate)

- Confirm Meta Business account/WABA, phone registration and feasibility of preserving the existing WhatsApp Business phone/app workflow.
- Add incoming webhook GET challenge verification and POST HMAC signature verification using the **raw** request body, replay/deduplication by Meta message ID, queue-backed delivery or a durable PostgreSQL inbox/outbox (not best-effort in-memory).
- Store minimal messages with retention controls; define consent, privacy notice and cross-border processing assessment. Phone possession alone is NOT proof of ownership of an ETRA account.
- Build a deterministic fallback when LLM or provider fails, with human escalation to the existing support system. Ticket creation for unauthenticated customers requires a deliberately designed identity/escalation flow, not impersonating an ETRA user.
- Respect Meta customer-service windows and template requirements. Cap sends and total provider spending.
- Keep rollout shadow/dry-run until error, quality and spend metrics meet release gates.

## Required test matrix for Phase 1

- Off-by-default and missing-key boot behavior.
- Administrator vs normal user authorization, 401/403, throttling.
- Tool allowlist and schema-invalid model tool arguments; `__proto__` and unknown tools rejected.
- Public-only bootcamp filter; no exposure of meeting/Discord links or private data.
- Tool-call loop limits, timeout, malformed model result and 429/5xx provider failures.
- Hallucination resistance: no pricing/schedules asserted without source data; responses for zero results.
- Prompt injection embedded in course descriptions treated as data.
- Existing payment/support/notifications tests not regressed.
- No outbound WhatsApp send, customer PII fetch, DB migration or public feature flag in this phase.

## Release gate / definition of done

- Branch-only implementation; PR to `main` with tests and review, manual production deployment only.
- Repo lint, typecheck, backend tests and relevant security tests pass.
- Evidence from a minimum of 25 varied Arabic support questions in the sandbox, including adversarial prompts and unknown facts, before widening to 150-question pre-production suite.
- Worst-case per-conversation spend estimated using actual token counts. Model slug and limits configurable without code changes.
- Existing outbound `MESSAGE_CHANNEL_PROVIDER` default remains `none`.
- No direct production changes or secrets in repository.

## External account action required

Create an OpenRouter API key with a small **hard budget limit** and appropriate privacy guardrails via the provider's dashboard. Configure it as a backend environment variable in an isolated test environment; **do not paste the key into chat or GitHub**. WhatsApp credentials are not needed for Phase 1.

## Later milestones (separate PRs)

- Phase 2: inbound Meta webhook, message persistence and safe outgoing replies.
- Phase 3: authenticated enrollment/payment status tools and existing support ticket escalation.
- Phase 4: admin knowledge base, QA analytics, costs and advanced policies.
- Separate social publishing integration via an approved provider; do not couple it to the support-agent release.
