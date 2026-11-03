# CranL video readiness

Authorized: complete and verify the existing video implementation. Preserve main and all unrelated work. No production environment changes or production migrations. Branch codex/cranl-video-readiness, base fe68c79, restored feature diff.

Acceptance: resumable direct uploads survive storage errors/restarts; queue claims/leases/retries work against isolated PostgreSQL; real HLS variants decode; secure sessions and ownership checks hold; player resume/recovery and mentor/admin journeys pass desktop/mobile browser checks; lint/typecheck/build and dependency audit pass; release and activation instructions accurately state external prerequisites.

Contracts: retain existing API request/session shapes and provider defaults. HLS bytes go directly to private S3. Separate processing and approval. Thumbnail support may add a private validated image endpoint without schema change.

Tasks:
- V1 backend reliability/security, router-hard, owns lesson-videos source/tests, regression and isolated DB checks.
- V2 player/uploader, router-hard, owns player/uploader/multipart/browser verification script, lifecycle/retry checks.
- V3 browser fixtures/progress, router-normal, owns lesson-progress E2E and media fixtures, Chromium desktop/mobile.
- V4 root integration: dependency audit fixes, CI video gates, worker deployment, version/release docs, complete validation.
- V5 independent router-reviewer after integration, turn findings into fixes and rerun affected checks.

No approval pause for routine implementation: user explicitly instructed completion. Production release remains outside this local implementation; migration workflow retains its explicit backup and approval gates.
