# Learner experience implementation plan

**Goal:** Implement the six UX improvements approved in the conversation: programme decision, guided discovery, contextual enrolment, daily learning, evidence of achievement, and responsive polish.

**Architecture:** Extend the existing React SPA, existing public catalogue, authenticated learning resources and shared design tokens. Preserve backend authority, Arabic RTL, permissions, billing policies and established product identity. No invented reviews, skill claims, completion data, curriculum, or public exposure of student submissions. Work on `codex/learner-experience`.

## Delivery and checks

- [x] Programme detail: compact decision header, structured safe content, honest outcomes, real curriculum/preview when available, readable access/refund information and mobile action. Files: bootcampScreens.tsx and its styles; dedicated content parser if needed. Test malformed/legacy content and enrolment behavior.
- [x] Discovery: three accessible preference fields and catalogue-derived recommendations with reasons, real availability and clear no-match/retry states. Improve homepage action hierarchy while retaining canonical identity. Dedicated components and matching helper tests.
- [x] Authentication: retain safe programme context through login, registration, OTP and Google; show programme summary fetched from the public catalogue, preserve existing role routing. Test safe return paths and contextual journey.
- [x] Learning and achievement: build on StudentHome, BootcampNextStep, assignments and certificates; consolidate next actions and feedback; create a printable private achievement portfolio from real student data, no automatic publication. Test truthfulness and empty/error states.
- [x] Cross-cutting: route scroll restoration, consistent accessible controls and responsive layout; meaningful analytics using existing event infrastructure.
- [x] Verification: targeted Vitest, frontend typecheck, production frontend build, desktop/mobile browser journeys, review changed code and resolve material findings. Keep deployment separate from verified local code until production prerequisites are known.

Each task is independently reviewable. Subagent-driven-development is used for bounded implementation ownership; shared routes and integration remain with the primary agent. Existing tests are updated only where approved behavior changes.

## Verification — 2026-09-14

- 843 Vitest tests passed across 92 frontend and focused backend test files, including authentication, course projection and payment ownership.
- 26 browser journeys passed across desktop and mobile; 16 authentication/purchase journeys were repeated successfully after the final price/context adjustment.
- Frontend production export and API typecheck passed. No database migration is required.
- Public catalogue screenshots use a local static preview with read-only public production data. Authenticated browser journeys use isolated API fixtures, not real payments or accounts.
- The public curriculum projects only module/lesson IDs, titles and durations. No media access is exposed and no preview video is invented where none exists.
- Authored catalogue copy is preserved apart from legacy markup cleanup. The existing network course description still contains an ambitious engineer-in-three-days claim; this is an editorial source-data item to review before launch, not a verified learner outcome.
- Unrelated concurrent workspace changes (administration, storage, integrations and package metadata) were preserved and are outside this UX delivery.
- Deployment has not been performed. API and frontend changes must be released together for the new curriculum and direct payment destination fields.

Final responsive check: 8/8 learner browser journeys passed again after moving the support control above the mobile registration bar. The browser assertion verifies the two controls do not overlap. Final screenshots: after-course-mobile.png and after-course-desktop.png in artifacts/ux-review-2026-09-13.
