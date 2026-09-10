# Bootcamp learning experience implementation plan

> Execution: started by Codex (subagent-driven), completed by Claude Code on 2026-09-10.

**Goal:** Complete the approved Arabic learner experience for recorded/live bootcamps, session replays, mentor assignments, and required projects.

**Architecture:** Extend existing Assignment and submission flows rather than introduce a second submission system. Keep course access checks, existing lesson progress/player, mentor review queue, and session recording publishing. Add learner and mentor interfaces within their existing routes.

**Tech Stack:** NestJS, Prisma/PostgreSQL, React, React Router, existing UI components, Vitest.

## Global constraints

- Arabic RTL interfaces using current visual tokens and responsive styles.
- Assignment fields: kind HOMEWORK | PROJECT (default HOMEWORK), isRequired boolean (default false), requirements/deliverables/rubric nullable strings, existing title/description/maxScore/dueAt.
- Required means submission is necessary before certificate issuance; submitted/reviewed/graded count, returned/pending do not.
- Student can only read and submit enrolled course work; mentor can only manage authorized courses.
- Replays are available to enrolled students regardless of attendance. Recording upload remains the mentor's publishing action.
- No production deployment or database mutation during local verification.

## Tasks

- [x] Backend: migration `20260910140000_assignment_project_fields`, DTO validation, lesson-course check, score ≤ maxScore, resubmission resets review, **resubmission locked after GRADED**, certificate gated on required work (`RequiredWorkOutstandingError`, skipped quietly by the queue worker), certificate dispatched after the final required submission at 100% progress, submission counts for mentors only.
- [x] Recording fix: the mentor's "publish recording" used `PATCH /sessions/:id`, which strips `recordingUrl` and rejects completed sessions — no replay could ever be published. New `PUT /sessions/:id/recording` (SCHEDULED or COMPLETED, http(s) only) notifies participants on first publish; completing a session also sends a typed recording URL.
- [x] Catch-up: `enrolledDetail` returns the student's own `attended` per session; the join button records self-attendance; the live bootcamp page shows a "sessions without recorded attendance" banner, badges, and puts those replays first.
- [x] Learner: content card with next lesson + module and lesson count (primary for recorded, "supporting content" for live bootcamps with lessons), "path to certificate" card (only backend-enforced conditions), homework/projects as spec sheets with collapsible submission form, grading lock, dashboard "رفع واجب" deep-links to `#homework`.
- [x] Mentor: create/edit/delete homework/projects with full brief, required flag, max score, due date (Riyadh display), per-task submission count; review queue uses the real maxScore.
- [x] Verification (below).

## Verification (2026-09-10)

- `pnpm typecheck` · `pnpm lint` · `pnpm test` (1408 passed; e2e skipped — need `TEST_DATABASE_URL`) · `pnpm build` — all green.
- Migration DDL matches `prisma migrate diff --from-empty --to-schema` output exactly.
- Live API on the local dev DB (55432) with the migration applied: 21 checks passed (create project, validation, counts visible to mentor only, certificate blocked → submit → grade → resubmit rejected → certificate issued, recording publish on a completed session with a single notification, attendance and replay in `/enrolled`, role guards). All test rows deleted afterwards.
- `node scripts/verify-bootcamp-learning.mjs` against the built app: mentor and student scenarios at 390/768/1440 with no page overflow and no clipped cards; screenshots reviewed manually.

## Deployment note

The migration must be applied to production (`prisma migrate deploy`) when this version (1.3.0) is deployed.
