# Admin wallet improvement

Scope: redesign the existing admin wallet as an Arabic RTL operational console with Premium accents; visible single/selected/all-student credit entry; durable independently approved bulk credit campaigns; existing financial reports, holds, late payments and policies remain accessible through clear navigation. No production access, migrations, pushes or deployments for this change set.

Acceptance: explicit disabled explanations rather than hidden credit entry; student lookup includes students without a wallet; individual and bulk forms preview exact minor-unit amounts; bulk snapshots recipients server-side; independent approval, stable idempotency, durable resumable execution; preserve existing financial limits and policy/allowlist/frozen checks; refreshed summaries; accessible desktop/mobile states. No claims of real funds executed. Version 1.47.0 synchronized with release note.

API contract for new grants (base /student-wallet/admin):
- POST /grants/preview: { audience: 'SELECTED'|'ALL', userIds?: string[], amountMinor: string, kind: 'GIFT'|'COMPETITION'|'COMPENSATION'|'SPECIAL', reason: string, reference: string } => GrantCampaign with immutable recipient snapshot. No money moves.
- POST /grants: { previewId: string }, Idempotency-Key => campaign PENDING. No money moves.
- GET /grants => { items: GrantCampaign[], nextCursor: null } (latest bounded list).
- POST /grants/:id/approve => independently approved campaign + bounded execution. Self/request recipient approval forbidden. Existing aggregate requester limits apply to individual + campaigns; no implicit increase.
- POST /grants/:id/resume => bounded execution of approved/processing/review campaign, replay-safe.
- GET /grants/:id => refreshed campaign.

GrantCampaign frontend shape: { id, status: DRAFT|PENDING|APPROVED|PROCESSING|COMPLETED|REVIEW|EXPIRED, audience, amountMinor, totalMinor, recipientCount, completedCount, failedCount, requestedById, approvedById: string|null, kind, reason, reference, createdAt, expiresAt, lastError?: string|null, sampleRecipients: {id,fullName,email}[], limits: {dailyLimitMinor,remainingMinor} }. Amounts strings, dates ISO. Existing individual adjustment API unchanged.

Ownership: backend worker owns grants service/controller/module/worker, schema/new migration, adjustment shared budget edits and API tests. UI worker owns adminWallet.tsx, adminWallet.css, adminWalletOps.tsx and new admin grant component if needed; excludes browser tests. Browser worker after interface ready owns new/updated wallet browser tests. Root integrates, reviews, versions/docs, verifies and visually inspects bounded passes.

Validation: local isolated PostgreSQL 18 only for API tests; focused unit tests, browser desktop/mobile with fixture API, lint/typecheck/build. Read-only review by independent reviewer after implementation.
