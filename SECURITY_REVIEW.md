# ETRA Platform Security & Launch Readiness Review

Review date: 2026-07-02
Updated after remediation: 2026-07-02

## Current Verdict

Status: **not ready for paid production launch until the real payment gateway is connected and verified**.

The non-payment blockers from the initial review have been remediated or made fail-closed without changing the visual shape of the project. Payment gateway/webhook hardening was intentionally left deferred per owner instruction.

## Fixed In This Pass

- Public registration now always creates `STUDENT` accounts; clients can no longer self-register as active mentor/ambassador.
- JWT validation now reloads the current user, rejects deleted/non-active users, and uses current DB role/permissions.
- User role/status changes revoke refresh tokens.
- Course management is scoped to admin or owning mentor.
- Course structure, video playback, assignments, quizzes, submissions, and progress now enforce course access/enrollment/mentor scope.
- Direct enrollment is restricted to published free courses; paid enrollment is reserved for verified payment settlement.
- Student progress completion requires enough watched time for timed lessons.
- Bunny upload no longer returns provider `AccessKey` to the browser.
- R2 uploads fail closed until a secure signed upload flow is implemented.
- Swagger is disabled in production and Socket.io CORS is restricted to `WEB_ORIGIN`.
- Frontend dashboard shell now has session/role routing guards.
- Next 16 `middleware.ts` was migrated to `proxy.ts`, and the Tailwind module warning was removed.
- Password reset no longer succeeds silently without a delivery provider; it requires a configured delivery webhook.
- Certificate issuance no longer stores or emits a fake PDF URL.
- API and web lint/typecheck/build scripts were repaired enough for direct verification.
- Production dependency audit was reduced to one low-severity item.

## Remaining Deferred Items

- **Payment gateway:** Moyasar signature verification, provider amount/currency/id checks, replay protection, and disabling mock payment outside development are still pending by request.
- **Password reset delivery:** configure `PASSWORD_RESET_DELIVERY_URL` before enabling password reset in production. Optional vars: `PASSWORD_RESET_URL`, `PASSWORD_RESET_DELIVERY_TOKEN`, `PASSWORD_RESET_FROM`.
- **Certificate PDF files:** certificates no longer expose fake links, but real PDF rendering/storage is still an integration task.
- **R2 uploads:** file uploads are disabled until signed upload URLs or a server-side proxy are implemented.
- **Dependency audit:** `pnpm audit --prod --audit-level=moderate` exits successfully; one low-severity item remains.
- **pnpm policy note:** this machine uses pnpm 11.7.0 while the repo declares pnpm 10.33.2. pnpm 11's minimum-release-age policy currently flags Next 16.2.10 because it was published recently. Verification was run through direct local binaries after install with `--config.minimumReleaseAge=0`.

## Checks Run After Fixes

Passed:

- `vitest run` directly via `node_modules/.bin`: 7 files, 19 tests.
- `tsc --noEmit` for `packages/constants`, `packages/types`, `packages/validators`, `apps/api`, and `apps/web`.
- ESLint for API and web. API has 3 warnings only in payment-provider files intentionally left untouched.
- Package builds for shared packages.
- `nest build` for API.
- `next build` for web.
- `prisma generate`
- `prisma validate`
- `pnpm audit --prod --audit-level=moderate`

## Launch Checklist

- Connect and verify the real payment gateway before accepting paid production traffic.
- Configure production env secrets: JWT secrets, `WEB_ORIGIN`, DB URL, payment secrets, and password reset delivery webhook.
- Keep mock payment disabled outside local development once real payment is active.
- Add a real certificate PDF renderer/storage flow if downloadable certificates are required at launch.
- Implement secure signed uploads before enabling R2 file upload.
- Run staging browser flows for registration, login, role routing, free enrollment, course playback, quiz, assignment, progress, certificates, admin, mentor, and ambassador dashboards.
