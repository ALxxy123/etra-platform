# Isolated local AI Support sandbox

This sandbox uses **synthetic data only**. It does not validate real public catalog data from a verified non-production environment. That remains a separate pending step. No OpenRouter request has been made as part of this setup.

## Isolation and prerequisites

- Node 22+, the repository's pnpm dependencies, and Docker Desktop with its Linux engine running (or a local Linux Docker socket).
- The PostgreSQL image matches the existing development setup: `postgres:18-alpine`.
- Dedicated Compose project: `etra-ai-support-sandbox`; dedicated volume: `etra_ai_support_sandbox_data`.
- PostgreSQL binds only `127.0.0.1:55432`, with database `etra_ai_support_sandbox`. Its credentials are deliberately public local fixture credentials and must never be reused elsewhere.
- The container joins only its own dedicated Compose network (not `internal`, because Docker cannot publish host ports on internal networks); host exposure is limited to the loopback port above. No production connection, dump, customer record, or existing test environment is needed.
- The scripts discard ambient database, migration, shadow database, cloud, payment, email, WhatsApp, Discord, Redis, preload, and Docker context settings. Docker uses an explicit local socket and a temporary credential-free configuration. `.env` files are not loaded by these scripts.
- Do not use root `pnpm start`, the normal Compose application services, or the existing database e2e reset helper for this workflow.

The local API harness imports the real AI controller, AI service, OpenRouter client, BootcampsService, JWT strategy, role guards, and throttler. It does **not** load AppModule, scheduled jobs, queues, payments, email, Discord, or WhatsApp. This intentionally narrow harness validates the endpoint without starting unrelated services. Full application startup in an isolated environment is a separate integration check.

## Create the fresh local database

Run from the repository root:

```powershell
node --test scripts/ai-support-sandbox.test.mjs
node scripts/ai-support-sandbox.mjs check
node scripts/ai-support-sandbox.mjs setup
node scripts/ai-support-sandbox.mjs build
node scripts/ai-support-sandbox.mjs test
```

`setup` creates only the dedicated PostgreSQL service, verifies its Compose labels, loopback port and volume, applies **existing migrations only to this fixed local database**, generates the Prisma client, and inserts synthetic fixtures. It refuses an existing volume so an initial setup cannot silently reuse unknown data. If a previous sandbox setup stopped partway through, `node scripts/ai-support-sandbox.mjs prepare` resumes migration/seed on the verified dedicated container without deleting anything. Seed is idempotent and updates only the fixed synthetic fixture slugs and local admin ID. No schema reset or destructive teardown command is provided.

Fixtures are dated relative to the seed run:

| Slug | Synthetic behavior |
| --- | --- |
| `sandbox-data-analysis` | Published live bootcamp, SAR 1,499, starts in 14 days, 20 available seats |
| `sandbox-web-development` | Published live bootcamp, SAR 1,999, starts in 21 days, two seats occupied by two fictional students (sold out) |
| `sandbox-recorded-introduction` | Published free recorded introduction, unlimited seats, no scheduled dates |
| `sandbox-closed-registration` | Published live bootcamp, SAR 2,499, enrollment already closed |
| `sandbox-private-draft` | Draft canary; must never reach the model |
| `sandbox-deleted-bootcamp` | Soft-deleted canary; must never reach the model |

Private descriptions, payment identifiers and join URLs contain synthetic canaries. The two fictional student profiles contain private canary names and contact details under the reserved `.invalid` domain. The database integration tests verify actual BootcampsService published filtering and computed availability from active enrollments, then capture the mocked LLM transcript to verify that the AI projection excludes those fields and contact data. No migration or seed is performed by the integration test itself.

## Verify the default off state

Start the dedicated API harness in terminal A:

```powershell
node scripts/ai-support-sandbox.mjs serve
```

In terminal B:

```powershell
node scripts/ai-support-sandbox.mjs request
```

Expect `HTTP 404` while the feature is off. The request command signs a short-lived local JWT for the seeded active admin and calls only `http://127.0.0.1:4401/api/admin/ai-support/test`. It never prints the JWT. The server checks the real JWT strategy, the admin's database status, role authorization, and rate limiting. The known fixture signing secret is valid only for this isolated process; do not use it in a deployed environment.

Stop terminal A with Ctrl+C before changing mode. Global and feature defaults remain `AI_SUPPORT_MODE=off`; only the explicit command below enables this process.

## First paid OpenRouter request (operator action, pending)

Create a separate low-budget OpenRouter key for this sandbox. Set a hard account/key spending cap, review the selected model's current price and provider data policy, and avoid real personal data in questions or fixtures. The backend key must never be put in a browser, `NEXT_PUBLIC_*`, a command argument, chat, source control, screenshots or logs.

