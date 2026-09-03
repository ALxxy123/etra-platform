# Certificate Templates and Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an admin upload and position a certificate template per bootcamp, let the responsible mentor or an admin issue a certificate, render stable professional Arabic PDFs, and email the PDF to the student.

**Architecture:** Persist one optional `CertificateTemplate` per course and snapshot it into each newly issued `Certificate`. Keep the existing programmed PDF as a fallback, add a template renderer with percentage-based coordinates, and extend the existing certificate service/controller rather than creating a parallel subsystem. The web app gets an admin visual editor plus issue/resend controls and a mentor participant-delivery screen.

**Tech Stack:** NestJS, Prisma/PostgreSQL, Zod/nestjs-zod, pdf-lib/fontkit, React/TypeScript, Vitest.

## Global Constraints

- A course has zero or one template; existing courses and existing certificates keep working without one.
- Template field coordinates, box width, and font size are percentages of the source template dimensions, never pixels.
- Supported keys are `studentName`, `courseTitle`, `certificateNumber`, `issuedAt`, `verificationCode`, `verifyUrl`, and `mentorName`; `studentName` is mandatory.
- A certificate stores an immutable template snapshot at issue time; later template edits/deletion must not change it.
- Template images are PNG/JPEG/WEBP, admin-only, maximum 8 MiB, uploaded through the existing image ticket/finalize flow.
- Student names are trimmed, whitespace-collapsed, stripped of control/bidi override characters, and length-limited before rendering.
- Text shrinks to fit down to 55% of configured size, then wraps to at most two centered lines; vertical placement uses font metrics.
- The background covers A4 landscape while preserving aspect ratio and cropping overflow symmetrically.
- Missing/unavailable template images fall back to the existing programmed certificate and log the failure.
- A mentor may issue only for an enrollment in a bootcamp assigned to that mentor; admin may issue any eligible enrollment.
- Reissuing an existing enrollment is idempotent and returns the existing certificate with an explicit `alreadyIssued` result.
- Email failure never rolls back issuance; `emailedAt` is written only after provider acceptance.
- Resend receives a PDF attachment; if SNDR rejects attachments, retry a link-only message and log the provider response.
- Revoked status remains visibly overlaid in both the template and programmed PDF paths.
- Preserve unrelated user changes already present in the dirty worktree; stage only task-owned paths.

---

### Task 1: Template persistence, validation, storage purpose, and admin API

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20260903130000_certificate_templates/migration.sql`
- Create: `packages/validators/src/certificate.schema.ts`
- Modify: `packages/validators/src/index.ts`
- Modify: `apps/api/src/modules/storage/dto/storage.dto.ts`
- Modify: `apps/api/src/modules/storage/storage.service.ts`
- Modify: `apps/api/src/modules/certificates/certificates.controller.ts`
- Modify: `apps/api/src/modules/certificates/certificates.service.ts`
- Test: `packages/validators/src/certificate.schema.spec.ts`
- Test: `apps/api/src/modules/storage/storage.service.spec.ts`
- Test: `apps/api/src/modules/certificates/certificate-template.service.spec.ts`

**Interfaces:**
- Produces `CertificateTemplateField`, `CertificateTemplateSnapshot`, `upsertCertificateTemplateSchema`, and `previewCertificateTemplateSchema` from `@etra/validators`.
- Produces service methods `getTemplate(courseId)`, `upsertTemplate(courseId, input, adminId)`, `deleteTemplate(courseId)`, and `previewTemplate(courseId, input)`.
- Produces admin routes `GET|PUT|DELETE /certificates/admin/templates/:courseId` and `POST /certificates/admin/templates/:courseId/preview`.

- [ ] Write validator tests proving the seven-key allowlist, percentage bounds `0..100`, positive source dimensions, valid `#RRGGBB`, valid alignments, and mandatory `studentName`.
- [ ] Run the focused validator test and confirm it fails because the certificate schema does not exist.
- [ ] Add the Zod schemas/types and re-export them.
- [ ] Add `CertificateTemplate`; add `templateSnapshot Json?` and `emailedAt DateTime?` to `Certificate`; add the inverse relations on `Course` and `User`; add SQL migration with unique `courseId`, foreign keys, and indexes.
- [ ] Extend image-purpose tests first, confirm failure, then add `certificate-templates` as admin-only, image-only, 8 MiB in both DTO allowlist and `IMAGE_PURPOSES`.
- [ ] Write service tests first for bootcamp existence, upsert, read, delete, snapshot shape, and mandatory student field; confirm expected failures.
- [ ] Implement the service/controller CRUD and preview delegation with admin guards and UUID parsing.
- [ ] Run focused tests, Prisma generate, API typecheck, and commit task-owned files.

