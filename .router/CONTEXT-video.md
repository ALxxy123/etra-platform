# CranL video readiness context

## Scope and state
- Root: `C:/Users/Gamer/Desktop/etra-platform`; shell PowerShell.
- Active branch: `codex/cranl-video-readiness`, based on main `fe68c79` (1.56.1).
- Parent restored feature/cranl-video-pipeline's 56-file delta as working-tree changes.
- Restored manifests currently say 1.57.0; synchronize root/web/api and write release notes for final release.
- Other agents share files. Preserve all changes outside assigned ownership.
- Graphify is mandatory before broad searches. Existing graph was queried; parent started `graphify . --update --code-only` because semantic update lacks an API key.

## Stack
- Node >=22, pnpm 10.33.2 workspace, TypeScript ^6.0.3, Vitest ^5.0.5, Playwright 1.64.1.
- Web: Next ~16.4.2, React ^19.3.1, React Router 7.18.4, hls.js 1.7.3 (lazy import).
- API: NestJS ^11.1.28, Prisma/client ^7.10.1, pg ^8.23.1, AWS S3 SDK ^3.1155.0.
- PostgreSQL 18 in CI; FFmpeg/FFprobe installed locally (prior session FFmpeg 8.1.2).
- Web agent rule: read relevant installed Next docs before changing Next-specific code; prototype React components are client application code.

## Relevant map
- `apps/api/src/modules/lesson-videos/upload/`: multipart service, part plan, container sniff.
- `.../storage/`: S3 store interface, CranL implementation, filesystem test implementation.
- `.../processing/`: job queue, leases/retry, FFmpeg wrapper, rendition ladder, transcode and worker.
- `.../playback/`: session authorization, HMAC token, protected playlist rewrite/controller.
- `.../admin/lesson-video-admin.service.ts`: list, statistics, readiness.
- `.../lesson-videos.service.ts`: legacy Bunny plus per-upload-provider dispatch/moderation.
- `apps/api/src/modules/courses/course-access.service.ts`: lesson enrollment/access checks.
- `apps/api/src/config/security-headers.ts`, `env.validation.ts`: CSP and config.
- `apps/api/src/video-worker.ts`, `Dockerfile.video-worker` (repo root): separate worker entry/build; build context must be the repo root.
- `apps/api/prisma/schema.prisma`, migration `20261103000000_lesson_video_pipeline`.
- `apps/web/prototype/components/EtraVideoPlayer/`: new protected HLS/MP4 player.
- `.../components/LessonVideoUploader/`: legacy TUS + CranL uploader, subtitles/review preview.
- `.../lib/multipartUpload.ts`, `.spec.ts`: resumable browser transport engine.
- `.../pages/learnScreens.tsx`: selects approved CranL/Bunny/YouTube/file playback and watch tracking.
- `.../pages/adminLessonVideos.tsx`, `mentorAuthoring.tsx`: admin/mentor experience.
- `apps/web/e2e/lesson-progress.e2e.ts`: existing failing direct-video test uses nonexistent `video.example` host.
- `scripts/verify-video-player.mjs`: actual HLS output + mocked API/bucket; Edge/Chrome at 390/768/1440.
- `docs/operations/lesson-video-pipeline.md`, `docs/releases/1.57.0.md`: restored documentation.

## Exact verification commands (root unless stated)
```powershell
pnpm install --frozen-lockfile
pnpm -r --filter "./packages/*" build
pnpm --filter @etra/api db:generate
pnpm exec vitest run apps/api/src/modules/lesson-videos apps/web/prototype/lib/multipartUpload.spec.ts
pnpm exec vitest run apps/web/prototype/lib/lessonWatch.spec.ts apps/web/prototype/lib/elementFullscreen.spec.ts apps/web/prototype/components/YouTubeVideo/YouTubeVideo.spec.ts apps/web/prototype/components/LessonVideoUploader/LessonVideoUploader.spec.ts packages/validators/src/__tests__/lesson-video-url.spec.ts
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright test lesson-progress --workers=2
pnpm test:browser
pnpm audit --prod --audit-level=moderate
node --test scripts/ai-support-sandbox.test.mjs scripts/ai-support-sandbox-eval.test.mjs
```
- `pnpm build:web` exports `apps/web/out`; browser config starts `node scripts/serve-web-out.mjs` on 4173.
- Dedicated player verification: start static server with `WEB_OUT_PORT=4199`; set `VIDEO_TEST_URL=http://127.0.0.1:4199`; run `node scripts/verify-video-player.mjs`.
- Worker: `pnpm --filter @etra/api build`; `node apps/api/dist/video-worker.js` (only isolated configured environment).
- Real S3 verification after owner's credentials: `node apps/api/scripts/video-storage-check.mjs` (do not supply secrets in chat/logs).

