# Live Classroom & Meetings staff access — 1.61.0

This updates the unreleased v1.60.0 access configuration. No deployment, VPS
configuration, or database migration is part of this change.

## Exact backend environment configuration

Keep the application's existing database, authentication, payment and other settings.
Set the following on the NestJS API process to enable staff testing:

```dotenv
LIVE_CLASSROOM_ENABLED=true
LIVE_CLASSROOM_ACCESS_MODE=staff
SCHEDULER_ENABLED=true
LIVEKIT_URL=wss://<your-livekit-host>
LIVEKIT_API_KEY=<server-api-key>
LIVEKIT_API_SECRET=<server-api-secret>
LIVE_MEETING_GUESTS_ENABLED=false
LIVE_CLASSROOM_TEST_USER_IDS=
```

Replace the three LiveKit placeholders with the existing SFU configuration. These
credentials are server-only; no `NEXT_PUBLIC_` variable or frontend flag is needed.
`LIVEKIT_URL` must be a WSS origin with no credentials, path, query or fragment;
loopback WS is accepted only in explicitly declared development/test environments.
The scheduler must stay enabled because it rechecks account, role, enrollment,
seat and publishing permissions every five seconds. Omission enables it by default;
the explicit value above makes the requirement visible.

No staff UUIDs are needed. Since 1.87.5 no student UUIDs are needed for bootcamp
classrooms either: when the mentor chose «فصل إترا المباشر» (`delivery = ETRA_LIVE`)
for a session, its enrolled participants enter it. Before that, students also had to be
listed here, so a mentor could start a real bootcamp classroom that every enrolled
student got 404 on (22 Nov 2026). `LIVE_CLASSROOM_TEST_USER_IDS` now only opens meetings
(and non-ETRA_LIVE sessions) to listed student test accounts. Wildcards and malformed
UUIDs fail startup.

Optional limits (digit strings; existing defaults and clamping are preserved):

```dotenv
LIVE_CLASSROOM_MAX_PARTICIPANTS=20
LIVE_MEETING_MAX_PARTICIPANTS=12
LIVE_MAX_CONCURRENT_ROOMS=4
LIVE_ROOM_RETENTION_DAYS=30
```

## Authorization

| Principal | Staff mode behavior |
| --- | --- |
| Anonymous, suspended, deleted or stale login | Rejected by JWT authentication before authenticated live routes |
| ACTIVE ADMIN | Existing administrative monitoring, creation, classroom and meeting permissions |
| ACTIVE MENTOR | Own classrooms; own hosted meetings; invited meetings as a participant; meeting management only as host or explicitly assigned cohost |
| STUDENT | Classroom: admitted to a bootcamp session whose delivery is `ETRA_LIVE` by session participation and current enrollment alone (1.87.5; no UUID needed). Other sessions and meetings still need the UUID allowlist. No classroom management or meeting creation |
| External guest | Disabled by default; existing explicit guest opt-in policy remains separate |

Mentors may `POST /api/live-meetings` in staff mode only with their own `hostId`.
They cannot assign another host, list all meetings, search all accounts through the
administrative candidate endpoint, or use `/api/live-admin/*`. Existing room URLs,
invitations and room controls continue to work. This update adds no mentor meeting
management page; creation is available through the authenticated backend endpoint.
Invitee eligibility uses current active database users and the same role-aware gate.
Admin candidate searches include eligible staff plus explicit private test accounts;
search text cannot override that access filter.

Selecting `LIVE_CLASSROOM_ACCESS_MODE=allowlist` (or omitting it) retains the prior
UUID gate for every account, including administrators. An enabled feature in that
mode requires a nonempty UUID list. Mentor creation remains disabled in allowlist
mode, preserving the existing admin-created meeting policy.

The numeric environment validators now match digits rather than the letter `d`.
Invalid modes, credentials and numeric values fail validation before startup.

## Backend verification

Run `pnpm exec vitest run apps/api/src/modules/live-classroom apps/api/src/config/env.validation.spec.ts`.
Staff-mode HTTP tests in both service spec files boot Nest with the actual JWT
strategy, auth/role guards, validation pipe, controllers and live services. Classroom
tests also use the actual `SessionAccessService`; storage and SFU transport use local
fixtures. LiveKit JWTs are signed and verified with local test credentials, including
room scope and server-assigned role/publish grants. No production resource is used.

Coverage includes anonymous and suspended requests, staff without UUIDs, student
allowlist/enrollment denial, wrong rooms, cross-room denial, mentor host spoofing,
participant versus explicit cohost powers, disabled guests and reconciliation after
account suspension. These are backend HTTP integration tests, not production or
real-database end-to-end verification.
