# ETRA AI Support — Knowledge Base (Phase 3B)

**Status (v1.43.0 merged into `main`; audit-trigger corrections in v1.43.1 and v1.43.2).** An admin-managed, versioned, multilingual knowledge base exists in the API. v1.43.0 was merged into `main` (PR #44); the audit-trigger hardening described below began in v1.43.1 and was completed in v1.43.2 (1.43.1 alone could still be bypassed with a temporary table that shadows the parent table). Whether and when the application was deployed to CranL has **not been independently verified** here. **Phase 3C (v1.45.0, local and unmerged) connects it to the AI module** through the read-only `get_approved_policy` tool (see `docs/ai-support-architecture.md` §13); on `main` it is still not connected. The knowledge base serves **no customer-facing route**, and sends nothing anywhere: there is no customer-facing AI or WhatsApp integration. `AI_SUPPORT_MODE=off` remains the default. The architecture of the whole program is in `docs/ai-support-architecture.md`; this file covers only Phase 3B.

> **Principle:** the public website is the source of truth for public company information. Nobody is asked to retype what is already published. Everything the assistant may say comes from a revision that a person approved against its public source.

---

## 1. How the public content is obtained (and one important finding)

`https://etra.sa` is a **client-rendered application**. A plain HTTP request to `/terms` returns HTTP 200 with the page title and an empty shell ("جاري تحميل إترا…") — **no policy text** (verified 2026-10-21 for `/`, `/terms`, `/privacy`, `/refund-policy`, `/about`, `/bootcamps`). The text visitors read is compiled from TSX sources in this repository. Therefore:

| Channel | State |
|---|---|
| Fetch the live page over HTTP and parse it | Implemented, but today it correctly reports `unrenderable_shell` and creates nothing |
| **Repository extractor** `scripts/kb-extract-public-sources.mjs` (TypeScript-AST, reads the same sources that build the site, deterministic hash) | **Implemented.** Output is imported by an admin as DRAFTs |
| **Public JSON manifest** `https://etra.sa/kb/public-content.json`, generated at web build time from the same sources and served by the site | **Designed, not built** (Phase 3B milestone M1). The synchronizer already consumes it, and falls back to pages only if no manifest exists |

## 2. Source inventory (verified in the repository on 2026-10-21)

| # | Public URL | Topic | Authoritative source in the repo | Last-updated label | KB status |
|---|---|---|---|---|---|
| 1 | `/privacy` | Privacy policy (10 sections: scope, data collected, purposes, sharing, security, retention, rights, minors, changes, contact) | `apps/web/prototype/pages/legalScreens.tsx` (`PrivacyPage`) | ٢٩ أغسطس ٢٠٢٦ | **Extracted** → `privacy_policy` (POLICY_LEGAL) |
| 2 | `/terms` | Terms and conditions (14 sections: account, services, **2-month access window**, **prices and invoices**, **payment**, cancellation/refund summary, IP, conduct, suspension, liability, governing law, changes) | same file (`TermsPage`) | ٢٩ أغسطس ٢٠٢٦ | **Extracted** → `terms_and_conditions` (POLICY_LEGAL) |
| 3 | `/refund-policy` | Refund and cancellation policy (8 sections: scope, eligible cases, **allowed windows**, **non-refundable**, how to apply, **processing times**, effect on access/certificate, contact) | `apps/web/prototype/pages/refundScreens.tsx` | ٣ سبتمبر ٢٠٢٦ | **Extracted** → `refund_policy` (POLICY_FINANCIAL) |
| 4 | `/about` | Company description, mission, vision, values, what ETRA offers | `apps/web/prototype/pages/publicScreens.tsx` (`AboutPage`) + `BRAND.summary` | — | **Extracted** → `about_etra` (COMPANY) |
| 5 | footer / legal pages | **Official contact**: `info@etra.sa`; phone and WhatsApp `+966 55 145 9985` (E.164 `966551459985`); commercial registration `7054790816` (Ministry of Commerce); social hub `https://linktr.ee/etrahub` | `packages/constants/src/brand.ts` (`CONTACT`, `COMMERCIAL_REGISTRATION`, `SOCIAL_HUB_URL`) | — | Included in every extracted contact section; single source for the whole platform |
| 6 | `/mentor-join`, `/ambassador-join`, `/collaborate` | Recruitment and partnership landing pages (ambassador page has a static FAQ and commission tiers) | `publicScreens.tsx`, `ambassadorJoin.tsx`, `collaborate.tsx` | — | **Deferred**: marketing UI mixed with copy; ambassador commission is financial → separate reviewed extraction |
| 7 | `/bootcamps`, `/bootcamps/:slug`, `/store/products`, `/cart` | Prices, discounts, dates, seats, enrollment availability, payment methods | Database (live catalog) | — | **Never static knowledge.** Phase 3C live read-only data |
| 8 | per-bootcamp FAQ | Questions per bootcamp | `BootcampFaq` (database-driven, migration `20261005150000_bootcamp_faqs`) | — | Dynamic → Phase 3C |
| 9 | `/blog` | Editorial articles | Database | — | Not support policy; excluded |
| 10 | `/verify/:code` | Certificate verification by code | Database | — | Per-certificate data; excluded |

## 3. Verified coverage versus the requested topics

| Requested topic | Published? | Where / limit |
|---|---|---|
| Official contact | **Yes** | Email, phone/WhatsApp, commercial registration, social hub. **No published working hours or response-time promise for support** |
| Terms and conditions | **Yes** | Full text extracted |
| Privacy policy | **Yes** | Full text, including 180-day mail-log retention and the 30-day data-request response |
| Refund and cancellation | **Yes**, in full | Windows: recorded bootcamps 3 days (and only a small share watched); live bootcamps until start; mentoring sessions until 24 h before; processing: reply ≤3 working days, execution ≤5 working days, bank up to 14 more |
| Payment and enrollment | **Partly** | Prices are final in SAR and ETRA is not VAT-registered; payment through a licensed provider; access opens only after provider confirmation; invoice e-issued; 2-calendar-month access per bootcamp. **The list of accepted payment methods and installment options is not published as static text** (it depends on the enabled gateways) |
| Bootcamps and workshops | **Dynamic only** | Catalog facts come from Phase 3C. Static pages describe only the product types |
| Certificates and eligibility | **Partly** | Terms and refund policy mention completion certificates, their revocation on refund, and no refund after issuance. **Eligibility conditions are per bootcamp and not published as a general rule** |
| Mentorship | **Partly** | Terms list live mentoring sessions; refund policy states the 24-hour rule. No general description of the service beyond that |
| Public FAQs | **No site-wide FAQ page** | Only the ambassador FAQ (deferred) and per-bootcamp FAQs (dynamic) |

### Items that need an explicit business decision (not invented here)
1. **"قدراً يسيراً" of content watched** (recorded-bootcamp refunds): no numeric threshold is published. The assistant must say the policy applies a small-share condition and refer the customer to support; it must **not** state a percentage unless the business approves one.
2. **Workshops**: the refund policy's scope includes workshops but gives refund windows only for recorded bootcamps, live bootcamps and mentoring sessions. A workshop window is **not published**.
3. **Payment methods / installments** and **certificate eligibility**: to be answered from live data (3C) or from an explicitly approved text.
4. **Support hours and response time**: not published; D2 (support contact details) stays open.
5. **No contradiction found** between the terms and the refund policy; `REFUND_WINDOW_DAYS = 3` in `@etra/constants` agrees with the published 3 days.

---

## 4. Data model (additive migration `20261021100000_knowledge_base`)

```
KnowledgeEntry        id, key, locale, category, sensitivity, publishedRevisionId? (UNIQUE), divergedAt?
                      UNIQUE (key, locale)   ← the same key lives in several locales
KnowledgeRevision     id, entryId, version, title, body (plain text), sourceKind, sourceUrl?, sourceRef?,
                      contentHash, status, authorId?, approvedById?, approvedAt?, publishedAt?,
                      lastVerifiedAt? (NULL = never verified), contentFlags[], acknowledgedFlags[]   UNIQUE (entryId, version)
KnowledgeAuditEvent   id, entryId?, revisionId?, action, actorId?, detail (closed-shape JSON), createdAt
                      append-only: no update or delete path in the code, and a database trigger refuses every DELETE and every
                      UPDATE for every role, except the foreign key's own detach (`entryId` -> NULL), which is allowed only
                      once the entry has been deleted. 1.43.1 added that parent-absence check; 1.43.2 made it effective by
                      schema-qualifying the parent table (`public."knowledge_entries"`) and pinning the function's own
                      `search_path` to `pg_catalog, pg_temp` (before 1.43.2 a role able to create temporary tables could
                      shadow the parent table). Not protected: INSERT is always allowed; the application role can still
                      delete an entry, which detaches its events and cascades its revisions; and the database-level
                      TEMPORARY privilege is still granted (the fix no longer depends on it being revoked).
```
Enums: category (`CONTACT COMPANY POLICY_LEGAL POLICY_FINANCIAL PROCESS FAQ SERVICE`), sensitivity (`PUBLIC_INFO FINANCIAL_LEGAL`, **derived from the category**), revision status (`DRAFT IN_REVIEW APPROVED PUBLISHED SUPERSEDED REJECTED ARCHIVED`), source kind (`MANUAL PUBLIC_SITE_SYNC REPOSITORY_EXTRACT`).
Foreign keys: revisions cascade with their entry; audit events survive an entry deletion (`entryId` set null); the published pointer is unique and nulls out if its revision disappears. Actor ids are plain identifiers (no relation to `users`), so the migration does not touch the `User` model.

### Migration safety and production permissions
- The migration only **creates** objects: 5 enum types, 3 tables, 8 indexes (3 unique), 3 foreign keys between the new tables, and one trigger function with its trigger. It contains no `DROP`, `DELETE`, `UPDATE`, `TRUNCATE`, `GRANT` or `REVOKE`, and it touches no existing table. Two unrelated foreign keys (`mentor_application_cvs`, `student_proof_files`) differ slightly between the migration history and `schema.prisma` on main; that legacy drift is **not** part of this change and is deliberately left alone.
- It was applied from scratch (68 migrations) to a clean, isolated PostgreSQL; `prisma migrate diff` afterwards shows only that legacy drift.
- **Restricted application role.** Nothing in the migration grants anything. The repository's boot step (`apps/api/src/bootstrap-db.ts`, run by `pnpm start` after `db:deploy`) grants `SELECT/INSERT/UPDATE/DELETE` on all public tables to `etra_app` and sets default privileges. Running that real step against an isolated database showed that `etra_app` can then read and write the new tables, and cannot alter them or create tables.
- **Append-only audit trail.** After that same bootstrap, `etra_app` still holds `UPDATE`/`DELETE` on `knowledge_audit_events` (the blanket grant), and a revoke would be undone at the next boot. So the migration installs a trigger that refuses every `UPDATE` and `DELETE` for every role, except the one change the foreign key itself makes when an entry is deleted (the row is detached: `entryId` becomes `NULL`, every other column unchanged).
- **Production permissions are NOT verified.** No production access was used. Before merging, someone with access must confirm that the boot-time `bootstrap-db` step runs in the production start command and that `etra_app` exists with the expected privileges. If it did not run, the knowledge endpoints would fail with `permission denied` for the new tables only; nothing else is affected.

## 5. Rules enforced in code (and tested)

- **Never auto-publish.** Extractor, import and synchronizer create DRAFTs only. A changed source replaces older **DRAFT** revisions only (each one named in the audit event). A revision that is `IN_REVIEW` or `APPROVED` is never superseded, revoked or edited by an import or a synchronization: it keeps its status and approval record until a person withdraws it with an explicit, audited rejection. Several candidates may therefore coexist; publication always names the exact approved revision, and the database still allows one `PUBLISHED` revision per entry. Publishing an older approved revision while a newer source text exists flags the entry as diverged (financial/legal text then stays unanswerable until the newer text is reviewed).
- **Maker-checker.** A person cannot approve their own draft. The admin who runs an import or a sync is recorded as the **author** of what it files, so they cannot approve it either; the reviewer must be a different admin. Only a fully unattended run (no actor) leaves the author empty.
- **Extracted text is never silently "verified".** Text read from the repository sources is not compared with the deployed site by any process. Its revisions carry the flag `live_source_unverified` and start with **no verification time at all** (`lastVerifiedAt = NULL`, never a made-up date), so they cannot be published on their own (`source_verification_required`). The reviewer must name that flag **and** confirm the text against the public page; that confirmation, under the reviewer's name and time, is what sets the verification time. Re-running the extractor never refreshes it. Live-synced text (fetched from etra.sa) and human-written text are not given that flag.
- **Concurrency.** Writers for one entry are serialised by a row lock inside a short, database-only transaction (version numbers are allocated one after another; two approved revisions can never both stay `PUBLISHED`). No lock is ever held across a network or model call.
- **Flags are acknowledged by name.** The checker raises closed-vocabulary flags — `instruction_like` (prompt-injection wording, English and Arabic with diacritic and spelling variants), `external_link`, `dynamic_price`, `dynamic_date`, `foreign_contact`, `unresolved_placeholder`, plus the provenance flag `live_source_unverified` (and `secret_like`, which is refused outright and never stored). Approval fails until every flag is named.
- **Source confirmation.** Financial/legal and source-derived text needs "I compared this with the public page".
- **Freshness.** Published text older than 30 days (financial/legal) or 90 days (other) without re-verification is `stale`; a human `verify` restarts the clock.
- **Contradiction.** If the live source differs from the published financial/legal text, retrieval returns `contradictory` (no text) until the new revision is approved. If the source reverts to the approved wording, the contradiction ends automatically.
- **Safe fallbacks.** Retrieval returns `ok`, `missing` (with the locales that do exist, never auto-translated), `unverified` (published but never verified), `stale` or `contradictory`. Anything other than `ok` means "do not answer from the knowledge base; point to ETRA support".
- **Provenance.** Every answerable result carries version, source URL, source kind, approval and verification times.
- **Isolation.** No imports from the AI, notification, mail or queue modules; admin-only routes under `/api/admin/knowledge`; no public or student route.

## 6. Admin API (all `ADMIN`, JWT, global throttler; none public)

| Method / path | Purpose |
|---|---|
| `GET /entries`, `GET /entries/:id` | List / inspect with all revisions |
| `GET /answerable?key=&locale=` | Preview exactly what the assistant would be allowed to use |
| `GET /audit` | Audit trail |
| `POST /drafts` | Manual draft (source URL must be allowlisted) |
| `POST /revisions/:id/submit · approve · reject · publish` | Review workflow |
| `POST /entries/:id/archive · verify` | Withdraw published text / re-verify it |
| `POST /import` | Import extractor output as DRAFTs (5/min) |
| `POST /sync` | Fetch allowlisted public sources and file DRAFTs for changes (2/min) |

## 7. Synchronization strategy

- **Allowlist:** `https` only, host exactly `etra.sa` or `www.etra.sa`, no credentials, no port, no query, no fragment, and a fixed path list (`/kb/public-content.json`, `/privacy`, `/terms`, `/refund-policy`, `/about`). Authenticated areas, checkout, payment and verification pages are not on the list. Every redirect is re-validated; off-list redirects are refused.
- **Anonymous and bounded:** no cookies, no Authorization header, 10 s timeout, 512 KB cap, JSON or HTML only.
- **Strict manifest schema** (`etra-public-content/1`): known keys, locales and categories only; unknown fields dropped; every page URL must itself be allowlisted.
- **Change detection:** SHA-256 of the normalized title and body. Same hash → re-verify; different hash → new DRAFT and divergence mark.
- **Per-page containment:** one refused page (e.g. credential-looking text) is recorded and skipped; the others proceed.
- **What it cannot do:** publish, read private pages, or ingest user data.

## 8. Milestones after this change

| # | Milestone | Needs |
|---|---|---|
| M1 | Generate and serve `/kb/public-content.json` at web build time from the same sources (web build change, additive static file) | Approval; no data or secrets involved |
| M2 | Admin screens for the review queue (list, diff against published, approve with flags) | UI work in the existing admin app |
| M3 | First review round: a named reviewer approves the four extracted pages against the live site | **D3** (policy owners) |
| M4 | English locale for the core pages (the model is ready; text must be written or approved) | Business input |
| M5 | Connect `getAnswerable` to the assistant as a read-only tool with an untrusted-data envelope, behind the existing flag (still off) | **Done in v1.45.0 (unmerged):** closed four-topic allowlist, server-chosen locale (ar/en only), non-answer for every status but `ok`, read-time re-checks; a refund / privacy / terms statement in a reply is blocked unless that topic's `ok` text was retrieved in the same conversation (a wording check, not a meaning check). **Still blocked:** acceptance against the real published catalog and against real approved policies (none are known to be published in production) |
| M6 | Business decisions in §3 (small-share threshold, workshop refund window, payment methods, support hours) | **D2/D3** |
