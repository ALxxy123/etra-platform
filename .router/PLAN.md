# ETRA Wallet — implementation after approval

Goal: implement the approved Premium wallet and financial architecture behind default-off server flags, validate isolated PostgreSQL and prepare release readiness.
Non-goals: production migrations, provider account changes, merge, push, deployment, or activation of unverified provider/legal cases.

Contracts and implementation plan: docs/wallet/architecture.md.
Repository evidence: docs/wallet/discovery.md.
Compliance limits and draft policy: docs/wallet/compliance.md.

| ID | Responsibility | Tier | Dependencies | Files | Done check |
|---|---|---|---|---|---|
| D1 | inspect stack and financial flows | scout | none | CONTEXT.md, discovery.md | evidence paths and blockers recorded |
| D2 | architecture and policy proposals | H/root | D1 | architecture.md, compliance.md | invariants, funding split, finality, refund and policy gates explicit |
| V1 | isolated 3 concepts | N/worker | identity reads | concepts/* | 3 real branded cards, local assets, RTL, balance control, responsive |
| V2 | render and inspect | root | V1 | output/playwright/* (ignored) | desktop and mobile screenshots, assets loaded, no overflow, controls checked |
| G1 | user approval | user | D2,V2 | approval recorded | selected Premium then answered yes to architecture/policies; complete |
| B1 | ledger and permissions | H/backend | G1 | student-wallet module, schema+additive SQL, constants, app module | balanced immutable journal, nonnegative/concurrent/authorization tests |
| B2 | exact funding rules | H/rules | G1 | payments/wallet-funding.ts + spec | strict integer input, rounding, cumulative refund invariants |
| B3 | settings gates | root | G1 | settings catalog/service + boundary spec | private default off, generic editor cannot bypass wallet policy approval |
| B4 | checkout and refunds | H/checkout | B1,B2 | payment modules, validator, invoice service | full funding and refund, split durable capture, existing financial regression |
| U1 | student/admin UI | N/frontend | G1,B1,B4 | wallet pages/styles, routes/nav/client/checkout | Premium responsive, real data, financial permissions, capability gates |
| Q1 | true DB/security tests | H/DB tests | B1,B4 | test/student-wallet.e2e.spec.ts | dedicated Docker PG18 only, parallel spend, immutable journal, IDOR, admin approval |
| Q2 | integrate and review | root+reviewer | B1-B4,U1,Q1 | release docs/manifests as needed | typecheck/lint/build/unit/integration/browser, findings fixed |

G1 complete. Sensitive provider/legal prerequisites remain activation gates, not overridden by design approval. Platform release requires synchronized MINOR and validation notes. No production operations.
