# National Day 96 implementation plan

Approved design: preserve ETRA violet, add Saudi green accents, a green/violet offer ribbon, a subtle Saudi map in the hero, and seasonal treatments throughout public pages and dashboards. User confirmed an offer of up to 30% with code ET96.

Architecture: one shared seasonal flag controls the root theme attribute and seasonal content. Overrides are scoped to that attribute, preserving the existing theme when disabled. Existing mentor authoring changes are excluded.

- [x] Add shared flag, badge, decorative map and seasonal stylesheet.
- [x] Connect root layout, public announcement, landing hero and dashboard badge.
- [x] Run type checking and relevant existing tests; inspect desktop/mobile rendering.
- [x] Commit only seasonal files on codex/national-day-96.

Rollback: set NATIONAL_DAY_ENABLED to false in apps/web/prototype/theme/national-day.ts and rebuild. Original announcement, colors and layout return. Alternatively deploy main, which is unchanged.

Validation: web TypeScript passed; 26 existing shell/landing tests passed; desktop 1440px and mobile 390px checks passed for home, store and login without horizontal overflow. Authenticated dashboards were checked structurally and by type checking, not with a live session. ESLint passed for root layout; prototype files are ignored by repository configuration. Coupon validity remains server-managed; no coupon database record was changed.

