# ETRA Presentation Engine

## Route

Day 01 is available at `/presentation/day-01`. `apps/web/proxy.ts` explicitly lets `/presentation/*` reach the Next.js App Router while the existing prototype routes continue to use the SPA rewrite.

## Architecture

- `app/presentation/day-01/` — route metadata, stylesheet boundary, and client entry.
- `components/presentation/` — viewer, fixed slide frame, logo, controls, and reusable primitives.
- `presentation/core/` — pure navigation and scale behavior with Vitest coverage.
- `presentation/day01/slides.ts` — ordered 28-slide manifest.
- `presentation/day01/registry.tsx` — maps the manifest to slide components.
- `presentation/day01/slides/Chapter*.tsx` — focused Day 01 slide chapters.
- `styles/presentation.css` — tokens, compositions, motion, controls, and print rules.

## Editing content

Edit the relevant slide component under `presentation/day01/slides/`. Keep one primary idea per slide and prefer shortening copy over reducing type sizes.

## Adding a slide

1. Add the audience-facing title to `presentation/day01/slides.ts`.
2. Create the slide component in the appropriate chapter file using `SlideFrame`.
3. Add the component to `initialComponents` in `presentation/day01/registry.tsx` at the same position.
4. Update the expected slide count if the deck is intentionally no longer 28 slides.
5. Run the presentation tests, typecheck, lint, build, and PDF QA.

## Adding a Storyset illustration

1. Use the Amico family to preserve consistency.
2. Download through Storyset's ordinary interface and store the SVG in `public/illustrations/`.
3. Add source, direct asset URL, use, and license to `docs/ASSETS.md`.
4. Add visible Storyset attribution on the slide unless a qualifying premium license applies.

## Theme changes

Theme tokens live at the top of `styles/presentation.css`. Preserve the two ETRA brand colors, safe-area contract, contrast, and numeric-only slide chrome.

## Presentation controls

- `→` or Space: next slide.
- `←`: previous slide.
- Home / End: first / final slide.
- `F`: enter or exit fullscreen.
- `P`: hide or reveal controls.
- Esc: browser-native fullscreen exit.

Controls fade automatically after inactivity. Moving the pointer reveals them.

## PDF export

Use the print button and choose “Save as PDF.” Print CSS reveals all 28 slides, hides controls, forces final animation states, applies a 16:9 page, and creates one slide per page. Disable browser headers and footers in the print dialog when offered.

## Reusing for Day 02

Copy `app/presentation/day-01`, `presentation/day01`, and the chapter slide files into a new Day 02 namespace. Reuse `components/presentation`, `presentation/core`, and `styles/presentation.css` unchanged. Create a new manifest and registry so Day 02 content never couples to Day 01.
