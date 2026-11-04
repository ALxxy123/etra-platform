# ETRA Live Classroom — Phase 1

## Repository audit

Audited on the clean `main` working tree at version 1.58.1 before implementation. Work lives on `feature/live-classroom-phase1`.

| Area           | Existing implementation and integration decision                                                                                                                                                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture   | pnpm monorepo; Next.js 16 static export hosts the React Router application in `apps/web/prototype`; NestJS 11 serves the API and exported web assets; Prisma 7/PostgreSQL. Classroom is a lazy React Router page, not a second Next API/token service.                                                                             |
| Authentication | Global `JwtAuthGuard`/Passport `JwtStrategy` verifies bearer ETRA JWTs, rereads active/non-deleted users and `sessionVersion`. `RolesGuard` enforces role and permission decorators. All classroom endpoints use these guards.                                                                                                     |
| Bootcamps      | `Course`, `Enrollment`, `LiveSession`, `SessionParticipant`; `SessionAccessService` requires participant membership and current entitlement. `activeEnrollmentWhere` excludes revoked/deleted/expired enrollment. Existing grants activate the existing enrollment path; classroom does not create a competing entitlement system. |
| Ownership      | `SessionAccessService.ensureCanManage` permits the session's assigned `MENTOR` or `ADMIN`. Course authoring has its separate `CourseAccessService`; classroom deliberately uses session management policy. Finance/ambassador roles receive no access.                                                                             |
| Sessions       | `LiveSession` owns schedule, mentor, course, status, participants, notes, attendance and recording URL. `MentorSchedule` creates bookings. Existing 15-minute join window is reused. Classroom end closes only transport; existing complete/cancel and certificate policies remain authoritative.                                  |
| Guidance       | Separate `GuidanceSession`, guidance enrollments, mentoring assignments, access guard and feature switch. Phase 1 is restricted to course-bound `LiveSession` records; no changes to guidance billing or scheduling.                                                                                                               |
| Discord        | `DiscordModule`, OAuth/access services, role sync, `useDiscordLive`, bootcamp entry and admin settings. Internal classroom entry is additive; Discord entry and synchronization are preserved.                                                                                                                                     |
| Video/storage  | Existing Bunny/YouTube integration, CranL lesson video pipeline and S3/R2 storage. LiveKit handles live transport only; no recording, egress, storage or playback pipeline is added.                                                                                                                                               |
| Tests          | Vitest with SWC decorator metadata, service tests and Nest HTTP integration; database e2e tests require explicit `TEST_DATABASE_URL`; Playwright runs the real static export with mocked APIs on desktop and Pixel 7. Classroom follows these conventions.                                                                         |

## Architecture and access

Phase 1 is the functional private-test live classroom MVP. Recording/LiveKit Egress, advanced attendance analytics and automation, AI transcription, polls, and webinar scaling are deferred to later phases. Phase 1 retains only the existing basic attendance check-in on successful student connection. No new recording, transcription, polling, or webinar infrastructure is required for this phase.

`LiveClassroomModule` imports the existing `SessionsModule`. `LivekitService` is the only holder of LiveKit server credentials. `LiveClassroomService` reuses session access policies, validates private-test access and scheduling, and serializes token/lifecycle operations with PostgreSQL transaction advisory locks. There is no new Redis dependency or VPS configuration.

The additive migration introduces `live_classrooms` (transport state, current and retired random room names, blocks) and `live_classroom_admissions` (issued-user ledger and last issuance time). It is necessary to preserve blocks, ended state, replay cleanup and rate limits across restarts/workers. It does not modify enrollment/payment/guidance tables. The migration is authored, not applied to any existing database by this task.