### Task 2: Percentage-based template PDF renderer

**Files:**
- Create: `apps/api/src/modules/certificates/certificate-template-pdf.ts`
- Create: `apps/api/src/modules/certificates/certificate-template-pdf.spec.ts`
- Modify: `apps/api/src/modules/certificates/certificate-pdf.ts`
- Modify: `apps/api/src/modules/certificates/certificate-document.ts`
- Modify: `apps/api/src/modules/certificates/certificates.service.ts`
- Test: `apps/api/src/modules/certificates/certificate-pdf.spec.ts`

**Interfaces:**
- Produces `sanitizeCertificateText(value, maxLength)`, `percentageBox(field, pageWidth, pageHeight)`, `fitCertificateText(font, text, configuredSize, maxWidth)`, and `renderTemplateCertificatePdf(data, snapshot, fetchImage)`.
- Extends `CertificateDocumentData` with optional `mentorName` and `templateSnapshot`.

- [ ] Write failing unit tests for whitespace/control/bidi sanitization, resolution-independent percentage conversion, short-name configured size, long-name shrink/wrap at 55%, and equal baseline placement for different lengths.
- [ ] Implement the pure layout helpers minimally and run the focused tests green.
- [ ] Write failing renderer tests for PNG/JPEG embedding, aspect-cover crop, all seven fields, and revoked overlay.
- [ ] Implement template rendering using the existing Arabic shaping/font fallback pipeline and font metrics; support PNG and JPEG directly and WEBP through the repository's available image decoder or reject preview/save with a clear validation error if decoding is unavailable.
- [ ] Write a failing service test showing a certificate uses its snapshot and a failed image fetch falls back to `renderCertificatePdf`.
- [ ] Update `documentData`/`renderPdf`/preview wiring to use the snapshot renderer and fallback with logging.
- [ ] Run certificate tests and API typecheck, then commit task-owned files.

### Task 3: Authorized issuance and email attachment delivery

**Files:**
- Modify: `apps/api/src/modules/mail/mail.service.ts`
- Modify: `apps/api/src/modules/mail/mail.templates.ts`
- Modify: `apps/api/src/modules/certificates/certificates.controller.ts`
- Modify: `apps/api/src/modules/certificates/certificates.service.ts`
- Test: `apps/api/src/modules/mail/mail.service.spec.ts`
- Test: `apps/api/src/modules/certificates/certificates.service.spec.ts`
- Test: `apps/api/test/learning-flow.e2e.spec.ts`

**Interfaces:**
- Adds `attachments?: Array<{ filename: string; content: Uint8Array | Buffer; contentType: string }>` to `MailMessage`.
- Produces `certificateIssuedEmail(...)` and service methods `issueForEnrollment(enrollmentId, actor)` plus `resendEmail(certificateId)`.
- Issue response is `{ certificate: Certificate; alreadyIssued: boolean; emailed: boolean }`.

- [ ] Write failing mail tests asserting Resend attachment payload encoding and SNDR attachment rejection fallback to a link-only message with a warning.
- [ ] Extend `MailService` and add the Arabic certificate email template containing student, course, certificate number, verification link, and PDF filename.
- [ ] Write failing certificate service tests for immutable snapshot capture, blank student name rejection, idempotent result, admin access, responsible-mentor access, foreign-mentor rejection, successful `emailedAt`, and non-rollback on mail failure.
- [ ] Implement actor-aware authorization, snapshot capture, PDF generation/email delivery, and resend; keep automatic dispatcher issuance working as a trusted system actor.
- [ ] Change issue route guard to admin/mentor, pass `CurrentUser`, and add admin-only `POST /certificates/admin/:id/resend`.
- [ ] Add an e2e test covering issue, persistence, template PDF response, and attempted mail delivery; run it only with the configured test database and do not reset any database without explicit consent.
- [ ] Run mail/certificate unit tests and API typecheck; run e2e when the database is already ready; commit task-owned files.

