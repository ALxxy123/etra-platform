# Professional Certificates Implementation Plan

**Goal:** Produce the approved ETRA certificate automatically or through admin delivery, with reliable verification and a reviewable local platform preview.

**Architecture:** Extend the existing certificate service and dispatchers. Share certificate wording and QR data between the default HTML/PDF renderers, using the supplied immutable background. Store issued metadata and uploaded PDFs with the certificate.

**Tech Stack:** NestJS, Prisma/PostgreSQL, React/Next.js, pdf-lib/fontkit, node-qrcode, Vitest and Playwright.

## Constraints

- Release 1.23.0 synchronized in root, web and api packages; release note under docs/releases.
- No commits, push, deployment or external student messages during local verification.
- Keep changes within certificate delivery and its session/submission triggers; preserve unrelated work.

## Execution checklist

- [x] Add regression tests for the supplied design, native image ratio, true QR, exact student/course names, truthful project wording and long-text fitting. Run the tests before implementing.
- [x] Implement responsive HTML and font-embedded PDF with the same background and field placement; validate with rendered images at desktop, mobile and print sizes.
- [x] Add central issuance eligibility, immutable metadata, concurrent issuance recovery, manual PDF validation and revocation guards. Run lifecycle and upload regression tests.
- [x] Add immediate session/submission triggers and scheduled/per-student recovery, including empty/cancelled/future sessions and deferred assignments. Verify recovery does not starve later enrollments.
- [x] Update student certificate cards, readiness refresh, admin default preview and attachment delivery. Run browser journeys using the platform and real renderer with clearly labeled local sample data.
- [x] Run API/web typechecks and lint, package builds, certificate-related unit/integration tests and desktop/mobile journeys. Review diff, migration and source before delivery.
- [x] Update release versions and validation note; provide final screenshot and PDF and report any material unverified environment constraints.
