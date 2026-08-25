# ETRA Presentation Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-grade, reusable ETRA web presentation engine with 28 complete Day 01 slides and print-perfect PDF output.

**Architecture:** Add a dedicated Next.js App Router route whose client viewer keeps a fixed 1920×1080 canvas and exposes pure navigation/scaling helpers. Keep Day 01 content in a registry of focused slide components, with shared visual primitives and a route-scoped stylesheet that also owns print behavior.

**Tech Stack:** Next.js 16.2, React 19, TypeScript, CSS, Lucide React, Vitest, Chrome print/PDF.

## Global Constraints

- Work directly on `main` as explicitly requested; do not edit or stage unrelated existing changes.
- Preserve the existing platform homepage, providers, and prototype routes.
- Use official ETRA logo assets and the existing locally hosted Thmanyah Sans font.
- Arabic RTL is primary; English is limited to established technical terms.
- Exactly 28 slides; global chrome shows only numeric slide numbers.
- No people photos, AI portraits, personal names, surnames, tribal names, fake profiles, or emoji icons.
- The logical canvas is always 1920×1080 and scales proportionally without responsive reflow.
- Free Storyset assets require visible attribution and local storage.

---

### Task 1: Presentation behavior core

**Files:**
- Create: `apps/web/presentation/core/navigation.spec.ts`
- Create: `apps/web/presentation/core/navigation.ts`
- Create: `apps/web/presentation/core/scale.spec.ts`
- Create: `apps/web/presentation/core/scale.ts`

**Interfaces:**
- Produces: `getNextIndex`, `getPreviousIndex`, `getIndexForKey`, `formatSlideNumber`, and `calculatePresentationScale`.

- [ ] Write tests for key mapping, bounds, padding, and viewport scale.
- [ ] Run targeted Vitest and verify the tests fail because modules do not exist.
- [ ] Implement the pure helpers with no DOM dependency.
- [ ] Re-run targeted Vitest and verify all tests pass.

### Task 2: Viewer shell and presentation registry

**Files:**
- Create: `apps/web/app/presentation/day-01/page.tsx`
- Create: `apps/web/components/presentation/Presentation.tsx`
- Create: `apps/web/components/presentation/PresentationControls.tsx`
- Create: `apps/web/components/presentation/SlideFrame.tsx`
- Create: `apps/web/components/presentation/EtraLogo.tsx`
- Create: `apps/web/presentation/day01/slides.spec.ts`
- Create: `apps/web/presentation/day01/slides.ts`
- Create: `apps/web/styles/presentation.css`

**Interfaces:**
- Consumes: core helpers from Task 1.
- Produces: `Presentation`, `SlideFrame`, and `day01Slides` with 28 entries.

- [ ] Write a registry test that requires 28 ordered numeric slide IDs and rejects `DAY` labels.
- [ ] Run the registry test and verify it fails.
- [ ] Implement the route, viewer, scaling shell, controls, fullscreen, keyboard handling, and print button.
- [ ] Implement the registry with 28 component references.
- [ ] Re-run tests and typecheck.

### Task 3: ETRA design system and slides 01–05

**Files:**
- Create: `docs/DESIGN.md`
- Create: `apps/web/components/presentation/SlidePrimitives.tsx`
- Create: `apps/web/presentation/day01/slides/Chapter01.tsx`

- [ ] Encode brand tokens, safe area, typography, light/dark rules, contours, and motion.
- [ ] Build cover, goal, core question, idea-to-product, and the coded “مستشارك” mockup.
- [ ] Start the app, inspect slides 01–05 at full size, and correct generic or webpage-like compositions before continuing.

### Task 4: Storyset assets and slides 06–14

**Files:**
- Create: `apps/web/public/illustrations/problem-solving-amico.svg`
- Create: `apps/web/public/illustrations/project-stages-amico.svg`
- Create: `docs/ASSETS.md`
- Create: `apps/web/presentation/day01/slides/Chapter02.tsx`
- Create: `apps/web/presentation/day01/slides/Chapter03.tsx`

- [ ] Download selected Amico illustrations through the ordinary Storyset interface, recolor toward the ETRA palette, store locally, and document source/license/attribution.
- [ ] Build problem, exercise, persona, value, MVP, scope reduction, prioritization, and the ETRA MVP framework.
- [ ] Confirm no prohibited names or real-person imagery appears.

### Task 5: Slides 15–21

**Files:**
- Create: `apps/web/presentation/day01/slides/Chapter04.tsx`
- Create: `apps/web/presentation/day01/slides/Chapter05.tsx`

- [ ] Build AI advisor, prompt structure, PRD, PRD structure, animated user flow, sitemap, and data entities.
- [ ] Keep diagrams concise and legible in both screen and print states.

### Task 6: Slides 22–28 and documentation

**Files:**
- Create: `apps/web/presentation/day01/slides/Chapter06.tsx`
- Create: `apps/web/presentation/day01/slides/Chapter07.tsx`
- Create: `docs/PRESENTATION.md`
- Modify: `README.md`

- [ ] Build acceptance criteria, task timeline, 30-second pitch, achievement summary, final check, homework, and closing.
- [ ] Document local run, editing content, adding slides/assets, changing theme, fullscreen, PDF export, and cloning for Day 02.

### Task 7: Print, responsive, and final QA

**Files:**
- Modify: `apps/web/styles/presentation.css`
- Create: `artifacts/etra-day-01.pdf`

- [ ] Run targeted tests, full tests, lint, typecheck, and production build; fix all failures attributable to this work.
- [ ] Use Chrome to verify keyboard navigation, fullscreen, control hiding, RTL, and viewport scaling at 1920×1080, 1440×900, and 1366×768.
- [ ] Export a 28-page PDF, render every page, and inspect the montage plus representative pages at full size.
- [ ] Check slide count/order, logo/number visibility, no clipping, no blank pages, no controls, final animation states, and Storyset attribution.

