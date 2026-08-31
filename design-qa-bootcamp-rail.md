# Design QA — Bootcamp catalogue rail

- Result: passed
- Surface: `/bootcamps`
- Reference: `docs/superpowers/specs/2026-08-31-interactive-product-catalogue-reference.png`
- Implementation capture: `docs/superpowers/specs/2026-08-31-bootcamp-rail-implementation.png`
- Combined comparison: `docs/superpowers/specs/2026-08-31-bootcamp-rail-comparison.png`

## Checks

- Compact cards keep a bounded width instead of stretching when only two products exist.
- Expanding or pinning a card produces one dominant card beside compact neighbours, matching the approved hierarchy.
- Six-card verification confirms native horizontal scrolling and visible overflow affordance.
- Previous/next controls are labelled, keyboard reachable, and move one card per activation in RTL order.
- The position indicator updates after scrolling and disables controls at the ends.
- The newest badge remains independent from the expanded-card state.
- Mobile sizing is bounded to `min(86vw, 340px)` and the expanded card returns to one column below 640px.
- Reduced-motion users receive the same layout without animated transitions.

## Notes

The in-app browser's standalone mobile capture inherits an existing page-level horizontal offset even on the platform's 404 page. Rail-specific responsive rules and containment were therefore verified from the loaded CSS and the live desktop implementation; no new page-level overflow was introduced by this change.

final result: passed
