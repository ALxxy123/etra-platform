# ETRA AI Support — Phase 3A integration plan

**Date:** 2026-10-20 · **Status (v1.42.2): EXECUTED.** The plan below is kept as written (its first-person voice and "awaiting approval" wording describe the moment it was drafted). **What actually happened, and where it differs, is in §14.** The merged system is described in `docs/ai-support-architecture.md`.
**Original status line:** PLAN ONLY — no commit, push, merge, rebase, branch creation, deploy, production access, or WhatsApp traffic had happened when this was drafted.
**Reference note (historical record):** file names in this document are sometimes shorthand (a base name such as `all-exceptions.filter.ts` or `ai-support-sandbox.test.mjs`; the full paths are in §2 and in the repository). `docs/releases/1.40.3.md` and `.router/*` refer to files that were **deliberately never committed** (see the DISCARD table). No current operating instruction depends on them.
**Companion:** `2026-10-20-etra-automation-hub-phase3-architecture.md` (architecture, §16 is superseded by this plan where they differ).
**Decisions applied (from your review):** D16 = feature branches + PRs + required checks + review, no direct push to `main` · D13 = propose a version, change nothing yet · D1 = dedicated WhatsApp pilot number preferred (pending final approval) · D2/D3 = unresolved, not assumed · D5/D6 = verify hosting location and Meta billing before live activation.

Labels used throughout: **[verified]** I observed it in this session · **[reported]** a third party says so, not confirmed with Meta/ETRA · **[assumption]** my estimate · **[unverified]** could not be checked from here.

---

## 0. One-page summary

- The sandbox work is **integrable without conflict**. A non-mutating proof (temporary index, `git apply --cached --check`) showed the 12 tracked-file changes apply cleanly onto `origin/main` (`de7e570`, v1.41.0) **[verified]**. The only conflicts are three `package.json` version lines, which are discarded by design.
- **48 changed paths** exist relative to the merge-base (the union of what the 8 commits changed, what is modified in the working tree, and what is untracked; see §2). Disposition: **41 port, 7 discard, 0 defer, 0 unclassified** (a script checked every path).
- **No new dependency, no lockfile change, no Prisma schema or migration change** **[verified]** (`git diff` against the merge-base touches no `prisma`/`migration` path and none of the three `package.json` files except the version line).
- Proposed **four PRs**, merged in order A → B → C → D, each branched fresh from the then-current `origin/main`: **A** monitoring privacy guard (PATCH) · **B** flag-off AI core (MINOR) · **C** sandbox harness (tooling) · **D** documentation and evidence.
- With the flag off the feature is inert: the route returns 404 for ADMIN, the provider key is read lazily at request time (no boot-time network call) **[verified in code]**, and the new env keys are optional or defaulted.
- Two **new findings** you should know before approving (§1.4): the 8 sandbox commits **already exist on the remote** as `origin/feature/ai-support-foundation`, and this worktree's upstream points at that branch, so a bare `git push` must never be used. Also, `gh` is not installed here, so PR state and branch-protection settings are **[unverified]**.
- Cost model re-checked against Meta's October 2026 pricing page (§11): the free tier, the charging start date and the no-payment-method rule are **[verified]**; every SAR figure remains **[reported]** because the page defers to CSV/PDF rate cards I cannot read.

---

## 1. Comparison: sandbox worktree vs current `origin/main`

