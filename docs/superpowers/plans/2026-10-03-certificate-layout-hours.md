# Certificate composition and hours implementation plan

> Use superpowers:subagent-driven-development for focused tasks and independent review.

**Goal:** Match the supplied certificate's spacious typography and consistently publish approved training hours.

**Architecture:** Recompose shared certificate HTML/PDF body, strengthen existing durationMinutes data flow and add a read-only computed duration estimate for explicit administrator approval.

**Constraints:** Preserve prior local work, artwork and frozen certificates; no commit/push/deploy; release1.25.0.

- [x] Recompose HTML/PDF, test wrapping and generate visual examples.
- [x] Require approved duration and expose the existing approved duration consistently in product/certificate flows.
- [x] Update admin hours form and public product display, test desktop/mobile.
- [x] Independently review, run affected/full verification and inspect platform/PDF previews.
- [x] Synchronize versions, release notes and final local artifacts.
