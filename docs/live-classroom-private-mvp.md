# Run the functional private classroom MVP

The application uses the real NestJS API, existing ETRA login, PostgreSQL and official LiveKit SDKs. No mock API, fake token endpoint, simulated LiveKit room or placeholder video is used in this runner.

Phase 1 excludes recording/LiveKit Egress, advanced attendance, AI transcription, polls and webinar scaling. These are deferred to later phases. Existing basic attendance check-in remains in the MVP; the deferred features are not prerequisites for private testing.

## Local interactive use

Requirements: Node 22+, pnpm workspace dependencies, Docker with a running Linux engine, and available Chromium for automated tests.

```sh
pnpm dev:classroom:private
```

This command creates a new disposable PostgreSQL container, LiveKit 1.13.11 and an authenticated TURN/TCP relay on a separate Docker network. It uses random credentials and unused local ports, applies the repository migrations **only to the newly created database**, builds the actual application, and creates an admin, assigned instructor, enrolled student, bootcamp and scheduled session.

The terminal prints the classroom URL and the path to a local `accounts.json` under an ignored, unique `tmp/classroom-private-*` directory. That file contains generated test login credentials. Do not commit or share it. Log in using the normal ETRA login page in separate browser profiles, then use the printed classroom URL or existing dashboard entry points. Use a second profile/incognito window for the student to avoid sharing the instructor's login.

The instructor starts the session, previews devices and joins. The student joins as a viewer. Admins can inspect, join, block/unblock participants and end the classroom. Successful student media connections record attendance using the existing endpoint.

Press Ctrl+C to stop the app and remove only this invocation's containers, anonymous volumes and network. The database is disposable. The runner does not reset any existing database, read deployment environment files into the application, change the VPS, modify Caddy/Redis, deploy, merge, or clean the working tree. Build output and local evidence are retained for review. API, database, signalling and TURN listener ports are published on `127.0.0.1`; relay media stays on the disposable Docker network.

## Repeatable real-service verification

```sh
pnpm test:classroom:real
```

This runs the PostgreSQL migration/concurrency/persistence tests against the fresh container, then launches the full API and independent authenticated browser contexts. Browser tests perform real ETRA logins and send media through LiveKit and TURN. Chromium supplies synthetic camera, microphone and screen sources through its native capture APIs. The network path, encoded media, authorization and storage are real; physical devices and the operating-system screen chooser still require manual testing.

Checks include:

- Real database locking for concurrent token issuance; revoked enrollment and persisted blocks across service instances.
- Instructor publishing and student subscribe-only permissions as reported by the actual SFU.
- Received video frames and advancing audio playback.
- Screen-sharing publication through the native capture API, including a second received video track.
- Desktop and 390px mobile viewport screenshots and horizontal-overflow checks.
- Loss of authorization-service connectivity stops viewing; restored connectivity permits fresh admission.
- Blocking, denied re-entry, unblocking, instructor/student re-entry after rotation, attendance and administrator termination.

Outputs: `database-tests.log`, `browser.log`, `api.log`, migration/build logs and `browser-results/student-{desktop,mobile}.png` in the printed run directory. Traces and HAR recording are disabled to avoid retaining tokens. Server diagnostics are redacted; no API secrets or JWTs are printed.

`--skip-build` is available for development iteration only; the normal commands rebuild to avoid stale application output.

## Endpoint and environment boundaries

Production/staging configuration remains server-side and requires `wss://`. Plain `ws://` is accepted only for loopback endpoints with an explicitly declared `NODE_ENV=development` or `test`. This exception exists for disposable local verification; it does not permit plaintext remote classroom endpoints. The runner sets the optional `API_BIND_HOST=127.0.0.1` itself.

The default-off feature flag and allowlist remain required outside this runner. Use the six classroom environment variables documented in [Phase 1 architecture](live-classroom-phase1.md); never put LiveKit API credentials into `NEXT_PUBLIC_` variables.

Local testing does not establish VPS capacity, mobile OS capture support or immediate self-hosted token revocation. Room rotation/reconciliation and their outage limitations remain documented. No existing staging/production database has been migrated by this work.

## Required classroom environment variables (names only)

- `LIVE_CLASSROOM_ENABLED`
- `LIVE_CLASSROOM_TEST_USER_IDS`
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`
- `SCHEDULER_ENABLED`

The existing platform database, authentication and other environment requirements still apply. The local runner supplies its isolated configuration automatically.

## Manual staging verification

1. Prepare a separately approved staging application and database. Review and apply the additive classroom migration through the normal staging process; configure the six variables above with a small explicit test-user allowlist. Keep the scheduler running. This delivery does not deploy or configure staging.
2. Create an ordinary bootcamp session with its assigned instructor, active enrolled student and participant membership. Confirm an unlisted user, unrelated instructor, revoked enrollment and nonparticipant cannot obtain tokens.
3. Log in through normal ETRA login in separate instructor/student browser profiles. Start from the instructor dashboard; enter as the student from the enrolled bootcamp. Confirm the existing Discord and external-session actions still work.
4. Test physical camera, microphone, speaker/output selection and screen sharing, including permission denial and cancelling the operating-system screen chooser. Confirm the student receives audio/video and has no publishing controls or SFU publish permission.
5. Repeat on physical Android/iOS devices and supported desktop browsers. Check portrait/landscape layout, audio autoplay interaction, device switching and supported capture behavior.
6. Interrupt network/API connectivity, restore it and rejoin. Block/unblock a student, revoke enrollment, cancel/end a session and end through admin controls. Confirm access checks, room rotation, attendance and participant removal. Test replay of a retained old token only in the isolated test, and observe retired-room cleanup and the documented revocation limitations.
7. Verify missing configuration fails startup, repeated issuance is throttled, room/identity overrides are rejected or ignored, and responses/browser assets/logs contain no API secret. Do not record token payloads or signalling queries.
8. End all test classrooms before disabling the feature or stopping the scheduler. Retain sanitized results and confirm no active test rooms remain.

## Production readiness checklist

- [ ] Approve the schema migration, backup/restore procedure and staged rollout with the feature disabled initially.
- [ ] Complete physical-device, browser, permission-denial, reconnect and TURN/firewall staging checks above.
- [ ] Load-test the actual VPS, concurrent rooms and screen-sharing bandwidth; set measured capacity limits. The 20-participant private cap is not a capacity guarantee.
- [ ] Accept the documented self-hosted revocation gap or implement stronger media-server admission/revocation before any use requiring immediate removal.
- [ ] Exercise scheduler/API/LiveKit outages, room-rotation races, replay cleanup and restart recovery; monitor reconciliation failures and service availability.
- [ ] Review infrastructure/proxy log redaction, secret storage/rotation, application rate limits and alerting under the intended deployment topology.
- [ ] Confirm payment, enrollment, guidance, Discord, attendance and role regressions remain green in staging.
- [ ] Obtain explicit production-release approval. No merge or deployment is performed by these commands or this delivery.
