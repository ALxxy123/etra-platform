# Live Classroom & Meetings — Phase 2 (1.60.0)

Status: **local private testing only**. Default-off. Not deployed. See the
[release note](releases/1.60.0.md) for verification evidence and the rollout gate.

This builds on Phase 1 ([architecture](live-classroom-phase1.md),
[status](live-classroom-phase1-status.md)): the token/rotation/reconciliation core
is unchanged in principle and was extended, not rewritten.

## 1. What changed and why

| Area | Phase 1 | Phase 2 |
| --- | --- | --- |
| Room surface | `GridLayout` inside the dashboard shell | Dedicated full-viewport dark room (`/student|mentor|admin/classroom/:id`, `/meet/:id`) outside `DashboardLayout`, same session/role guard (`RoomLayout`) |
| Layouts | Grid only | Auto (screen-share first), speaker, gallery (area-maximizing grid for 2–20), screen-share stage with fit/100/150/200 % zoom + drag-pan, presenter camera PiP, hideable thumbnails, focus mode, native fullscreen with iOS/in-app fallback |
| Connection state | "متصل" from signalling only | Connecting / connected / reconnecting / degraded (poor/lost quality) / "connected but no media arriving" / disconnected / authorization lost / ended / cancelled |
| Recovery | Manual re-entry after any rotation | Bounded automatic re-admission (3 per 2 min) after room rotation or network give-up; 429/503 retried once automatically |
| Pre-join | LiveKit `PreJoin` | Custom: live preview, real mic level meter, device pickers, speaker test routed to the chosen output, precise permission/device-in-use/not-found explanations |
| Moderation | Block/unblock | + remove (kick), remote **mute only**, lower hand, chat lock, delete message, mark answered — all audited |
| Chat & Q&A | None | Server-authorized, persisted, rate-limited chat/questions/announcements + raise hand, fanned out by the server over LiveKit data (`sendData`); clients still have `canPublishData=false` |
| Admin | Bootcamp page link only | **إدارة البث والاجتماعات** (`/admin/live`) and **الاجتماعات والغرف** (`/admin/meetings`) inside the existing admin workspace |
| Meetings | None | Independent admin-created meetings with hosts, invitees, hashed invite links, lobby, optional isolated guests |
| Telemetry | None | SFU presence mirrored by the reconciler, client quality samples (30 s), audit log, retention |

## 2. Architecture

```
Browser ──HTTPS──▶ Nest API (auth, policy, DB) ──RoomService API──▶ LiveKit SFU
   │                    │  ▲                                          │
   └──── WebRTC/WSS ────┼──┼──────────── media + server data ─────────┘
                        │  └ reconciler (5 s, one pass at a time)
                        ▼
                    PostgreSQL
```

Backend module `apps/api/src/modules/live-classroom/`:

| Provider | Responsibility |
| --- | --- |
| `LivekitService` | Official `livekit-server-sdk` wrapper: scoped tokens with server-set attributes, room create/list/delete, remove, mute, `sendData`. Publish capability is a server-chosen scope (`none`/`voice`/`presenter`). |
| `LiveClassroomService` | Bootcamp classroom lifecycle on existing `LiveSession` + entitlement (`SessionAccessService`). |
| `LiveMeetingService` | Independent meeting lifecycle, seats, invite links, lobby, guests. Never touches bootcamp/enrollment data. |
| `LiveRoomActivityService` | Shared chat, hands, presence mirroring, client telemetry, audit, retention. Keyed by `(roomKind, roomRef)`. |
| `LiveReconcilerService` | Single `@Interval(5000)` for both room kinds + orphan purge; runs once at bootstrap; hourly housekeeping. |
| `LiveHealthService` | In-process health (last success, SFU API latency) and the last SFU participant snapshot used by the admin center. |
| `LiveAdminService` | Admin overview/detail; every figure labelled `sfu`, `client` or `app`. |

Frontend `apps/web/prototype/pages/live-room/` is shared by classrooms, meetings and guests through one `RoomApi` adapter (`roomApi.ts`).

### Data model (migration `20261104000200_live_rooms_meetings`, additive)

- `live_classrooms`: + `endReason`, `chatEnabled` (table itself is unreleased Phase 1).
- `live_meetings`, `live_meeting_participants` (seats), `live_meeting_invites` (sha256 of link secret only).
- `live_room_messages`, `live_room_hands`, `live_room_presence`, `live_room_audits` (shared by both kinds).

Rollback before any production use: drop the nine Phase 1/2 tables (no existing table is altered except the
unreleased `live_classrooms`). After production use: keep tables, set `LIVE_CLASSROOM_ENABLED=false`.

## 3. Security model

**Admission (both kinds):** ETRA JWT → role guard → service policy (classroom: session owner/admin or
participant with *current* enrollment; meeting: host/admin/cohost or an enterable seat) → private-test
allowlist → time window → per-identity 10 s issuance interval under a PostgreSQL advisory lock →
60 s LiveKit token for one room, server-generated identity (`etra-<uuid>` / `guest-<uuid>`), server-set
`attributes.role`, `canUpdateOwnMetadata=false`, `canPublishData=false`, `hidden=false`, explicit
`canPublishSources`. Clients never choose identity, room, role or sources.

