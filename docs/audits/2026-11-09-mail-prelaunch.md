# Mail prelaunch security and reliability review — 9 November 2026

Release reviewed: **1.71.0**, remediated as **1.71.1**. Scope is the new admin mail workspace and its directly supporting authentication, transport, request parsing, headers and database startup behavior. This is not a new audit of unrelated payments, wallets or the whole platform.

## Result

Four confirmed reliability defects were repaired. No exploitable authorization bypass, stored XSS, SQL injection or recipient-disclosure path was established in the reviewed mail routes. **One low-severity upstream dependency advisory remains**, with no published fixed version. Passing this review does not mean that every possible vulnerability has been excluded or that delivery to a real mailbox has been verified.

## Confirmed findings and fixes

| Severity | Finding | Fix and evidence |
| --- | --- | --- |
| Medium — data integrity | An older editor could overwrite or delete a draft saved by another administrator. Timestamps also provided a weaker concurrency token than an explicit revision. | Added integer revisions and atomic compare-and-update on edits, deletion and submission. Missing/invalid revisions fail validation. Real PostgreSQL tests cover stale deletion, two saves, eight concurrent submissions, and save-versus-send races. Stale edits return 409 and keep local text. |
| Medium — editor reliability | Workspace actions remained usable while an asynchronous save/send/open was pending; a late callback could replace a newly opened editor. | Propagated busy state to the workspace; disabled new-message/folder actions and prevented local transitions while operations are pending. Navigation blocking covers pending writes. Chromium verified action locking during a deliberately delayed save and preservation of text on a 409 response. |
| Low — availability of valid input | A draft within the documented field/count limits could exceed the default 100KB JSON parser and fail with 413. | Scoped a 256KB limit to `/api/mail-workspace`. Real HTTP tests accept a valid full-size draft, reject 270KB input, preserve the smaller limit elsewhere, and retain existing login/payment raw-body tests. |
| Low — sender configuration | An empty/whitespace MAIL_FROM prevented the documented fallback and submitted an invalid blank sender. | Trim configured sender values and fall back when empty. A transport regression reproduced the blank identity before the fix and passed afterward. |

The stale-save/deletion, parser and sender defects were reproduced by failing tests before remediation. The pending-operation race was identified from the asynchronous callback paths and verified after repair with a delayed browser fixture. No unrelated product changes or dependency downgrades were made.

## Security coverage

- Every mail endpoint rejects unauthenticated requests before calling its service. STUDENT, MENTOR, AMBASSADOR and FINANCE are rejected even when an otherwise correctly signed token contains a forged ADMIN claim; the actual stored role is used.
- Expired tokens, incorrect signatures, disabled accounts and revoked session generations are rejected by the real JWT strategy. The strategy extracts bearer authorization, rather than accepting a refresh cookie as access permission.
- Actual Zod HTTP validation rejects unsafe CTA protocols/credentials, arbitrary sender fields, recipient overflow, invalid UUIDs and missing/invalid revisions. Raw prototype-key input cannot add inherited administrator flags or pollute ordinary objects in the tested route.
- User text is HTML escaped. A literal script tag remains visible text in the browser preview; no script element is created. Preview sandbox denies scripts, forms, popups and top navigation, with an additional `script-src 'none'` CSP. Same-origin permission permits rendering without enabling scripts.
- CTA links are rendered, not fetched by the server. Transport endpoints are configured/static, not chosen through recipient or body fields. No mail-route SSRF sink was identified.
- Each recipient receives an individual transport request. Message bodies and recipient lists are accessible only to ADMIN by design; all administrators share the official correspondence workspace.
- API responses use the existing no-store middleware. Untrusted origins receive no CORS permission. No raw provider exception details are forwarded by the new workspace service/worker.
- SQL worker claims are static statements using `FOR UPDATE SKIP LOCKED`; draft values use Prisma parameters. No dynamic SQL, shell execution or raw user HTML sink is present in the feature.
- The exact migration was applied only to a synthetic loopback PostgreSQL 18 database. CRUD, claims and transactions were exercised through a non-superuser role granted table CRUD but denied schema creation, matching the intended production runtime boundary.
- Two workers sent 33 synthetic deliveries once each. A simulated database failure after provider acceptance left a claim unresolved; expiry produced UNCERTAIN without replay. No real email transport was invoked.

## Dependency advisory still open

Both production and whole-workspace `pnpm audit` returned **one low, zero moderate, zero high, zero critical** advisory. The affected package is `deepmerge@4.3.1`, present through `nestjs-zod` in the production dependency tree and also through build tooling.

[GHSA-gcqx-w48m-w2h4 / CVE-2026-93753](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) describes prototype poisoning of merge results; the advisory lists no patched release as of this review. This is an unresolved upstream advisory, not a clean dependency scan.

Installed `nestjs-zod` uses deepmerge for schema/OpenAPI processing. The mail request path validates with predefined Zod schemas and does not merge arbitrary request objects with deepmerge. Production Swagger returns before document generation. No attacker-controlled path from a mail request into the affected merge operation was established. This does not prove that every other consumer of the dependency throughout the platform is unreachable. Monitor the upstream fix and reassess before any new use with untrusted objects; the warning was not silenced or removed by downgrading packages.

## Validation

- **129 tests passed across 10 files**, including 13 real HTTP boundary tests and 7 real PostgreSQL tests.
- Web and API production builds passed as **1.71.1**, including TypeScript checks.
- ESLint passed for the mail API source/tests and changed request parser. Existing web ESLint configuration excludes `prototype/**`; web verification used TypeScript, production build, model tests and Chromium.
- Chromium verified delayed-save action locking, revision-bearing PATCH requests, retained edits after 409, script escaping, and 390px layout without horizontal overflow. Browser APIs were local fixtures; real persistence/concurrency was checked separately on PostgreSQL.
- Exact Prisma schema validation and generated client used during verification; `git diff --check` passed.
- Focused tracked-file and changed-source secret/sink checks found only synthetic fixture values. Semgrep, Gitleaks and TruffleHog executables were not available, so those scans are not claimed. Graphify's Python entry point was broken; the saved graph was used only as navigation context and current code was reviewed directly.

Reviewed feature source: API controller, DTOs, service, dispatcher, template and module; Prisma models/migration; web composer, workspace, preview, input model and styles; route/navigation integration. Supporting source: JWT strategy/guard, roles guard, global guard registration, API edge middleware, body parser, security headers/static asset handling, exception filter, MailService, database runtime grants and development Swagger gating.

## Remaining activation checks

- Apply the pending mail migration through the approved deployment process before starting this release. The new migration file now includes `revision`; neither the 1.71.0 nor 1.71.1 mail migration has been applied to the platform database during this work.
- Confirm sender/domain configuration, at least one enabled scheduler, and the public logo URL under the configured WEB_ORIGIN in the target environment.
- Send an authorized test message after activation and inspect inbox/spam and desktop/mobile mail clients. Provider acceptance alone does not prove final delivery or inbox placement.

No push, deployment, production access, production migration or real external email was performed. Historical platform findings in SECURITY_REVIEW.md remain separate and are not closed by this scoped review.
