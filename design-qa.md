# ETRA Editorial Platform — Design QA

## Comparison target

- Source visual truth: `docs/superpowers/specs/assets/2026-08-23-etra-editorial-platform-approved.png`
- Source pixels: 775 × 2029, normalized to the same 720 px comparison-column width.
- Implementation URL: `http://localhost:3000/`
- Primary implementation capture: `tmp/design-qa/final-home-1440x1024-v2.png`
- Implementation pixels / CSS viewport: 1440 × 1024 at device scale 1.
- Combined comparison: `tmp/design-qa/final-hero-comparison.png` (1440 × 604).
- State: anonymous visitor, published sample catalogue, Arabic RTL, light editorial theme.

## Full-view evidence

- The combined comparison confirms the same high-level hierarchy: dark announcement strip, restrained public navigation, ETRA introduction before catalogue content, split hero with technical still life, clear primary/secondary actions, numbered learning principles, and the next programme heading visible at the desktop fold.
- The implementation intentionally uses a more editorial split-screen interpretation of the approved target while preserving its content hierarchy, violet/ink/paper palette, compact rules, and no-human imagery direction.

## Focused evidence

- Homepage desktop fold: `tmp/design-qa/final-home-1440x1024-v2.png`
- Homepage mobile: `tmp/design-qa/final-home-390x844.png`
- Bootcamp catalogue desktop: `tmp/design-qa/final-bootcamps-1440x1024-v2.png`
- Odd final catalogue card: `tmp/design-qa/final-bootcamps-odd-card.png`
- Bootcamp detail desktop: `tmp/design-qa/final-bootcamp-detail-1440x1024.png`
- Bootcamp catalogue mobile: `tmp/design-qa/final-bootcamps-390x844-v2.png`
- Bootcamp detail mobile: `tmp/design-qa/final-detail-390x844.png`

## Required fidelity surfaces

- Fonts and typography: self-hosted Thmanyah Sans weights render correctly; Arabic display hierarchy, compact optical weight, wrapping, and RTL alignment are consistent across desktop and mobile.
- Spacing and layout rhythm: the desktop introduction is compact enough to reveal the programme section at 1440 × 1024; detail pricing and CTA sit beside the programme introduction; mobile stacks without horizontal overflow.
- Colors and tokens: paper, bright paper, ink, muted ink, violet, rules, and small radii consistently use the approved public tokens.
- Image quality and asset fidelity: all public programme images are local 1200 × 900 WebP still lifes with documented provenance. Visual inspection confirms no people, faces, bodies, hands, silhouettes, avatars, or human reflections.
- Copy and content: ETRA is introduced before the camps; section order, programme facts, loading/error/empty states, and registration language remain grounded in backend fields without invented ratings, testimonials, or trust metrics.

## Interaction and runtime evidence

- Tested desktop navigation and catalogue/detail routes.
- Tested mobile navigation open/close, catalogue stacking, detail CTA placement, retryable error state, and true not-found state.
- Verified 390 × 844 pages report equal document client width and scroll width (380 px in the browser viewport), with no horizontal overflow.
- Checked browser console warning/error logs: none.
- Automated verification: 303 tests passed; 106 database-dependent e2e tests skipped because `TEST_DATABASE_URL` is not configured. Lint, typecheck, production build, and `git diff --check` passed.

## Comparison history

1. Initial comparison found P1/P2 issues: the desktop first fold hid the programme heading, the padded logo asset made the wordmark illegible, the detail CTA appeared below the cover, the odd last catalogue card left an empty half-grid, catalogue imagery repeated, and catalogue/detail mobile evidence was missing.
2. Fixes: switched to the tightly cropped official wordmark; compacted the desktop hero; moved price/status/CTA beside the detail introduction; made the odd last card full width; added four category-specific no-human still lifes; captured 390 × 844 catalogue and detail states.
3. Post-fix evidence: all focused captures above plus `tmp/design-qa/final-hero-comparison.png`. Independent final design review reported no remaining P0, P1, or P2 blocker.

## Findings

- No actionable P0, P1, or P2 findings remain.

## Open questions

- None for visual handoff. Production catalogue content will come from the configured backend.

## Implementation checklist

- [x] Desktop fold and hierarchy
- [x] Official wordmark legibility
- [x] Above-cover registration decision
- [x] Intentional odd-card layout
- [x] Category-specific no-human imagery
- [x] Mobile catalogue and detail QA
- [x] Console, tests, lint, typecheck, and production build

final result: passed

---

# Diagonal Discount Price — Design QA

## Comparison target

- Source visual truth: `artifacts/discount-price-qa/source-target.png` (durable copy of the supplied reference).
- Source pixels: 62 × 46 at its supplied density; no resampling was used for the focused comparison.
- Browser-rendered implementation captures: `artifacts/discount-price-qa/implementation-desktop-full.png` and `artifacts/discount-price-qa/implementation-mobile-full.png`.
- Implementation pixels / CSS viewport: 1280 × 720 desktop and 390 × 844 mobile at device scale 1.
- Combined focused comparison: `artifacts/discount-price-qa/comparison.png` (326 × 67).
- State: old price 249 Saudi riyals, `struck` enabled, zero fraction digits, light background.

## Full-view evidence

- Both browser captures center the real shared `SaudiRiyalAmount` component in a temporary Next.js verification surface using the platform's own typography, symbol asset, and compiled CSS.
- Desktop and mobile captures show the amount without clipping, wrapping, or responsive drift.

## Focused evidence

- The combined comparison places the supplied source and final browser-rendered implementation in one image.
- The final browser state reports visual text `249`, computed color `rgb(134, 139, 164)`, regular weight `400`, and a computed −8° transform matrix on the 1.5 px strike.
- A focused region is necessary because the supplied reference is a 62 × 46 crop; full-page comparison would make the price illegible.

## Required fidelity surfaces

- Fonts and typography: the old price uses the platform font at regular weight and western digits exactly as the source; the hidden accessible text remains Arabic.
- Spacing and layout rhythm: the inline amount and official symbol remain one unbroken unit at both viewports.
- Colors and visual tokens: the sampled dominant source color is RGB 134/139/164 and the final computed foreground and strike color is the same.
- Image quality and asset fidelity: the existing official Saudi-riyal symbol asset remains mask-backed; no substitute glyph or handcrafted icon was introduced.
- Copy and content: visible old-price content is `249`; assistive technology receives «السعر قبل الخصم ٢٤٩ ريال سعودي».

## Interaction and runtime evidence

- The component has no interactive control; primary interaction testing is not applicable.
- Browser warning/error log after the final desktop and mobile renders: none.
- The temporary verification route was removed after capture and is not part of the delivered platform.

## Comparison history

1. Initial pass found a P2 color mismatch: the theme token resolved much darker than the blue-gray source.
2. The color was sampled from the supplied image and fixed to `#868ba4`; the follow-up computed style matched RGB 134/139/164.
3. The first combined comparison then exposed a P1 numeral mismatch: the implementation rendered `٢٤٩` while the source rendered `249`.
4. The struck visual branch was changed to western digits while retaining Arabic screen-reader text. The final combined comparison shows no remaining P0, P1, or P2 mismatch.

## Findings

- No actionable P0, P1, or P2 findings remain.

## Implementation checklist

- [x] Western `249` visual digits
- [x] Official Saudi-riyal symbol
- [x] Sampled blue-gray foreground and strike
- [x] Thin upward diagonal line
- [x] Desktop and 390 × 844 mobile capture
- [x] Arabic assistive copy retained
- [x] Browser console checked

final result: passed
