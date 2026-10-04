# Certificate claim implementation plan

> Use superpowers:subagent-driven-development for focused implementation and independent review.

**Goal:** Let students confirm their printed name and claim a certificate once recorded completion or mentor-reviewed live graduation is verified.

**Architecture:** Extend enrollment and submission metadata; reuse central eligibility and issuance transaction; expose student claim/readiness APIs and mentor project decisions. Keep certificate rendering unchanged.

**Constraints:** Keep prior local changes; no commits, GitHub push or deployment; release 1.24.0 synchronized; preserve artwork and issued snapshots.

- [x] Implement backend name/claim/readiness, pending manual delivery and explicit project graduation, with migrations and regression tests.
- [x] Implement student eligibility/name confirmation and mentor pass/revision UI, with accessible desktop/mobile journeys.
- [x] Independently review safeguards and correct findings.
- [x] Run affected/full tests, genuine DB integration, typechecks/lint/build, and generate local platform screenshots.
- [x] Synchronize versions and document final validation and operational requirements.
