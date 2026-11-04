# Live Classroom SDK compatibility audit

Verified on 2026-11-04 for platform 1.59.1. This is an audit of the installed packages and `pnpm-lock.yaml`, not an assumption based on the caret ranges in package manifests. No dependency upgrades, overrides or lockfile changes were required for this audit.

## Installed versions and requirements

| Package/runtime | Resolved version | Requirement and finding |
| --- | --- | --- |
| `@livekit/components-react` | 2.9.24 | Node >=18, React/React DOM >=18, `livekit-client ^2.20.1`, `tslib ^2.6.2`: satisfied. |
| `@livekit/components-core` | 0.12.15 | Components' transitive dependency; resolves the same client 2.23.0 and `tslib` 2.8.1. |
| `@livekit/components-styles` | 1.2.0 | Node >=18; installed alongside React components and client as required by the official installation guide. |
| `livekit-client` | 2.23.0 | Required `@types/dom-mediacapture-record ^1` resolves to 1.0.22. |
| `livekit-server-sdk` | 2.19.2 | Node >=19; exports both ESM and CommonJS, compatible with the API's Node16 module resolution and compiled CommonJS runtime. |
| React / React DOM | 19.3.1 / 19.3.1 | Both satisfy the installed LiveKit component peer ranges. React DOM's React peer is also satisfied. |
| Next.js | 16.4.2 | Node >=20.9.0 and React/React DOM ^19.0.0 are satisfied. Classroom renders within the existing client-only `PrototypeEntry` boundary (`ssr: false`). |
| NestJS core | 11.1.28 | Node >=20. LiveKit server SDK has no NestJS peer coupling; the existing injectable service wraps it. |
| TypeScript | 6.0.3 | Existing API and web typechecks pass with the installed declarations. Both apps retain their existing `skipLibCheck` setting; this checks application call sites, not every internal third-party declaration. |
| Node | Repository >=22; verification runtime 24.14.1 | Both meet the package engine floors above. Node 22 was not separately executed in this audit. |

The component package's Krisp noise-filter peer is optional and unused in Phase 1. No Krisp installation or Cloud-only noise-filter service is required.

The browser client uses `@livekit/protocol` 1.52.1 and the server SDK uses 1.51.0. They are separately resolved SDK internals, with no shared protocol objects crossing the ETRA API boundary. No forced deduplication was introduced. Runtime interoperability was verified against the local server described below; differing package version numbers alone do not establish compatibility with every server version.

## Official documentation and API checks

Documentation was fetched through Context7 and the official LiveKit Docs MCP, with generated JavaScript API references checked directly. Installed package metadata and declarations establish the exact version-specific requirements.

- [React installation](https://docs.livekit.io/reference/components/react/installation/) requires the components, styles and client packages used here. [LiveKitRoom](https://docs.livekit.io/reference/components/react/component/livekitroom/) supplies the room context, [PreJoin](https://docs.livekit.io/reference/components/react/component/prejoin/) handles device preview, and [MediaDeviceMenu](https://docs.livekit.io/reference/components/react/component/mediadevicemenu/) supports device selection. These are the actual imported components.
- [Server AccessToken reference](https://docs.livekit.io/reference/server-sdk-js/classes/AccessToken.html), showing SDK 2.19.2 at audit time, matches `AccessToken`, `roomConfig`, `addGrant` and asynchronous `toJwt()`. Installed declarations and runtime exports also confirm `RoomConfiguration`, `TrackSource` and `RoomServiceClient` are exported by `livekit-server-sdk`; a separate direct protocol dependency is unnecessary.
- [ClientOptions reference](https://docs.livekit.io/reference/server-sdk-js/types/ClientOptions.html) defines request timeout in seconds, matching the five-second RoomService timeout. Token numeric TTL is interpreted as seconds in the installed SDK, matching the 60-second join token and its expiry tests.
- [Tokens and grants](https://docs.livekit.io/frontends/reference/tokens-grants/) supports room-scoped subscription-only grants and restricted publishing sources. Its self-hosted revocation limitations remain applicable: expiry affects initial admission, and participant removal does not invalidate an existing self-hosted token. The MVP retains application authorization, room rotation and reconciliation rather than assuming Cloud revocation semantics.
- Official release notes confirm the installed releases: [client SDK](https://github.com/livekit/client-sdk-js/releases), [React components](https://github.com/livekit/components-js/releases), and [server SDK](https://github.com/livekit/node-sdks/releases). The current SDK's audio cleanup and reconnect behavior was exercised through normal room disconnect/rejoin; no internal audio-context or custom reconnect implementation was added.

## Validation and limits

Fresh checks during this audit:

- `pnpm --filter @etra/api typecheck`: passed.
- `pnpm --filter @etra/web typecheck`: passed.
- Focused classroom API, media/UI and client-library tests: **53 passed across six files**.
- Resolved dependency inspection confirmed a single LiveKit browser client 2.23.0 in the component/core path and matching React 19.3.1 peers. Runtime CommonJS import confirmed all four server exports used by the integration.

The preceding functional-MVP run with these same versions successfully built the full application, passed three real PostgreSQL tests, and exercised actual WebRTC camera/audio/screen tracks, SFU permissions, mobile layout, network recovery, room rotation, block/unblock and admin termination against disposable **LiveKit 1.13.11** plus TURN. Capture sources were synthetic; transport and services were real. Build and real-service runs were not repeated for this documentation-only audit.

The deployed VPS image/version was not inspected or contacted. Compatibility with that exact deployment, physical devices, browser-specific output selection and OS screen capture still requires the approved [manual staging checks](live-classroom-private-mvp.md#manual-staging-verification). No production compatibility guarantee or capacity claim follows from peer ranges alone. Dependencies remain reproducible through the existing lockfile; use a frozen-lockfile install and repeat these checks after SDK upgrades.