### 1.1 Positions **[verified]**
| Item | Value |
|---|---|
| Sandbox worktree | the original sandbox worktree (a Codex worktree, `d8d1`) |
| Branch / HEAD | `codex/ai-support-sandbox-validation` @ `1a06f51` |
| `origin/main` | `de7e570` (v1.41.0, merged PR #38) |
| Divergence | 8 ahead, 4 behind (`git rev-list --left-right --count HEAD...origin/main` = `8 4`) |
| Uncommitted | 44 `git status` entries before this plan file = the 43 entries you referred to + the Phase 3 architecture doc written last turn. **This plan file makes 45.** |
| The 4 commits we lack | `f622041` StreamPay expiry reconcile (1.40.2), `c02f75a` merge #37, `bbf8b3f` announcement recipient reports/retries (1.41.0), `de7e570` merge #38 |
| The 8 commits we have | `d2e31a6`, `63e28d4`, `0bb74a0`, `61bd3e1`, `1358214`, `8edf6de`, `9e929ef`, `1a06f51` (foundation doc, OpenRouter adapter, admin sandbox + tools, module registration, env placeholders). Three subjects are repeated (history was re-committed); this is why we port by content, not by cherry-pick. |

### 1.2 What the 4 missing commits touch
Announcements, StreamPay reconciliation, release notes `1.40.2`/`1.41.0`, and the three `package.json` version lines. They share **no file** with the AI work other than those version lines **[verified]**.

### 1.3 Overlap analysis
| Class | Files | Resolution |
|---|---|---|
| Modified on both sides | `package.json`, `apps/api/package.json`, `apps/web/package.json` (version field only: ours 1.40.1→1.40.3, main 1.41.0) | Discard our hunks entirely; take main's. Versions are re-assigned per PR (§8). |
| Modified by us, untouched on main | 9 other tracked files (§2) | Clean apply, proven |
| New by us, absent on main | 33 untracked + committed new paths | No path collision (checked) |

### 1.4 New findings from this verification pass
1. **Remote branch already exists.** `origin/feature/ai-support-foundation` is at `1a06f51`, identical to the local HEAD, and `branch.codex/ai-support-sandbox-validation.merge` is `refs/heads/feature/ai-support-foundation`. So the 8 commits are already on GitHub. Consequences: (a) never rewrite or force-push that ref; (b) never run a bare `git push` from this branch (with `push.default` unset, Git's `simple` mode currently refuses a name-mismatched push, but we do not rely on that; every push in this plan is an explicit `<local>:<new-remote-name>` refspec); (c) whether a PR is already open for it is **[unverified]**.
2. **Desktop checkout branch `integration/ai-support-20261020`** (the primary Desktop checkout) points at `de7e570` = `origin/main`, zero commits ahead. I did not create it and have not touched it. Its only dirtiness is an untracked `.codex/`. I need your instruction on how it should be used (§12, Q3).
3. **`.router/` is not git-ignored** (`git check-ignore` printed nothing) and shows as three untracked files (`CONTEXT.md`, `PLAN.md`, `PROGRESS.md`). It is tool state; a careless `git add -A` would commit it. Hence "explicit pathspec only".
4. **`gh` CLI is not installed**; I therefore could not read branch protection, required-check configuration, or the PR list. See §12, Q5.

### 1.5 Behavioural comparison (what the code does that main does not)
New `AiSupportModule` mounted in `AppModule`; one route `POST /api/admin/ai-support/test` (ADMIN role, throttle 5/min, strict zod body, 404 unless `AI_SUPPORT_MODE==='test'`); an OpenRouter client with ZDR routing flags and typed failure codes; read-only public tools over existing `BootcampsService`/`CoursesModule`; language policy, Riyadh time projection, privacy envelope, unsupported-promise guard; Sentry/exception-filter changes that canonicalize the AI route URL and strip request bodies, query strings, user and breadcrumbs from events on that route. **No WhatsApp code, no queue, no table, no scheduler, no customer-facing route.**

---

## 2. File dispositions (every path classified; none left over)

Totals: **PORT 41 · DISCARD 7 · DEFER 0**. Per PR: **A 4 · B 20 · C 14 · D 3**.

### PR-A — monitoring privacy guard (4 files, PORT)
| Path | Note |
|---|---|
| `apps/api/src/sentry-scrub.ts` (+22) / `.spec.ts` (+49) | `monitoringRequestUrl()` + AI-route event stripping |
| `apps/api/src/common/filters/all-exceptions.filter.ts` (12 lines) / `.spec.ts` (29) | uses `monitoringRequestUrl` in the three places the URL is logged/sent. **Drop the unrelated whitespace-reflow hunk** (`const user = (request as …).user`), which is formatting noise. |

### PR-B — flag-off AI core (20 files, PORT)
| Path | Note |
|---|---|
| `apps/api/src/app.module.ts` | +import, +`AiSupportModule` |
| `apps/api/src/config/env.validation.ts` | 8 optional/defaulted keys (§5) |
| `apps/api/.env.example` | 8 placeholder lines, mode `off`, empty key |
| `apps/api/src/modules/ai-support/` — 9 sources: `ai-support.controller.ts`, `ai-support.module.ts`, `ai-support.service.ts`, `openrouter.client.ts`, `language.ts`, `promises.ts`, `public-tools.ts`, `riyadh-time.ts`, `privacy.ts` (≈3,839 lines incl. specs) | |
| same dir — 8 specs: `ai-support.config`, `.controller`, `.service`, `language`, `openrouter.client`, `privacy`, `promises`, `riyadh-time` (≈127 test declarations; `it.each` expands to more) | |

### PR-C — sandbox harness (14 files, PORT)
`docker-compose.ai-support-sandbox.yml`, `docs/ai-support-sandbox-local.md` (path/version references adjusted), and `scripts/ai-support-sandbox{.mjs, -eval.mjs, -eval-lib.mjs, -scenarios.mjs, -seed.mjs, -server.mjs, -safety.mjs, -prisma.config.ts}` plus tests `ai-support-sandbox.test.mjs`, `ai-support-sandbox-eval.test.mjs` (**node:test, not collected by vitest**), `ai-support-sandbox-language-plan.spec.ts`, `ai-support-sandbox.integration.spec.ts` (**vitest-collected**; skips unless `AI_SUPPORT_SANDBOX_OPT_IN=synthetic-local-only`). ≈1,729 script lines. Dev-only; not imported by the app.

### PR-D — documentation/evidence (3 files, PORT)
`docs/ai-support-sandbox-validation.md` (correct the two stale 1.40.3 mentions at lines 16 and 107), `docs/superpowers/specs/2026-10-19-etra-ai-support-foundation.md`, `docs/superpowers/specs/2026-10-20-etra-automation-hub-phase3-architecture.md`, and this plan once approved (counts as part of D; the "3" above excludes the plan and the architecture doc's later edits).

### DISCARD (7) — never committed
| Path | Why |
|---|---|
| `package.json`, `apps/api/package.json`, `apps/web/package.json` | version line only (1.40.1→1.40.3); re-bumped on current main per PR |
| `docs/releases/1.40.3.md` | stale version, wrong base; replaced by per-PR Arabic release notes |
| `.router/CONTEXT.md`, `PLAN.md`, `PROGRESS.md` | tool state |

### Also never committed (outside the tree)
`C:\tmp\ai-support-eval\*.json` (evaluation outputs), `C:\tmp\ai-support-backup-*` (9 backup directories), any file containing an API key (none exists in the tree; keys are entered by you in a hidden prompt).

### DEFER (0)
Nothing is deferred. Items belonging to later phases (KB, WhatsApp, inbox) are not in the tree yet.

---

## 3. Commit and PR boundaries

Principles: each PR is independently green (build, lint, typecheck, tests), independently revertable, and reviewable in under an hour; the privacy control merges **before** the route it protects; later PRs are branched **after** the previous one merges (no stacked branches, no rebases).

| PR | Branch (proposed) | Commits (proposed) | Version (proposed, **not applied**) | Why this boundary |
|---|---|---|---|---|
| **A** | `chore/monitoring-canonical-url` | 1: `fix(monitoring): canonicalize AI sandbox route and strip its request data from events (1.41.1)` | **1.41.1 PATCH** | Touches the **global** exception filter and Sentry hook; deserves isolated review. Inert until B because the route does not exist yet. |
| **B** | `feat/ai-support-core` | 2: `feat(ai-support): flag-off admin sandbox core (1.42.0)` (module + specs + app.module + env) and a small separate `chore(config): …` only if reviewers want env split | **1.42.0 MINOR** | Compatible new feature, default off. |
| **C** | `chore/ai-support-sandbox-harness` | 1: `chore(ai-support): add isolated synthetic sandbox harness` | **1.42.1 PATCH** if you want every merged change versioned; otherwise no bump (decision Q6) | Dev tooling and an optional CI step (§6). |
| **D** | `docs/ai-support-validation-and-phase3` | 1: `docs(ai-support): validation evidence, Phase 3 architecture and integration plan` | no bump proposed (docs-only; decision Q6) | Evidence and design records. |

Alternative if you prefer fewer PRs: fold A into B (privacy control and route together) and C into D. I recommend keeping A separate because the exception filter is shared by every route.

Commit rules: explicit-pathspec `git add` only (never `-A`, `.`, or `-u`); message and attribution lines as required by the session instructions (`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` on commits; the standard generated-with line on PR bodies); no `--no-verify`, no signing bypass, no amend.

---

## 4. Merge dependencies and ordering
`A → B → C → D`. B must not merge before A (A's stripping covers B's route). C and D do not affect runtime. If A is rejected, B is blocked until its content is moved into B. After each merge I re-run the staleness check in §8 before creating the next branch.

---

## 5. Dependency, migration, security and configuration impact

| Area | Impact | Evidence |
|---|---|---|
| **Dependencies** | None. No `package.json` dependency change, no `pnpm-lock.yaml` change. Uses Node's built-in `fetch` (`.nvmrc` = 22). `pnpm audit --prod` result unchanged by this work. | **[verified]** diff against merge-base |
| **Database** | None. No Prisma schema change, no migration file, no new table. The CI `migrate` job (runs only on push to `main`, after all checks) will run `db:deploy` with nothing pending, i.e. a no-op **[assumption: relies on there being no other pending migration on main at that time]**. | **[verified]** no prisma path in diff |
| **Configuration (new env)** | `AI_SUPPORT_MODE` (`off`\|`test`, default `off`), `OPENROUTER_API_KEY` (optional, blank→undefined, ≥10 chars), `OPENROUTER_MODEL` (enum pinned to `openai/gpt-4.1-mini`), `AI_SUPPORT_MAX_COMPLETION_TOKENS` (128–1000, def 500), `AI_SUPPORT_MAX_TOOL_CALLS` (1–5, def 3), `AI_SUPPORT_MAX_TURNS` (2–4, def 3), `AI_SUPPORT_REQUEST_TIMEOUT_MS` (1000–30000, def 15000), `AI_SUPPORT_CONVERSATION_TIMEOUT_MS` (1000–60000, def 30000). All optional or defaulted ⇒ **no CranL variable has to be added or changed**, and a deployment without them boots exactly as today. | **[verified]** diff |
| **Network** | None at boot. The key is read inside the request path (`openrouter.client.ts:349`), failing closed with `not_configured` when missing. | **[verified]** |
| **Routes** | One: `POST /api/admin/ai-support/test`. Global JWT + roles guards run before the handler: unauthenticated → 401, non-admin → 403, ADMIN with mode ≠ `test` → 404. Throttle 5/min on top of the global 120/min. | **[verified]** controller |
| **Privacy** | Provider requests carry `data_collection:deny`, `zdr:true`, `require_parameters:true` (ZDR). Questions and answers are not persisted by this module; Sentry stripping (PR-A) prevents prompt text reaching monitoring. ZDR ≠ data residency (see D5). | **[verified]** code; ZDR semantics per OpenRouter docs |
| **Security** | No customer data in tools (public catalog only). Prompt-injection envelope, required first tool call, bounded rounds/tool calls, promise guard. **No WhatsApp, no outbound messages.** | **[verified]** |
| **Residual risk (new, for your decision)** | If someone sets `AI_SUPPORT_MODE=test` **and** a key on production, an ADMIN could call the route there (public catalog only, costs capped by the key limit). Suggested optional hardening: refuse `test` mode when `NODE_ENV==='production'` unless an explicit second variable is set. Not implemented; changes code, needs your approval (Q7). | **[verified]** by reading env schema |
| **CI workflow** | Unchanged by A, B, D. C proposes one optional added step (§6). | |

---

## 6. CI and acceptance checks

### 6.1 What CI runs today **[verified]** (`.github/workflows/ci.yml`; triggers: push and pull_request to `main`)
`build-and-test`: install (frozen lockfile) → `pnpm audit --prod --audit-level=moderate` → build shared packages → `db:generate` → `pnpm lint` → `pnpm typecheck` → `pnpm test` (= root `vitest run`, include `**/*.{test,spec}.ts`) → build API → build Web. Then `e2e` ("E2E (قاعدة حقيقية)", real Postgres, `vitest run apps/api/test`) and `browser` (Playwright). `migrate` runs only on push to `main` after all three.

### 6.2 Gaps that matter for this work
| Gap | Consequence | Handling |
|---|---|---|
| `pnpm lint` covers `apps/api/src` and `apps/web` only | `scripts/ai-support-sandbox*` are never linted | Accept (dev-only) or add a lint target in PR-C — your call (Q6) |
| node:test files (`*.test.mjs`, 2 files, incl. the safety-script tests) are **not** collected by vitest | The sandbox safety assertions would never run in CI | PR-C adds one CI step `node --test scripts/ai-support-sandbox*.test.mjs` (workflow change; needs your explicit OK) |
| `ai-support-sandbox.integration.spec.ts` is vitest-collected and **statically imports** `../apps/api/node_modules/@prisma/client` and `@prisma/adapter-pg` | It is `describe.skip` without the opt-in variable, but the imports still resolve at load. If they do not resolve in a clean CI checkout the whole `pnpm test` fails. | Proven only by CI itself. Fallback: exclude that file in vitest config or drop it from default collection. Flagged as PR-C's main CI risk. |
| Required-check configuration in GitHub | Whether the three jobs are *required* for merge is **[unverified]** (no `gh`) | You confirm in Settings → Branches (Q5) |

### 6.3 Per-PR acceptance (all must hold before I ask to commit)
Local, in the PR's fresh worktree: `pnpm install --frozen-lockfile` → `pnpm -r --filter "./packages/*" build` → `pnpm --filter @etra/api db:generate` → `pnpm lint` → `pnpm typecheck` → `pnpm test` → API and Web builds. For B additionally the dedicated module run `node node_modules/vitest/vitest.mjs run apps/api/src/modules/ai-support` and the flag-off protocol of §7. For C: `node --test scripts/ai-support-sandbox*.test.mjs` and `scripts/ai-support-sandbox.mjs check`. Real-DB e2e only if a throwaway Postgres is available (known limits of the sandbox: see memory notes; otherwise CI is the proof and I say so).
Reporting rule: I report what ran and what did not; "not run locally, covered by CI" is stated as such.

---

## 7. Production-off feature-flag verification

Goal: prove, before and after each merge, that with no new variables set the feature does nothing.

| # | Check | How | When |
|---|---|---|---|
| 1 | Default is off | `env.validation` schema test (`ai-support.config.spec.ts`) asserts defaults and rejects out-of-range values | PR-B CI |
| 2 | Route 404 when off | controller spec: ADMIN + mode `off` ⇒ `NotFoundException`; unauthenticated/non-admin never reach it | PR-B CI |
| 3 | App boots with none of the new vars | existing `e2e` job boots `AppModule` against a real DB with the CI env, which sets none of them | PR-B CI |
| 4 | No outbound call with flag off | **New small test (proposed addition):** boot `AiSupportModule` with mode `off`, spy on `globalThis.fetch`, assert zero calls | PR-B (needs your OK as it is new code) |
| 5 | Local runtime probe | build, start with a CI-like env, call the route as ADMIN ⇒ expect 404, unauthenticated ⇒ 401, with an empty `OPENROUTER_API_KEY` ⇒ still 404 | before asking to commit B |
| 6 | Secrets absent | grep the diff for `sk-or-` and `OPENROUTER_API_KEY=` with a non-empty value ⇒ none; `.env.example` key blank | every PR, before commit |
| 7 | Post-deploy confirmation | **Requires production access, which I do not have and will not use.** You (or I with your explicit separate approval) confirm: CranL variables contain no `OPENROUTER_API_KEY` and no `AI_SUPPORT_MODE=test`; `/api/health` shows the expected `version`/`builtAt` (the stale-image trap in memory: a "successful" deploy may still run the old image); `POST /api/admin/ai-support/test` as ADMIN returns 404. | after your manual deploy |

---

## 8. Conflict-resolution strategy for the outdated 1.40.3 release

The 1.40.3 line exists only in our working tree and in two doc sentences. It is not a code conflict; it is stale **metadata**.

1. **Never merge, rebase or cherry-pick the old branch.** Each PR branch is created from the latest `origin/main` and receives files by **copy** from the sandbox worktree.
2. **Discard** our three `package.json` hunks and `docs/releases/1.40.3.md` (§2). Nothing from 1.40.x is carried.
3. **Assign versions last, per PR, on then-current main**, following `AGENTS.md`: SemVer, root + `apps/web` + `apps/api` kept in sync, a concise Arabic release note at `docs/releases/<version>.md` stating the change and validation. The footer reads the web version automatically; no UI hardcoding. Proposed numbers (A 1.41.1, B 1.42.0, C 1.42.1, D none) are **placeholders to be recomputed** if main moves.
4. **Staleness check before each branch and before each commit** (read-only): `git fetch` (needs approval), then `git rev-parse origin/main`, version in `package.json`, `git diff --name-only <old-main>..origin/main`. If main advanced, re-run the temporary-index apply check (`GIT_INDEX_FILE=C:/tmp/… git read-tree origin/main` + `git apply --cached --check`; write the index to a temp path with forward slashes) and report any overlap before proceeding.
5. **Docs fix:** in PR-D, replace the two stale statements in `docs/ai-support-sandbox-validation.md` (line 16 "synchronized to 1.40.3, with release note", line 107 "must be rebased and re-bumped") with the real integration versions.
6. If someone else bumps main between my steps, my PR's version is recomputed, never forced.

---

## 9. Preserving the 43 uncommitted entries and the verified backups

Current guarantees: the worktree is untouched; nine off-git backups exist: `C:\tmp\ai-support-backup-20261020-{0035, 0725-gate1, 0745-gate1-accepted, 0752-gate2-prep, 0813-gate2-remediation, 0833-followup-fix, 0851-promise-fix, 0903-gate2-final, 0909-gate2-accepted}` **[verified present]**. They cover the work up to Gate 2 acceptance; the architecture doc and this plan postdate them.

Protocol (each step announced before it runs):
1. **Refresh backup** (filesystem copy only, no Git): new `C:\tmp\ai-support-backup-<timestamp>-phase3a-baseline` containing every changed/untracked path from §2, a manifest of SHA-256 hashes, `git status --porcelain`, `git diff` of tracked files, and `git rev-parse HEAD origin/main`. Verify by re-hashing. *(G-A1)*
2. **Optional immutable Git snapshot** via plumbing (a temporary index → `write-tree` → `commit-tree` → `update-ref refs/backup/phase3a-baseline`). It changes no branch, index or worktree and is local only (`refs/backup/*` is never pushed). Skippable if you prefer filesystem backups only. *(needs approval; Q4)*
3. **Port by copy with verification:** for every file, copy from the sandbox worktree into the PR worktree, then compare SHA-256 source vs destination (except the intentional edits: PR-A reflow hunk dropped, PR-C/D doc references corrected, version lines absent). Any mismatch stops the process.
4. **Work in new worktrees** (`git worktree add --no-track C:\tmp\etra-pr-<x> -b <branch> origin/main`; `--no-track` so the new branch does not accidentally get `origin/main` as an upstream). The sandbox worktree is read-only for the whole procedure.
5. **Never in this tree:** `git reset`, `checkout --`, `clean`, `stash`, `restore`, `rebase`, `merge`, `commit --amend`, `push --force`.
6. **Count check** after each PR: the sandbox worktree still shows the same entries (44 now; 45 with this plan) and identical hashes. Only after PR-D merges and you approve do we discuss retiring the old branch; I would not delete it, nor `origin/feature/ai-support-foundation`.

---

## 10. Rollback strategy

| Layer | Action | Needs |
|---|---|---|
| Runtime kill switch (fastest) | Leave/restore `AI_SUPPORT_MODE=off` or unset; remove `OPENROUTER_API_KEY`. The route then 404s. No redeploy needed if the variables were never set (the default). | CranL env edit (yours) |
| Provider-side stop | Revoke/disable the OpenRouter key (its own $1 limit remains the outer cap) | You |
| Code rollback | New PR that reverts the merge commit(s), in reverse order D, C, B, A (`git revert -m 1 <merge>`), each with its own CI. Docs/harness (C, D) can stay without any effect. | Approval + normal PR flow |
| Application rollback | Manual CranL redeploy of the previous image; then verify `version`/`builtAt` on `/api/health` (stale-image trap) | You |
| Data rollback | **Not applicable**: no schema or data change. | — |
| Pre-merge | Close the PR / delete the unmerged branch (we created it, so deleting it is safe; the sandbox tree and backups are unaffected) | Approval |
| Worst case for my own work | Restore from `C:\tmp\ai-support-backup-*` by copy | Approval |

---

## 11. WhatsApp cost-model review (October 2026 pricing)

Re-read on 2026-10-20 from Meta's pricing page for developers (`developers.facebook.com/documentation/business-messaging/whatsapp/pricing`).

### 11.1 Confirmed vs reported
| Item | Status | Detail |
|---|---|---|
| Free tier | **[verified]** | "Each business phone number has one free tier of 1,000 delivered service messages per month"; resets monthly at 12am in the messaging account's timezone; unused messages do not roll over |
| Service messages charged from | **[verified]** | 2026-10-01 00:00 account timezone; charging starts with the 1,001st service message each month (free through 2026-09-30) |
| Without a payment method | **[verified]** | Messages inside the free tier are still delivered; after it is used up, delivery stops. Businesses without a payment method on file by 2026-09-30 had service-message delivery stop from 2026-10-01 once the tier is exhausted |
| Saudi Arabia is a SAR-priced market | **[verified]** | The page says SAR list rates and volume tiers launched 2026-04-01 and mentions a Saudi marketing-rate increase effective 2026-10-01 (amount not given; marketing is out of scope) |
| **Actual SAR per-message rates** | **[unverified]** | The page defers to a CSV and a PDF rate card I cannot read. **No official SAR service-message rate has been seen.** |
| SAR 0.0401 service/utility, SAR 0.2159 marketing | **[reported]** | From a reseller page (chatmaxima.com) citing Meta's card. Not confirmed. |
| 15% VAT on the Meta charge | **[reported]** | Same reseller. Whether ETRA can recover input VAT is unknown |
| Billing currency can't be changed once set | **[reported by earlier reading of Meta docs]** | Re-confirm in Billing Hub before D6 |
| Marketing page says service messages are "not charged" | **[unverified discrepancy]** | Developer docs (above) are treated as authoritative |
| Whether a human agent's manual replies count toward the 1,000 | **[assumption]** | I assume yes (any delivered free-form message in the window); confirm in 3D |
| Whether "delivered" differs from "sent" for billing in edge cases (blocked, undelivered) | **[assumption]** | Count conservatively as billable |

### 11.2 Effect on the earlier projection (§10 of the architecture doc)
- The structure of the model is **unchanged and still correct**: AI cost per reply is negligible (≈ SAR 0.003 at the measured $0.0009), and the Meta charge dominates once volume exceeds the free tier.
- The **absolute numbers remain provisional** because they use the reported SAR 0.0401. Sensitivity (all **[assumption]** on the rate): if the true rate is double, the Meta charge at 2,000 conversations/month (4 replies each, 7,000 chargeable) is ≈ SAR 646 incl. VAT instead of ≈ SAR 323; if it is half, ≈ SAR 161 (LLM cost is added on top in both cases). The conclusion "cheaper than SAR 200/month only below roughly 5,000 total replies per month" moves to ≈ 3,100 at double rate and ≈ 8,700 at half rate.
- **Free tier matters most for the pilot**: at 500 conversations × 4 replies = 2,000 replies, the first 1,000 are free, so the pilot's Meta cost is for 1,000 messages only. The budget breaker proposed in §10.5 (alert at 800 of 1,000, hard cap) maps directly to this tier.
- **New operational risk surfaced by the no-payment-method rule:** if the WABA has no payment method, the assistant would go silent mid-month when the tier is exhausted and customers would see no reply. The pilot must (a) have a payment method before go-live and (b) have an alert at 80% of the tier. Added to D6.
- **Model-cost figures** ($0.40/$1.60 per M tokens; measured $0.0009/reply, $0.0014448 unexplained constant on the key counter) are unaffected by Meta's change and remain as documented.

### 11.3 Items I need confirmed before any live activation
Official SAR rate card (download the CSV/PDF, or read it in Meta Billing Hub); ETRA's VAT treatment; billing currency choice (D6); whether the dedicated pilot number (D1) is a new WABA or an added number; and ETRA's reading of Meta's AI Providers policy (D12).

---

## 12. Approval gates and questions

### 12.1 Gates — nothing in a row runs until you reply "approved G-A<n>" (or the equivalent) for it
| Gate | Action requested | What changes | Reversible by |
|---|---|---|---|
| **G-A0** | Approve this plan and answer Q1–Q8 | Nothing (decision only) | — |
| **G-A1** | Create the refreshed filesystem backup + hash manifest | New directory under `C:\tmp`; no Git state | delete directory |
| **G-A2** | (optional) Create local snapshot ref `refs/backup/phase3a-baseline` | One local ref | `git update-ref -d` |
| **G-A3** | `git fetch origin` | Updates remote-tracking refs only | automatic on next fetch |
| **per PR** G-A4 | `git worktree add --no-track … -b <branch> origin/main`; copy + SHA-256 verify the PR's files; apply the version bump and Arabic release note (only the files named for that PR) | New worktree + branch + uncommitted files | remove worktree/branch |
| **per PR** G-A5 | Run the full local checks (§6.3, §7) and show you the results and the exact `git diff --stat` and `git add` pathspec list | none | — |
| **per PR** G-A6 | `git add <explicit paths>` and `git commit` (message shown to you first) | One local commit on the new branch | `git reset` on that new branch only |
| **per PR** G-A7 | `git push origin <branch>:<branch>` (explicit refspec, new name, no force) | New remote branch | delete remote branch |
| **per PR** G-A8 | Open the PR (`gh` is not installed: either you install/authenticate it, or you open the PR from my prepared title and body) | A PR | close PR |
| **merge** | **Yours alone.** I never merge. After merge, manual CranL deployment stays yours. | `main` | revert PR |
| **repeat** | Staleness check (§8.4) before creating the next PR's branch | | |

### 12.2 Questions that block or shape execution
1. **Q1 (D13)** — Accept the version scheme A 1.41.1 / B 1.42.0 / C 1.42.1 (or no bump) / D none, recomputed at each merge?
2. **Q2** — Keep four PRs, or fold A into B and C into D?
3. **Q3** — The Desktop checkout branch `integration/ai-support-20261020` (= `origin/main`, empty): ignore it, or should one of the PRs use that exact name? I would not use it as a long-lived integration branch.
4. **Q4** — Create the optional local snapshot ref (G-A2), or filesystem backup only?
5. **Q5** — Please confirm in GitHub: are the three CI jobs *required checks* on `main` and is review required? Is there an open PR for `feature/ai-support-foundation`? (I cannot read these without `gh`.) And how should PRs be opened — install `gh`, or you open from my text?
6. **Q6** — For PR-C: add the `node --test` CI step (workflow change) and/or a lint target for `scripts/`? Should tooling-only (C) and docs-only (D) PRs bump the version under `AGENTS.md`?
7. **Q7** — Add the proposed hardening (refuse `AI_SUPPORT_MODE=test` in production without an explicit second flag) and the "no fetch with flag off" test (§7 #4) to PR-B?
8. **Q8** — Still open from before: D1 final number, D2 support contact, D3 policy owners, D5 hosting location, D6 billing currency and payment method. None blocks Phase 3A; D5/D6 block live activation (3D onward).

### 12.3 What I will not do without a separate explicit instruction
Touch production or the production database; use any OpenRouter key or run paid calls; send any WhatsApp message; merge; deploy; delete any branch or backup; use a bare `git push`, `git add -A`, force-push, rebase, reset or stash.

---

## 13. Transfer record — work moved to the primary Desktop workspace (2026-10-20)

**Authorization:** you designated the Desktop checkout as the primary workspace and approved a verified, file-level transfer onto a dedicated branch. This did **not** approve a commit, push, merge, rebase, PR, deploy, or any gate G-A3 onward. G-A0 (approval of this plan) and Q1–Q8 remain open.

| Item | Result |
|---|---|
| Destination branch | `integration/ai-support-20261020` @ `de7e570` = `origin/main` (0 ahead / 0 behind, v1.41.0). It is a dedicated feature branch, not `main`. Answers Q3 provisionally: the work sits there as **uncommitted** changes; PR branches will still be created fresh per §3 |
| Method | File-level copy of the 42 PORT paths (no `.git` metadata, no directory overwrite). Destination was clean apart from one untracked local tool-configuration file (untouched, never committed) |
| Backup | an off-repository backup folder (`ai-support-backup-20261020-2203-pre-desktop-transfer`) — 49 source paths (incl. the 7 discards), SHA-256 manifest verified identical, source and destination `git status`, refs, stash list, worktree list, tracked diff. A local, untracked tool-configuration file was recorded by hash and size only and deliberately not duplicated |
| Conflicts | None. Only overlap with the 20 files changed on main since the merge-base is the three `package.json` version lines (discarded). All 9 pre-existing tracked targets were identical to `origin/main`; all 33 new paths were absent |
| Intentional edits after the copy (3 files) | `all-exceptions.filter.ts`: formatting-only hunk reverted (diff is now just the `monitoringRequestUrl` change) · `docs/ai-support-sandbox-validation.md`: two stale 1.40.3 statements corrected · architecture doc: §5.1 `key` no longer globally unique, §6.3 and §9.1 cross-references, new §20 |
| Not transferred (7) | `package.json`, `apps/api/package.json`, `apps/web/package.json`, `docs/releases/1.40.3.md`, `.router/CONTEXT.md`, `.router/PLAN.md`, `.router/PROGRESS.md` |
| Source worktree and its 9 backups | Untouched (same HEAD `1a06f51`, same 45 entries) |
| Mode | `AI_SUPPORT_MODE` remains `off` (default). No production access, no OpenRouter call, no WhatsApp |

Status of the plan after the transfer: **G-A1 (fresh backup) satisfied for the transfer**; nothing else executed. The PR-A/B/C/D file mapping of §2 still holds and can be separated from this single working tree by explicit pathspecs at G-A6.

---

## 14. Final outcome (recorded at v1.42.2)

Phase 3A was delivered as four PRs plus one security hotfix, each from a fresh branch off the then-current `main`, one local commit each, pushed with an explicit refspec, and merged by the owner after review. Nothing was force-pushed, rebased or squashed away.

| Step | PR | Version | Commit | Files | Merge commit on `main` |
|---|---|---|---|---|---|
| PR-A — monitoring privacy guard | #39 | 1.41.1 | `6d1ba6c` | 8 | `6d2eff8` |
| Security hotfix — `follow-redirects` 1.16.0 → 1.16.1 (two HIGH advisories surfaced by the post-merge audit of #39) | #40 | 1.41.2 | `12fa3c0` | 5 | `e73caa1` |
| PR-B — inactive AI Support core | #41 | 1.42.0 | `5531b48` | 24 | `9160ec2` |
| PR-C — sandbox harness + CI `node:test` step | #42 | 1.42.1 | `01ffa4f` | 20 | `65f0d07` |
| PR-D — this documentation handoff | — | 1.42.2 | (see the PR) | see the PR | — |

**Differences from the plan above (merged behaviour is authoritative):**
1. **Hotfix inserted.** The post-merge CI run of PR-A failed the production dependency audit (two HIGH `follow-redirects` advisories reached through `axios`); the migration job was skipped as a consequence. A lockfile-only fix within axios's declared range shipped as 1.41.2 before PR-B.
2. **PR-B size and content.** 24 paths (the 20 planned plus the three `package.json` files and the release note — the plan's "20" already excluded the version files). Q7 was implemented **more strictly than proposed**: `AI_SUPPORT_MODE=test` is accepted only when the raw `NODE_ENV` is explicitly `development` or `test`; there is **no second override variable**. The new no-network and privacy regression tests were added **inside existing spec files** (no new test file).
3. **PR-C scope.** 20 paths: the plan's 14 harness paths, `.github/workflows/ci.yml`, the three `package.json` files, the release note, and **`docs/ai-support-sandbox-validation.md`, moved from PR-D into PR-C** because the harness's eval test reads it as a fixture (without it one of 33 `node:test` tests fails on a clean Linux checkout). The CI change adds a single step and leaves the `migrate` job byte-identical.
4. **Versions.** 1.41.1 (A), 1.41.2 (hotfix), 1.42.0 (B), 1.42.1 (C), 1.42.2 (D, documentation PATCH). The old 1.40.3 bump and its release note were discarded as planned.
5. **Snapshot ref (G-A2) was not created**: filesystem backups with SHA-256 manifests were judged sufficient (Q4).
6. **Local-only files never committed:** `.router/` tool state, evaluation outputs, backups, and local tool configuration.
7. **Production migration job:** the owner reported that the post-merge run of PR-B passed, including the migration job, with no pending migrations. These PRs add no Prisma schema, migration or dependency change; the job remains a separate review item before every merge to `main`.

**Still true after Phase 3A:** `AI_SUPPORT_MODE=off` by default; no WhatsApp integration, no customer-facing AI, no automatic replies, no knowledge base, no account-specific support. See `docs/ai-support-architecture.md` §1 and §12.
