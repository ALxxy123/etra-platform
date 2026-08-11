# ETRA Presentation Engine — Design Specification

## Communication job

By the end of Day 01, founders and small-project owners should be able to turn an initial idea into a focused, buildable product plan because the presentation progressively connects problem, user, value, MVP, PRD, flow, and execution plan.

## Scope

- Add an isolated Next.js App Router route at `/presentation/day-01`; preserve the existing platform homepage and prototype routes.
- Deliver 28 Arabic RTL slides on a logical 1920×1080 canvas.
- Support keyboard navigation, discreet controls, fullscreen, progress, control hiding, and browser-print PDF export.
- Keep all 28 slides mounted so print mode can reveal one slide per PDF page while screen mode shows only the active slide.
- Reuse the official ETRA logo and local Thmanyah Sans font. Brand colors are `#5234B7` and `#9E59CD` with neutral dark and light surfaces only.
- Use one Storyset family for selected editorial illustrations, store assets locally, and preserve required attribution.

## Visual direction

The deck uses the brand guide's restrained purple gradient, geometric logo language, thin contour-line motif, and generous safe area. The visual rhythm is chaptered rather than random: dark hero, light explanation, light diagram, dark impact, and light workshop. Slides alternate hero typography, coded product mockups, editorial diagrams, comparisons, flows, timelines, and minimal closings; repeated dashboard-like card grids are avoided.

Typography uses Thmanyah Sans with large display sizes and short Arabic lines. English appears only for established terms such as MVP, PRD, User Flow, and Acceptance Criteria. Global chrome consists of the ETRA logo at the top-left and numeric slide number at the top-right.

## Architecture

- `app/presentation/day-01/page.tsx` is a small route wrapper.
- `components/presentation/` owns the viewer, fixed canvas, controls, logo, and reusable slide primitives.
- `presentation/core/` contains pure navigation and scaling functions so behavior is testable without a browser.
- `presentation/day01/` contains the registry and 28 focused slide components grouped into small chapter files.
- `styles/presentation.css` contains tokens, canvas layouts, animation, viewport scaling, and print rules.

The viewer computes a scale from available viewport dimensions, applies it to a fixed 1920×1080 stage, and never rearranges slide content at responsive breakpoints. Keyboard input maps ArrowLeft to previous, ArrowRight/Space to next, Home/End to bounds, F to fullscreen, and P to control visibility.

## PDF and print

The PDF button calls `window.print()`. Print CSS removes controls and surrounding canvas, forces all slides visible at final animation state, sets a 16:9 page, prevents breaks within a slide, and places exactly one slide on each page. A generated Chrome PDF is visually rendered and checked before delivery.

## Accessibility and resilience

- High contrast on both light and dark slides.
- Semantic buttons with Arabic labels and visible focus treatment.
- Reduced-motion mode disables transitions.
- Color is paired with labels, icons, line treatment, or position.
- Print mode never depends on animation state.
- No personal names, real-person photography, human portraits, fake profiles, tribal names, or emoji assets.

## Testing

- Unit tests cover navigation bounds, key mapping, numeric formatting, and scale calculations.
- Static content checks cover exactly 28 slides and prohibited chrome labels.
- Typecheck, lint, production build, and full test suite run after implementation.
- Chrome QA covers 1920×1080, 1440×900, 1366×768, fullscreen, keyboard navigation, RTL layout, and print/PDF.