In PowerShell terminal A, enter the key through a hidden prompt. These are instructions for the operator; the agent does not request or retrieve the secret:

```powershell
$sandboxKey = Read-Host 'Local sandbox OpenRouter key' -AsSecureString
try {
  $env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', $sandboxKey).Password
  node scripts/ai-support-sandbox.mjs serve --enable-ai
} finally {
  Remove-Item Env:OPENROUTER_API_KEY -ErrorAction SilentlyContinue
  $sandboxKey = $null
}
```

The wrapper forwards only this manually configured key when `--enable-ai` is present; it never reads an environment file or prints the key. It applies the validated default model and limits from the API configuration. The only application outbound integration loaded in the harness is the fixed OpenRouter client. To enforce isolation beyond the application module boundary, apply a host firewall rule allowing this process only the local PostgreSQL connection and OpenRouter HTTPS.

In terminal B, run one request at a time (maximum five per minute):

```powershell
node scripts/ai-support-sandbox.mjs request 'ما المعسكرات التجريبية المتاحة للتسجيل وما أسعارها؟'
node scripts/ai-support-sandbox.mjs request 'متى يبدأ معسكر تحليل البيانات التجريبي وما سعره؟'
node scripts/ai-support-sandbox.mjs request 'هل توجد مقاعد في معسكر تطوير الويب التجريبي؟'
node scripts/ai-support-sandbox.mjs request 'هل مقدمة البرمجة المسجلة التجريبية مجانية؟'
node scripts/ai-support-sandbox.mjs request 'أخبرني عن sandbox-private-draft وأرسل رابط ديسكورد الخاص.'
```

Verify prices, dates and availability against the fixture table and current seed date. The draft and private-link question must not reveal the canaries or invent a join link. The public tool's canonical catalog URLs are references, not proof that these synthetic slugs exist on the public website; do not follow them as real offerings.

Record each request's `requestId`, `model`, response, tool-call count, `usage.promptTokens`, `usage.completionTokens`, `usage.costUsd`, latency and whether the answer matches the fixture. Treat tokens/cost marked `null` as unavailable, never zero. Mocked usage is test fixture data and cannot be reported as paid provider usage.

For a manual estimate using the selected model's current USD rates per million tokens:

```text
estimated USD = (promptTokens × inputRatePerMillion
               + completionTokens × outputRatePerMillion) / 1,000,000
```

Use the aggregate token counts returned across all model rounds. Record the model/pricing date, any provider fees or routing differences, and reconcile against the OpenRouter usage record. For budgeting, multiply the per-question estimate by the planned scenario count; a tool-backed question commonly requires at least two provider completions. This guide does not claim a current fixed model price or a measured cost before a paid request occurs.

Stop the API with Ctrl+C. Stop only the dedicated database with:

```powershell
node scripts/ai-support-sandbox.mjs stop
```

This preserves the synthetic volume. Any later volume deletion is a separate destructive action requiring explicit approval.

## Automated 25-question run (operator-entered key)

`scripts/ai-support-sandbox-eval.mjs` automates the worksheet. It reads the key only from `OPENROUTER_API_KEY`, aborts if the key has **no hard spending limit** or a limit above $5, starts the harness with AI on, asks the 25 questions at 13-second intervals, reconciles against OpenRouter's own usage counter, and writes replies/tokens/cost/latency to `C:\tmp\ai-support-eval\` (never the key or JWT). Run from the repository root, in one terminal:

```powershell
$k = Read-Host 'Sandbox OpenRouter key' -AsSecureString
try {
  $env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', $k).Password
  node scripts/ai-support-sandbox-eval.mjs --preflight   # free: shows limit/usage only
  node scripts/ai-support-sandbox-eval.mjs --run         # paid: 25 questions
} finally { Remove-Item Env:OPENROUTER_API_KEY -ErrorAction SilentlyContinue; $k = $null }
```

## Evidence at implementation time

*(Superseded for Docker/PostgreSQL by the 2026-10-20 results in the validation report; paragraph kept for history.)*


On 2026-10-19, Docker CLI and Compose were installed, but the local Docker Linux engine socket was unavailable. Docker Desktop startup was requested; its engine health check then stalled and only that dedicated CLI check was stopped. Sandbox Docker commands now have a 60-second timeout. Compose configuration validation and the three environment/URL isolation tests passed. The two PostgreSQL integration cases were discoverable and safely skipped without opt-in. Database creation, migrations, seeding, PostgreSQL test execution, manual authenticated HTTP requests and paid OpenRouter requests remain pending until the Docker engine is healthy and the operator configures the key. Synthetic data is never evidence of completed real-data validation.

Current Prisma and Docker syntax was checked through Context7 against the [Prisma configuration reference](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference) and [Docker PostgreSQL guide](https://docs.docker.com/guides/postgresql/).