## Database tests and local isolation
- `processing/video-queue.db.spec.ts` requires `VIDEO_DB_TEST_URL` pointing at a migrated dedicated test DB.
- This suite creates randomized data and cleans it afterward; does NOT rebuild schema. It tests real queue locks, expiry, quota, full transcode/moderation/playback journey.
- Run: `$env:VIDEO_DB_TEST_URL='<isolated test URL>'; pnpm exec vitest run apps/api/src/modules/lesson-videos/processing/video-queue.db.spec.ts`.
- `transcode.integration.spec.ts` generates actual media and uses FsVideoStore; skipped if FFmpeg/FFprobe unavailable.
- Existing full HTTP API E2E uses `TEST_DATABASE_URL`; `apps/api/test/e2e-setup.ts` DROPS/RECREATES public schema then deploys migrations. NEVER point at production or a shared dev DB.
- CI sets `REQUIRE_E2E_DATABASE=1` to reject accidental skips; tests run serially across files.
- `apps/api/prisma.config.ts` reads MIGRATE_DATABASE_URL before DATABASE_URL; blank env values fall back. Explicitly isolate both for test migration commands.
- Existing local PostgreSQL data directory found at `C:/tmp/etra-guidance-launch-pg`; do not assume safe to modify/reuse. No server credentials read.

## Conventions and example
- API failures are Nest exceptions with clear Arabic user messages; role guards at controller and ownership/access checks in service.
- Example to follow: `upload/cranl-uploads.service.ts` for ownership checks, storage error mapping, structured `videoEvent` logs.
- Use store abstraction for mock/local tests; keep large upload/video bytes outside API.
- Separate processing state from moderation; provider persisted per upload; `VIDEO_STORAGE_PROVIDER` defaults to Bunny.
- No secrets or signed URLs in logs; no automatic production changes.

## Confirmed gaps and risks
- `CranlUploadsService.complete` lines ~287/~311: saves UPLOADED, then verifies; retries return early unless UPLOADING. Crash/storage failure after state save strands the upload. Parent reproduced by executing transpiled method: UPLOADED returned with zero storage calls/writes.
- Queue claims only QUEUED or expired PROCESSING, never UPLOADED; cleanup eventually rejects stale UPLOADED.
- Review did not find mentor thumbnail-edit UI (automatic generation exists); title/description edits exist at lesson level.
- Main CI run 41702165871 (feature merge): real DB E2E success; browser failure on lesson-progress; build-and-test halted at dependency audit.
- Audit reported 6 vulnerabilities (1 high, 4 moderate, 1 low), including follow-redirects and minimatch; validate current resolution before changing.
- Prior main-only checks: 68 targeted tests passed; 2 Bunny browser tests passed; 2 direct-file progress browser tests failed. These do not validate restored feature.
- Feature was merged as PR #66 then reverted (`d6a1eed`) after schema migration was not applied and startup guard caused 502. Current work must not repeat this.
- CranL bucket/CORS/presign and worker CPU/RAM not yet verified; real iPhone Safari test not established.

## Production gate and external services
- Services: private CranL S3, legacy Bunny, existing R2 attachments, PostgreSQL; FFmpeg worker separate from API; queue is PostgreSQL (no new Redis).
- Owner supplies CranL credentials; do not ask in chat, change production env, or enable provider/worker/cron prematurely.
- `.github/workflows/migrate-production.yml` is manual, production environment approval, fresh backup reference, matching release, exact `MIGRATE PRODUCTION` confirmation.
- Migration must precede merge/deploy (expand-first); CranL auto-deploys main. Do not merge/push to main until concrete review and existing authorization/gates satisfied.
- Rollback provider to Bunny preserves existing CranL playback only with new code; reverting code loses playback of lessons bound to CranL.
