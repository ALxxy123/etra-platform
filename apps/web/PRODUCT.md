# ETRA Platform Product Truth

ETRA (إترا) is a comprehensive Arabic technical learning platform. It is not organised around a single flagship product: courses, bootcamps, workshops, mentoring, «إترا Bit» summaries, and certificates with community are six pillars presented at one level, and a learner may enter through any of them.

Supporting systems: payments, ambassadors, a blog, chat, support, and role-specific operations.

Canonical wording for all six pillars, the platform descriptor, and the one-sentence summary lives in `packages/constants/src/brand.ts` and is documented in `docs/COPY.md`. Do not restate ETRA's identity in prose — import it.

> Subscriptions are **discontinued**. Purchase is refused at `payments.controller.ts::paySubscription`, and `/pricing` and `/store/subscriptions` redirect to `/store/products`. No public copy may promise them.

## Primary Public Outcome

A first-time visitor understands what ETRA is, sees the real published catalogue across its pillars, evaluates price/duration/format (and dates and seats where the product is a live cohort), and opens or registers for a suitable programme.

## Roles

- Student: discover, buy, attend, submit, progress, and earn certificates.
- Mentor: manage assigned cohorts, sessions, students, reviews, and content.
- Ambassador: any approved account (student, mentor, or ambassador role) shares a referral link (`?ref=CODE`, last click wins for 30 days). Paid, eligible bootcamp purchases count toward a **monthly tiered commission** (tiers and minimum payout are admin settings); a month settles after the refund window, refunds void the sale, and the ambassador requests payout to a Saudi IBAN. Public copy must read tiers from `/ambassador-program`, never hard-code amounts.
- Admin: manage users, bootcamps, content, finance, operations, and settings.

## Non-Negotiable Product Rules

- Backend state is authoritative for seats, availability, refunds, payments, and access.
- Join links and recordings are visible only to authorized enrolled users.
- Public claims, testimonials, ratings, and metrics must come from real sources.
- The product is Arabic-first, RTL, Riyadh-time, responsive, and keyboard accessible.