### Task 4: Admin visual template editor and delivery controls

**Files:**
- Create: `apps/web/prototype/pages/adminCertificateTemplate.tsx`
- Create: `apps/web/prototype/pages/adminCertificateTemplate.css`
- Create: `apps/web/prototype/pages/adminCertificateTemplate.spec.ts`
- Modify: `apps/web/prototype/AppRoutes.tsx`
- Modify: `apps/web/prototype/pages/adminBootcamps.tsx`
- Modify: `apps/web/prototype/pages/adminCertificates.tsx`
- Modify: `apps/web/prototype/dashboard-contracts.ts`
- Modify: `apps/web/prototype/lib/storageUpload.ts`
- Test: `apps/web/prototype/lib/storageUpload.spec.ts`
- Test: `apps/web/prototype/pages/bootcamp-features.spec.ts`

**Interfaces:**
- Adds route `/admin/bootcamps/:courseId/certificate-template`.
- Editor reads/writes the Task 1 template endpoints and uses `uploadImage(file, "certificate-templates")`.

- [ ] Write failing tests for the route/link, accepted upload purpose, mandatory student field, seven field controls, keyboard movement, pointer movement, long/short-name preview labels, A4 aspect warning, save/delete, and PDF preview request.
- [ ] Extend storage upload purpose typing and implement the editor with accessible focusable overlays, clamped percentage movement, side-panel controls, image dimension reading, and Arabic validation messages.
- [ ] Add “قالب الشهادة” to each admin bootcamp row without disturbing existing edit/publish/delete controls.
- [ ] Write failing admin certificate tests for `emailedAt`, resend status/button, and issue action surfaced from bootcamp participant management; implement them with busy/error/success states.
- [ ] Update dashboard contracts with all reads/writes.
- [ ] Run focused web tests, web typecheck, and commit task-owned files while preserving pre-existing edits in overlapping files.

### Task 5: Mentor certificate delivery screen

**Files:**
- Modify: `apps/web/prototype/pages/mentorScreens.tsx`
- Create: `apps/web/prototype/pages/mentor-certificates.spec.ts`
- Modify: `apps/web/prototype/dashboard-contracts.ts`

**Interfaces:**
- Consumes mentor course listings, `GET /courses/bootcamps/:id/participants`, and `POST /certificates/admin/issue` (role now admin/mentor).

- [ ] Write failing tests showing assigned bootcamps, participant names, attendance before action, “تسليم شهادة”, already-issued feedback, and no issue action when a course has no participant enrollment.
- [ ] Replace the informational placeholder with resource-backed bootcamp/participant sections and issue buttons with per-enrollment busy state and Arabic error/success messages.
- [ ] Ensure the UI displays the server's idempotent `alreadyIssued` result rather than treating it as failure.
- [ ] Update the mentor dashboard contract, run focused tests and web typecheck, and commit task-owned files.

### Task 6: Cross-feature regression and final verification

**Files:**
- Modify only files required to fix failures found by the checks below.

- [ ] Run Prisma validation/generation against the local schema without resetting data.
- [ ] Run all API unit tests, all web tests, API/web typechecks, lint, and production builds.
- [ ] If a failure is caused by this feature, first add or tighten a regression test, observe the failure, then fix it; do not alter unrelated user work to silence failures.
- [ ] Run the certificate e2e flow if `TEST_DATABASE_URL` is available and the existing test schema is ready; otherwise report it as skipped with the exact reason.
- [ ] Review the final diff for accidental inclusion of unrelated dirty files, secrets, generated build output, and migration/schema mismatch.
- [ ] Commit only feature-owned verification fixes.