| Endpoint under `/api/live-classroom` | Policy                                                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /availability`                  | Authenticated supported role; indicates feature and explicit user allowlist membership only.                                                                                                                                         |
| `GET /:sessionId`                    | Session visibility/current entitlement; blocks enforced. Managers additionally receive roster and blocked IDs. No JWT.                                                                                                               |
| `POST /:sessionId/token`             | Same authorization, scheduled join window, running classroom, healthy reconciler, no block; 10-second per-user persisted interval and 12/minute HTTP IP throttle. Body cannot choose room, identity or role. Response is `no-store`. |
| `POST /:sessionId/start`             | Assigned session mentor or admin; scheduled join window; idempotent while running. An ended classroom cannot restart.                                                                                                                |
| `POST /:sessionId/end`               | Assigned session mentor or admin; closes transport for everyone; idempotent.                                                                                                                                                         |
| `POST /:sessionId/blocks/:userId`    | Assigned mentor/admin; only actual session participants; rotates transport and persists block.                                                                                                                                       |
| `DELETE /:sessionId/blocks/:userId`  | Same management policy; restores classroom eligibility, subject to existing enrollment.                                                                                                                                              |

Tokens have a 60-second initial-join TTL, capped by scheduled session end, a server-generated random room name and server-generated `etra-<user UUID>` identity. All can subscribe. Students cannot publish tracks, data or metadata. Assigned instructors/admins can publish microphone, camera, screen video and screen audio only, with no LiveKit room-admin grants. Token payloads contain display names but no email. Neither secrets nor JWTs are logged or stored in the browser's persistent storage. SDK diagnostics are silent; server SDK network errors are converted to generic messages.

## Self-hosted revocation: deliberate limitations

[LiveKit's token documentation](https://docs.livekit.io/frontends/reference/tokens-grants/) distinguishes Cloud revocation from self-hosted behavior. Removing a participant or deleting a room does **not** revoke a self-hosted JWT. Expiry gates initial join, not already connected sessions; LiveKit can refresh tokens. The 60-second TTL must never be described as a hard disconnect deadline.

Phase 1 mitigates this without changing the VPS:

1. A block synchronously closes the old room and rotates to a new random room. Old JWTs do not grant the new room. Authorized users explicitly rejoin after server authorization.
2. Every five seconds, the API reconciler checks issued users (including offline users), account state, allowlist, current session membership/enrollment, actual participant identities and publishing permissions. Revoked access rotates the room; cancellation/completion/deletion/scheduled end closes it.
3. Retired/ended room names remain persisted. A replay can recreate one, but the reconciler deletes it again; it cannot access the replacement classroom. Untracked rooms in this module's namespace get a 30-second creation grace period to avoid racing a start transaction. Other LiveKit room namespaces are untouched.
4. New admissions fail closed after 15 seconds without a successful reconciliation pass. The frontend independently polls status every five seconds and unmounts media on loss of authorization, API failure, end or rotation.

**This is bounded, best-effort application enforcement, not immediate media-server JWT revocation.** Under normal conditions detection is about five seconds plus database/RPC time; network outages, API downtime or scheduler failure can extend enforcement for already connected malicious clients. Retired room cleanup also depends on the reconciler. Strict immediate revocation requires a later media-server admission/revocation solution. Private testing must not be represented as production hard revocation.

## Private test configuration

Server-only example (no credentials committed):

```dotenv
LIVE_CLASSROOM_ENABLED=false
LIVE_CLASSROOM_TEST_USER_IDS=
LIVEKIT_URL=wss://live.etra.sa
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=
SCHEDULER_ENABLED=true
```

To run a separately authorized private test, supply server credentials and explicitly list existing test student, owning mentor and admin UUIDs, then enable the switch. An empty/wildcard/invalid allowlist or missing configuration fails startup when enabled. An allowlisted student still needs the ordinary active bootcamp enrollment and session participant row. Allowlisting alone never grants course access. No `NEXT_PUBLIC_` LiveKit credentials or browser feature flag are used.

Apply the authored migration to staging only through the repository's approved process. Version 1.59.1 verifies migrations in newly created disposable local Docker databases; no existing database, deployment, SSH, Redis, Caddy or VPS changes were made.

When enabled, the document Permissions Policy permits same-origin camera/microphone/screen capture, and CSP permits only the configured LiveKit HTTPS/WSS origins. Existing payment/frame policies are retained. Since this is an SPA, the document permission policy is shared across routes. Browser permission prompts and server JWT publishing permissions still apply. When disabled, existing capture policy is unchanged.

Keep at least one API scheduler process running with RoomService API connectivity. End active classrooms before disabling the feature or stopping the last scheduler; leave the reconciler running while testing replay cleanup. Monitor the generic reconciliation failure log and LiveKit/API availability. Never capture token response bodies or signalling query strings in diagnostics.

## User experience and capacity

Students open **الفصل المباشر** from their enrolled bootcamp session entry, alongside the existing external/Discord entry. Instructors use their existing upcoming-session list or bootcamp schedule. Admins open the classroom from the bootcamp detail page to inspect status, join, start/end and block/unblock actual participants.

Instructors preview devices using official `PreJoin`; students test output audio without requesting microphone/camera capture. A student's successful media connection calls the existing idempotent session attendance endpoint; its authorization and attendance rules remain unchanged. The official React components provide video/screen tiles, audio rendering, participant quality indicators, device menus and permitted capture controls. Status labels cover connecting/reconnecting/disconnected states. Tokens are requested just before joining and are discarded on leave/disconnect. Retry obtains fresh authorization. Room rotation intentionally interrupts all attendees and requires rejoining.

The 2 vCPU/4 GB VPS is **not load-tested by this work**. Rooms and token room configuration cap private tests at 20 participants, with 540p camera defaults and adaptive stream/dynacast. This cap is a private-test safeguard, not a capacity guarantee. Screen-sharing bandwidth, concurrent rooms, browser output-device support, mobile screen-sharing support, TURN reachability and real media/reconnect behavior must be verified in a separately authorized test. No recording/egress, chat, student publishing, guidance rooms or production release is included.

## Validation

The [2026-11-04 implementation/status audit](live-classroom-phase1-status.md) records fresh full-suite, real-service, build and security results, the external hook investigation, and the remaining production NO-GO conditions.

See the [SDK compatibility audit](live-classroom-sdk-compatibility.md) for exact resolved versions, official LiveKit documentation, peer/runtime checks and deployment-specific verification limits.

See `docs/releases/1.59.0.md` for the original Phase 1 checks and their limitations. The subsequent [functional private MVP](live-classroom-private-mvp.md), version 1.59.1, adds verified real PostgreSQL concurrency/persistence tests and actual WebRTC media through a disposable local LiveKit/TURN stack. The original browser fixture suite remains separate from this real-service test. No existing staging/production database or VPS has been changed.