| Role | Classroom | Meeting |
| --- | --- | --- |
| host | presenter (mic, cam, screen, screen audio) | presenter |
| moderator (admin) | presenter, **visible**, audited, announced | presenter, visible, audited |
| cohost | — | presenter, can manage |
| student / participant | **subscribe-only** | voice (mic, cam); screen only if the meeting allows it |
| guest | — | voice, lobby mandatory, no management |

**Invitations:** 32 random bytes (base64url), shown once, stored as sha256; expiry ≤ 7 days and never past
the meeting deadline; revocable; optional `maxUses` enforced atomically (`UPDATE … WHERE useCount < maxUses`);
≤ 10 active links per meeting; one generic error for unknown/expired/revoked/exhausted links. A link grants at
most a participant seat or a lobby request — never host/admin rights, even if forwarded. Links die when the
meeting ends.

**Guests (off unless `LIVE_MEETING_GUESTS_ENABLED=true` *and* the meeting *and* the link allow it):**
public endpoints limited to the guest surface (`/live-meetings/guest/*`), 5 joins/min/IP, ≤ 30 pending,
display name sanitized (control/bidi characters stripped, 2–40 chars), one-time guest key in
`sessionStorage` sent as `x-etra-meeting-guest` and stored only as sha256. Guests never see seats, emails,
bootcamps, enrollments, payments or guidance data; the room name is withheld until admitted.

**Revocation (self-hosted LiveKit limitation, unchanged and still true):** removing a participant or
deleting a room does **not** invalidate an already-issued JWT. Blocking therefore *rotates* the room
(new random name; old name retired); the reconciler re-checks every identity that ever received a token
(account status, allowlist, enrollment/seat, role) and the SFU's reported permissions every 5 s and rotates
on any mismatch; replayed tokens that recreate a retired room are purged. Windows that remain:
up to ~5 s (+ SFU API latency) for an already-connected malicious client; longer if the API, database
or SFU API is unavailable (new admissions then fail closed after 15 s). "Remove" is a kick, not a security
control — the person may re-enter unless blocked. Remote **unmute** is never offered.

**Other controls:** chat is server-authorized and rate-limited (≤ 1 per 1.5 s, ≤ 20/min/author, 500 chars),
rendered as text (React escaping; no HTML/markdown); data packets from participants are ignored by the
client; all moderation/lifecycle actions are written to `live_room_audits` without tokens or link
secrets; SDK errors are never logged; `/meet/` is `Disallow`ed in robots.txt.

## 4. Monitoring (admin)

Sources are labelled in the UI and API:

- **sfu** — `listRooms`/`listParticipants` from the last reconcile pass (≤ 5 s old): participants, tracks,
  mute state, resolution, permissions, admin presence.
- **client** — browser-reported every 30 s: connection quality, packet loss %, jitter, RTT (publishers),
  reconnect count. Self-reported; never presented as server truth.
- **app** — API→SFU RoomService latency, reconciler success/failures, room/attendance history, audit.

Not available (and not estimated): SFU CPU, memory, bandwidth, TURN usage. Those need Prometheus or host
metrics on the VPS (LiveKit exposes `prometheus_port`); wiring that requires VPS access and is out of scope.

Alerts (computed, displayed, no external paging): reconciler/SFU unhealthy, host absent > 5 min,
poor/lost client quality, ≥ 3 re-joins in 15 min, ≥ 90 % of capacity.

Polling budget: admin overview 10 s while visible (paused when hidden); room clients 5 s waiting /
15 s connected / 30 s hidden; meeting hosts 6 s for the lobby. No per-participant SFU calls per request:
admin pages read the reconciler's snapshot.

## 5. Media configuration

`roomMedia.ts` (livekit-client 2.23): adaptiveStream + dynacast; Opus 48 kbps mono with DTX + RED;
browser echo cancellation, noise suppression, AGC (voice isolation requested where supported — not a
separate noise-cancellation product); camera 720p with 180p/360p simulcast; screen share 1080p@15 fps
≈ 2.5 Mbps, `contentHint: detail`, `degradationPreference: maintain-resolution`, **no** screen-share
simulcast layer (a 720p@5 fps layer was tried and removed after the real run showed viewers being served
5 fps on a normal stage); screen-share audio only when chosen (Chrome/Edge); device unplug falls back to the
default device; remote mute is announced to the muted person.

> **Superseded in 1.66.0** by [live-classroom-media-quality.md](live-classroom-media-quality.md). The
> 960×540 screen-share figure below came from a hidden half-resolution layer the SDK adds by default.
> Text mode now publishes a single full layer. There are also audio profiles, camera ladders, share
> modes and viewer receive modes.

## 6. Limits and configuration

For the staff access update and exact configuration, see [Staff access (1.61.0)](live-classroom-staff-access.md). Default behavior remains allowlist-based. Staff mode permits mentors to create meetings only with themselves as host; administrative lists, account search and monitoring remain ADMIN-only.

| Variable | Default | Notes |
| --- | --- | --- |
| `LIVE_CLASSROOM_ENABLED` | `false` | Master switch (classrooms + meetings). Requires `SCHEDULER_ENABLED`. |
| `LIVE_CLASSROOM_ACCESS_MODE` | `allowlist` | `staff` bypasses the UUID gate only for authenticated ACTIVE ADMIN/MENTOR users. |
| `LIVE_CLASSROOM_TEST_USER_IDS` | empty | Required in allowlist mode; optional in staff mode. Since 1.87.5 students enter an `ETRA_LIVE` bootcamp classroom by participation and current enrollment alone; the UUID list still gates students for meetings and other sessions. |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | — | Server-only. Never `NEXT_PUBLIC_`. |
| `LIVE_MEETING_GUESTS_ENABLED` | `false` | Platform opt-in for guest links. |
| `LIVE_CLASSROOM_MAX_PARTICIPANTS` | 20 | Per classroom (SFU `maxParticipants`). |
| `LIVE_MEETING_MAX_PARTICIPANTS` | 12 | Per meeting. |
| `LIVE_MAX_CONCURRENT_ROOMS` | 4 | Across both kinds, under a global advisory lock. |
| `LIVE_ROOM_RETENTION_DAYS` | 30 | Chat; presence ≥ 90 days; audit 365 days. |

These are conservative ceilings for an **unmeasured** 2 vCPU / 4 GB VPS, not capacity claims.

## 7. Measured performance (local Docker only — not the VPS)

Environment: Windows 11 host, Docker Desktop Linux engine (16 vCPU, 16 GB visible to Docker), pinned
LiveKit 1.13.11 image (`livekit-server@sha256:25cd902d…`), loopback + TURN/TCP, synthetic media.
Container CPU is % of one core, sampled every 2 s with `docker stats` (`scripts/live-classroom-private.mjs --load`,
official `livekit-cli@sha256:cb460d18…` `load-test`, 40 s, high-resolution simulcast publishers).

| Scenario | Subscribed tracks | Total forwarded | Packet loss | SFU CPU median / p90 / max | SFU memory max |
| --- | --- | --- | --- | --- | --- |
| 1 publisher → 10 subscribers | 10/10 | 13.0 Mbps | 0 % | 2.8 / 3.4 / 5.0 % | 39 MiB |
| 1 publisher → 20 subscribers | 20/20 | 26.1 Mbps | 0 % | 7.2 / 9.9 / 12.7 % | 68 MiB |
| 2 publishers → 20 subscribers | 40/40 | 35.2 Mbps | 0 % | 10.4 / 15.6 / 15.9 % | 87 MiB |

Real-browser media (Chromium, real WebRTC through the SFU, inbound stats over 6–8 s):

| Stream | Received | Rate |
| --- | --- | --- |
| Instructor camera on the main stage | 1280×720 @ 20 fps | ≈ 662 kbps, 0 loss |
| Screen share on a ~880 px stage | 960×540 @ 15 fps (source 1280×720) | ≈ 275 kbps, 0 loss |
| Presenter camera PiP during sharing | 320×180 @ 20 fps (lowest simulcast layer) | ≈ 139 kbps |
| Recovery after `setOffline(false)` | connected again in 216 ms | — |

A first measurement found viewers receiving the screen share at **5 fps** from a 720p@5 simulcast layer; that
layer was removed and the 15 fps result above was re-measured.

Interpretation: the SFU forwards (it does not transcode), so CPU grew roughly linearly with forwarded
tracks and stayed far below one core here. **Bandwidth is the first expected limit on a VPS**: a 20-viewer
classroom with camera + screen share needs on the order of 20 × (1.3–2.5 Mbps camera + up to 2.5 Mbps screen)
egress ≈ 50–100 Mbps. These numbers do **not** establish the 2 vCPU / 4 GB VPS capacity, its NIC/bandwidth
plan, TURN relay cost (relayed users double server bandwidth) or real-network loss. The defaults
(20 per classroom, 12 per meeting, 4 concurrent rooms) stay until the same `--load` scenarios are run against
staging with production-equivalent hardware and network.

## 8. Larger audiences and recording (not implemented)

- Beyond a few dozen viewers per room, or for public webinars, use a broadcast path: LiveKit Egress →
  HLS → CDN (the platform already serves HLS lesson video via Bunny/CranL). The SFU then serves only
  presenters; viewers scale on the CDN.
- Recording readiness: Egress must run on separate capacity (it is CPU-heavy), write to object storage,
  require explicit host consent and a visible "recording" indicator, and expose signed playback links with
  retention. None of this is enabled; there is no recording code path in this release.

## 9. Remaining risks

1. Production SFU version, real VPS capacity, TURN behaviour on real mobile networks: **unverified**.
2. Self-hosted JWT revocation window (§3).
3. Admin snapshot is per API instance; with several instances each shows its own last pass.
4. Physical devices, iOS Safari/Android Chrome on real hardware, OS screen picker: manual tests pending.
5. No server-side metrics for the SFU host; no paging/alert delivery.
