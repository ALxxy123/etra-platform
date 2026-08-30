# Interactive Product Catalogue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the public course and bootcamp catalogues so every card starts compact, the newest published item alone receives a `جديد` badge, and visitors can preview or pin one card in a polished expanded state.

**Architecture:** Keep filtering and product truth in the two existing page components. Add one pure catalogue module for newest-item selection and interaction state transitions, then a small React hook for DOM events and visibility reconciliation. `CourseCard` and `CampCard` remain semantic articles and receive explicit state/handler props; their existing links, prices, availability copy, and backend-driven media remain authoritative.

**Tech Stack:** React 19, TypeScript 5.7, React Router 7, CSS Modules-by-convention/global component CSS, Vitest 3, React DOM server rendering, NestJS/Prisma public course responses.

## Global Constraints

- Scope is the public product store and public bootcamp listing; detail, checkout, and admin screens do not change.
- Preserve ETRA typography and tokens: Thmanyah, `#5234B7`, `#9E59CD`, warm paper, dark ink, thin rules, 12–16px radii, and nearly no shadow.
- Do not add ratings, student counts, certificates, promises, invented fallback copy, glassmorphism, nested cards, or new gradients.
- All cards start equal and compact: three columns on wide screens, two on tablets, one on mobile.
- Hover/focus preview lasts only while the card is targeted and must not reflow the grid; pinning spans two columns on desktop.
- Clicking another card transfers the pin; clicking outside or pressing `Escape` clears it; links and buttons never toggle it.
- On touch/mobile, the first non-interactive tap pins the card and the explicit CTA opens details.
- Exactly one item may receive `جديد`, chosen from the original published collection before filters by valid `createdAt`, with `id` as a deterministic tie-breaker.
- Missing/invalid dates produce no badge when every item is invalid. Filtering must never relabel an older visible item.
- Respect keyboard navigation, visible focus, `aria-expanded`, `aria-controls`, and `prefers-reduced-motion`.
- The approved visual reference is `docs/superpowers/specs/2026-08-31-interactive-product-catalogue-reference.png` and the specification is `docs/superpowers/specs/2026-08-31-interactive-product-catalogue-design.md`.

## File Structure

- Create `apps/web/prototype/lib/productCatalogue.ts`: pure newest-item selection, interaction reducer, and interactive-target guard.
- Create `apps/web/prototype/lib/productCatalogue.spec.ts`: unit contract for dates, tie-breaking, preview/pin transitions, filtering reconciliation, and interactive descendants.
- Create `apps/web/prototype/lib/useInteractiveCatalogue.ts`: document-level outside/Escape handling, preview/pin actions, and visible-item reconciliation.
- Modify `apps/web/prototype/fixtures/common.ts`: expose `createdAt` on `PrototypeCourse`.
- Modify `apps/web/prototype/lib/backendData.ts`: type and map `createdAt` from the already-public API response.
- Modify `apps/web/prototype/lib/backendData.spec.ts`: prove the timestamp is preserved and invalid absence stays absent.
- Modify `apps/web/prototype/lib/bootcamps.ts`: type `course.createdAt` from the public bootcamp response.
- Modify `apps/api/src/modules/courses/bootcamps.service.spec.ts`: prove public bootcamp output retains `createdAt` while private fields remain stripped.
- Modify `apps/web/prototype/components/CourseCard/CourseCard.tsx` and `.css`: compact/expanded/new states, semantic expand control, stable layout, and motion rules.
- Create `apps/web/prototype/components/CourseCard/CourseCard.spec.ts`: server-rendered state and accessibility contract.
- Modify `apps/web/prototype/components/CampCard/CampCard.tsx` and `.css`: the same interaction contract while preserving bootcamp-specific status and pricing.
- Create `apps/web/prototype/components/CampCard/CampCard.spec.ts`: server-rendered state and link contract.
- Modify `apps/web/prototype/pages/storePublicPages.tsx` and `store-page.css`: compute newest before filters, wire interaction state, and style the responsive grid.
- Modify `apps/web/prototype/pages/bootcampScreens.tsx` and `bootcamps.css`: compute newest before filters, wire interaction state, and style the responsive grid.
- Create `apps/web/prototype/pages/product-catalogue-integration.spec.ts`: source-level integration guards for pre-filter newest selection and per-card wiring.

---

### Task 1: Preserve publication chronology in public view models

**Files:**
- Modify: `apps/web/prototype/fixtures/common.ts:11-40`
- Modify: `apps/web/prototype/lib/backendData.ts:12-30,264-302`
- Modify: `apps/web/prototype/lib/backendData.spec.ts`
- Modify: `apps/web/prototype/lib/bootcamps.ts:17-51`
- Modify: `apps/api/src/modules/courses/bootcamps.service.spec.ts:4-19`

**Interfaces:**
- Consumes: Prisma `Course.createdAt: Date`, already retained by `toPublicCourse`.
- Produces: `PrototypeCourse.createdAt?: string` and `Bootcamp['course']['createdAt']: string`.

- [ ] **Step 1: Write failing web mapping tests**

Append to `apps/web/prototype/lib/backendData.spec.ts`:

```ts
it('يحافظ على تاريخ الإنشاء القادم من الباكند لاختيار شارة جديد', () => {
  const card = mapCourse(
    { ...base, createdAt: '2026-08-31T08:00:00.000Z' },
    0,
  )
  expect(card.createdAt).toBe('2026-08-31T08:00:00.000Z')
})

it('لا يختلق تاريخ إنشاء حين يغيب عن الاستجابة', () => {
  expect(mapCourse(base, 0).createdAt).toBeUndefined()
})
```

Add `createdAt: new Date('2026-08-30T08:00:00.000Z')` to the `course` fixture in `apps/api/src/modules/courses/bootcamps.service.spec.ts`, then add inside the anonymous-list test:

```ts
expect(view?.course).toHaveProperty(
  'createdAt',
  new Date('2026-08-30T08:00:00.000Z'),
)
```

- [ ] **Step 2: Run the focused tests and verify the web test fails**

Run:

```powershell
pnpm test -- apps/web/prototype/lib/backendData.spec.ts apps/api/src/modules/courses/bootcamps.service.spec.ts
```

Expected: `backendData.spec.ts` fails because `createdAt` is not part of `ApiCourse`/`PrototypeCourse`; the API privacy test passes because `toPublicCourse` already keeps non-private timestamps.

- [ ] **Step 3: Add the timestamp to the exact frontend contracts and mapper**

Add to `PrototypeCourse`:

```ts
  /** تاريخ إنشاء سجل المنتج كما يعيده الباكند؛ لا يُستبدل بترتيب العرض. */
  createdAt?: string
```

Add to `ApiCourse`:

```ts
  createdAt?: string | null
```

Add inside the object returned by `mapCourse`:

```ts
    createdAt: course.createdAt ?? undefined,
```

Add inside `Bootcamp['course']`:

```ts
    createdAt: string
```

- [ ] **Step 4: Run tests and typecheck**

Run:

```powershell
pnpm test -- apps/web/prototype/lib/backendData.spec.ts apps/api/src/modules/courses/bootcamps.service.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: both test files pass and TypeScript exits with code 0.

- [ ] **Step 5: Commit the data-contract slice**

```powershell
git add apps/web/prototype/fixtures/common.ts apps/web/prototype/lib/backendData.ts apps/web/prototype/lib/backendData.spec.ts apps/web/prototype/lib/bootcamps.ts apps/api/src/modules/courses/bootcamps.service.spec.ts
git commit -m "feat(catalogue): expose product creation dates"
```

### Task 2: Build and test the pure catalogue interaction model

**Files:**
- Create: `apps/web/prototype/lib/productCatalogue.ts`
- Create: `apps/web/prototype/lib/productCatalogue.spec.ts`

**Interfaces:**
- Consumes: arrays of `{ id: string; createdAt?: string | null }`.
- Produces: `newestPublishedId(items): string | null`, `catalogueInteractionReducer(state, event): CatalogueInteractionState`, `reconcileCatalogueState(state, visibleIds): CatalogueInteractionState`, and `isInteractiveCatalogueTarget(target): boolean`.

- [ ] **Step 1: Write the failing pure unit suite**

Create `apps/web/prototype/lib/productCatalogue.spec.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  catalogueInteractionReducer,
  isInteractiveCatalogueTarget,
  newestPublishedId,
  reconcileCatalogueState,
} from './productCatalogue'

describe('newestPublishedId', () => {
  const rows = [
    { id: 'older', createdAt: '2026-08-29T08:00:00.000Z' },
    { id: 'newer', createdAt: '2026-08-31T08:00:00.000Z' },
  ]

  it('chooses the newest valid date before any visible-list filtering', () => {
    expect(newestPublishedId(rows)).toBe('newer')
    expect(newestPublishedId(rows.filter((row) => row.id !== 'newer'))).toBe('older')
  })

  it('uses id as a deterministic tie-breaker', () => {
    expect(
      newestPublishedId([
        { id: 'a', createdAt: '2026-08-31T08:00:00.000Z' },
        { id: 'b', createdAt: '2026-08-31T08:00:00.000Z' },
      ]),
    ).toBe('b')
  })

  it('ignores invalid dates and returns null when none are valid', () => {
    expect(newestPublishedId([{ id: 'a' }, { id: 'b', createdAt: 'bad' }])).toBeNull()
  })
})

describe('catalogue interaction state', () => {
  const empty = { pinnedId: null, previewId: null }

  it('previews temporarily, pins, transfers the pin, and clears', () => {
    expect(catalogueInteractionReducer(empty, { type: 'preview', id: 'a' })).toEqual({ pinnedId: null, previewId: 'a' })
    expect(catalogueInteractionReducer(empty, { type: 'pin', id: 'a' })).toEqual({ pinnedId: 'a', previewId: null })
    expect(catalogueInteractionReducer({ pinnedId: 'a', previewId: null }, { type: 'pin', id: 'b' })).toEqual({ pinnedId: 'b', previewId: null })
    expect(catalogueInteractionReducer({ pinnedId: 'a', previewId: 'b' }, { type: 'clear' })).toEqual(empty)
  })

  it('clears only preview when pointer or focus leaves', () => {
    expect(catalogueInteractionReducer({ pinnedId: 'a', previewId: 'b' }, { type: 'preview', id: null })).toEqual({ pinnedId: 'a', previewId: null })
  })

  it('clears a hidden pin and preview after filtering', () => {
    expect(reconcileCatalogueState({ pinnedId: 'a', previewId: 'b' }, new Set(['b']))).toEqual({ pinnedId: null, previewId: 'b' })
  })
})

it('recognises interactive descendants without requiring a browser DOM in Vitest', () => {
  const interactive = { closest: () => ({}) } as unknown as EventTarget
  const plain = { closest: () => null } as unknown as EventTarget
  expect(isInteractiveCatalogueTarget(interactive)).toBe(true)
  expect(isInteractiveCatalogueTarget(plain)).toBe(false)
  expect(isInteractiveCatalogueTarget(null)).toBe(false)
})

```

- [ ] **Step 2: Run the suite and verify the missing-module failure**

Run:

```powershell
pnpm test -- apps/web/prototype/lib/productCatalogue.spec.ts
```

Expected: FAIL because `./productCatalogue` does not exist.

- [ ] **Step 3: Implement the pure model**

Create `apps/web/prototype/lib/productCatalogue.ts`:

```ts
export type DatedCatalogueItem = {
  id: string
  createdAt?: string | null
}

export type CatalogueInteractionState = {
  pinnedId: string | null
  previewId: string | null
}

export type CatalogueInteractionEvent =
  | { type: 'pin'; id: string }
  | { type: 'preview'; id: string | null }
  | { type: 'clear' }

export const EMPTY_CATALOGUE_INTERACTION: CatalogueInteractionState = {
  pinnedId: null,
  previewId: null,
}

export function newestPublishedId(items: DatedCatalogueItem[]): string | null {
  let newest: { id: string; time: number } | null = null
  for (const item of items) {
    if (!item.createdAt) continue
    const time = Date.parse(item.createdAt)
    if (!Number.isFinite(time)) continue
    if (!newest || time > newest.time || (time === newest.time && item.id > newest.id)) {
      newest = { id: item.id, time }
    }
  }
  return newest?.id ?? null
}

export function catalogueInteractionReducer(
  state: CatalogueInteractionState,
  event: CatalogueInteractionEvent,
): CatalogueInteractionState {
  if (event.type === 'clear') return EMPTY_CATALOGUE_INTERACTION
  if (event.type === 'preview') return { ...state, previewId: event.id }
  return { pinnedId: state.pinnedId === event.id ? null : event.id, previewId: null }
}

export function reconcileCatalogueState(
  state: CatalogueInteractionState,
  visibleIds: ReadonlySet<string>,
): CatalogueInteractionState {
  return {
    pinnedId: state.pinnedId && visibleIds.has(state.pinnedId) ? state.pinnedId : null,
    previewId: state.previewId && visibleIds.has(state.previewId) ? state.previewId : null,
  }
}

export function isInteractiveCatalogueTarget(target: EventTarget | null): boolean {
  const candidate = target as (EventTarget & {
    closest?: (selectors: string) => Element | null
  }) | null
  return Boolean(
    candidate?.closest?.('a, button, input, select, textarea, [role="button"]'),
  )
}
```

- [ ] **Step 4: Run the pure suite**

Run:

```powershell
pnpm test -- apps/web/prototype/lib/productCatalogue.spec.ts
```

Expected: PASS, including deterministic tie handling and hidden-item reconciliation.

- [ ] **Step 5: Commit the interaction model**

```powershell
git add apps/web/prototype/lib/productCatalogue.ts apps/web/prototype/lib/productCatalogue.spec.ts
git commit -m "feat(catalogue): add newest and interaction model"
```

### Task 3: Add the reusable React catalogue controller

**Files:**
- Create: `apps/web/prototype/lib/useInteractiveCatalogue.ts`
- Modify: `apps/web/prototype/lib/productCatalogue.spec.ts`

**Interfaces:**
- Consumes: `visibleIds: string[]` and the pure model from Task 2.
- Produces: `{ rootRef, pinnedId, previewId, expandedId, cardProps(id) }`, where `cardProps` supplies mouse/focus/click handlers and `isExpanded`.

- [ ] **Step 1: Extend the reducer test for toggling the same pinned card**

Add to the interaction-state `describe` block:

```ts
it('unpins when the pinned card is selected again', () => {
  expect(catalogueInteractionReducer({ pinnedId: 'a', previewId: null }, { type: 'pin', id: 'a' })).toEqual({ pinnedId: null, previewId: null })
})
```

- [ ] **Step 2: Run the focused test**

```powershell
pnpm test -- apps/web/prototype/lib/productCatalogue.spec.ts
```

Expected: PASS; this locks the public toggle behavior before the hook delegates to it.

- [ ] **Step 3: Implement the hook with outside, Escape, filter, and resize handling**

Create `apps/web/prototype/lib/useInteractiveCatalogue.ts`:

```ts
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent, FocusEvent as ReactFocusEvent } from 'react'
import {
  EMPTY_CATALOGUE_INTERACTION,
  catalogueInteractionReducer,
  isInteractiveCatalogueTarget,
  reconcileCatalogueState,
} from './productCatalogue'

export function useInteractiveCatalogue(visibleIds: string[]) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [state, dispatch] = useReducer(catalogueInteractionReducer, EMPTY_CATALOGUE_INTERACTION)
  const visibleKey = visibleIds.join('\u0000')
  const visible = useMemo(() => new Set(visibleIds), [visibleKey])

  useEffect(() => {
    const next = reconcileCatalogueState(state, visible)
    if (next.pinnedId !== state.pinnedId || next.previewId !== state.previewId) {
      dispatch({ type: 'clear' })
      if (next.pinnedId) dispatch({ type: 'pin', id: next.pinnedId })
      if (next.previewId) dispatch({ type: 'preview', id: next.previewId })
    }
  }, [state, visible])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) dispatch({ type: 'clear' })
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dispatch({ type: 'clear' })
    }
    const onResize = () => dispatch({ type: 'preview', id: null })
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  const cardProps = useCallback((id: string) => ({
    isExpanded: state.pinnedId === id || (!state.pinnedId && state.previewId === id),
    isPinned: state.pinnedId === id,
    onPointerEnter: () => dispatch({ type: 'preview', id }),
    onPointerLeave: () => dispatch({ type: 'preview', id: null }),
    onFocus: () => dispatch({ type: 'preview', id }),
    onBlur: (event: ReactFocusEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget)) dispatch({ type: 'preview', id: null })
    },
    onCardClick: (event: ReactMouseEvent<HTMLElement>) => {
      if (!isInteractiveCatalogueTarget(event.target)) dispatch({ type: 'pin', id })
    },
    onToggle: () => dispatch({ type: 'pin', id }),
  }), [state])

  return { rootRef, pinnedId: state.pinnedId, previewId: state.previewId, cardProps }
}
```

- [ ] **Step 4: Typecheck the hook**

```powershell
pnpm --filter @etra/web typecheck
```

Expected: TypeScript exits with code 0 and reports no unstable-handler or DOM type errors.

- [ ] **Step 5: Commit the reusable controller**

```powershell
git add apps/web/prototype/lib/useInteractiveCatalogue.ts apps/web/prototype/lib/productCatalogue.spec.ts
git commit -m "feat(catalogue): add reusable interaction controller"
```

### Task 4: Redesign the public course card

**Files:**
- Modify: `apps/web/prototype/components/CourseCard/CourseCard.tsx`
- Modify: `apps/web/prototype/components/CourseCard/CourseCard.css`
- Create: `apps/web/prototype/components/CourseCard/CourseCard.spec.ts`

**Interfaces:**
- Consumes: existing course truth plus `id`, `summary`, `isNew`, `isExpanded`, `isPinned`, `onPointerEnter`, `onPointerLeave`, `onFocus`, `onBlur`, `onCardClick`, and `onToggle`.
- Produces: semantic `<article>` with `.etra-course-card--expanded`, `.etra-course-card--pinned`, one textual `جديد` badge, and an accessible expansion control.

- [ ] **Step 1: Write the failing render contract**

Create `apps/web/prototype/components/CourseCard/CourseCard.spec.ts` (the repository Vitest config includes `.spec.ts`, not `.spec.tsx`):

```ts
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { CourseCard } from './CourseCard'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const base = {
  id: 'course-a',
  title: 'هندسة المنتجات الرقمية',
  summary: 'من الفكرة إلى قرار منتج واضح وقابل للقياس.',
  priceSar: 249,
  cta: 'التفاصيل',
  onDetailsClick: vi.fn(),
  isExpanded: false,
  isPinned: false,
  onToggle: vi.fn(),
}

describe('CourseCard catalogue states', () => {
  it('renders a textual new badge and collapsed accessible control', () => {
    const html = renderToStaticMarkup(createElement(CourseCard, { ...base, isNew: true }))
    expect(html).toContain('جديد')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-controls="course-card-course-a-details"')
  })

  it('marks the expanded details region without nesting the details button', () => {
    const html = renderToStaticMarkup(createElement(CourseCard, { ...base, isExpanded: true, isPinned: true }))
    expect(html).toContain('etra-course-card--expanded')
    expect(html).toContain('aria-expanded="true"')
    expect(html.match(/<article/g)).toHaveLength(1)
    expect(html).toContain('التفاصيل')
  })
})
```

- [ ] **Step 2: Run the component test and verify prop/type failures**

```powershell
pnpm test -- apps/web/prototype/components/CourseCard/CourseCard.spec.ts
```

Expected: FAIL because the new interaction props and state markup are absent.

- [ ] **Step 3: Extend `CourseCardProps` and article markup**

Add the exact public props:

```ts
  id: string
  summary?: string
  isNew?: boolean
  isExpanded: boolean
  isPinned: boolean
  onPointerEnter?: () => void
  onPointerLeave?: () => void
  onFocus?: () => void
  onBlur?: React.FocusEventHandler<HTMLElement>
  onCardClick?: React.MouseEventHandler<HTMLElement>
  onToggle: () => void
```

Apply handlers and state classes to the existing article, add `data-catalogue-card`, render `جديد` independently from the existing status badge, render `summary` in a two-line paragraph, wrap the decision content in:

```tsx
<div id={`course-card-${id}-details`} className="etra-course-card__details">
  {/* existing duration, instructor, progress, price, and actions stay here */}
</div>
```

Add this semantic control before the footer:

```tsx
<button
  type="button"
  className="etra-course-card__expand"
  aria-expanded={isExpanded}
  aria-controls={`course-card-${id}-details`}
  onClick={onToggle}
>
  {isPinned ? 'تصغير البطاقة' : 'عرض البطاقة'}
</button>
```

- [ ] **Step 4: Replace course-card presentation with compact and expanded states**

Keep existing price styles and add/adjust these exact structural rules in `CourseCard.css`:

```css
.etra-course-card {
  position: relative;
  display: grid;
  grid-template-rows: auto 1fr;
  min-width: 0;
  height: 100%;
  background: var(--etra-public-paper-bright, #fffdf8);
  border: 1px solid var(--etra-public-rule, rgba(17, 16, 22, 0.22));
  border-radius: 14px;
  overflow: hidden;
  transition: transform 0.2s ease, border-color 0.2s ease;
}

.etra-course-card--expanded {
  z-index: 3;
  border-color: rgba(82, 52, 183, 0.42);
  transform: translateY(-3px) scale(1.018);
}

.etra-course-card--pinned {
  grid-column: span 2;
  grid-template-columns: minmax(260px, 0.9fr) minmax(0, 1.1fr);
  grid-template-rows: 1fr;
  transform: none;
}

.etra-course-card--pinned .etra-course-card__media { aspect-ratio: auto; min-height: 100%; }
.etra-course-card__summary { margin: 0; color: var(--text-muted); line-height: 1.8; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.etra-course-card__new { position: absolute; inset-block-start: 12px; inset-inline-start: 12px; z-index: 1; padding: 5px 10px; border-radius: 999px; background: #0f7a4a; color: #fff; font-size: 12px; font-weight: 700; }
.etra-course-card__expand { align-self: flex-start; border: 0; padding: 0; background: transparent; color: #5234b7; font: inherit; font-weight: 700; cursor: pointer; }
.etra-course-card__expand:focus-visible { outline: 2px solid #5234b7; outline-offset: 4px; border-radius: 4px; }

@media (max-width: 640px) {
  .etra-course-card--pinned { grid-column: auto; grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
}

@media (hover: none) { .etra-course-card--expanded:not(.etra-course-card--pinned) { transform: none; } }
@media (prefers-reduced-motion: reduce) { .etra-course-card { transition: none; } .etra-course-card--expanded { transform: none; } }
```

- [ ] **Step 5: Run the course-card test and existing price policy tests**

```powershell
pnpm test -- apps/web/prototype/components/CourseCard/CourseCard.spec.ts apps/web/prototype/pages/saudi-riyal-policy.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: all tests pass and the existing discount/current-price hierarchy remains intact.

- [ ] **Step 6: Commit the course-card slice**

```powershell
git add apps/web/prototype/components/CourseCard/CourseCard.tsx apps/web/prototype/components/CourseCard/CourseCard.css apps/web/prototype/components/CourseCard/CourseCard.spec.ts
git commit -m "feat(catalogue): redesign interactive course cards"
```

### Task 5: Redesign the public bootcamp card

**Files:**
- Modify: `apps/web/prototype/components/CampCard/CampCard.tsx`
- Modify: `apps/web/prototype/components/CampCard/CampCard.css`
- Create: `apps/web/prototype/components/CampCard/CampCard.spec.ts`

**Interfaces:**
- Consumes: `bootcamp`, `isNew`, `isExpanded`, `isPinned`, all pointer/focus/click handlers, and `onToggle`.
- Produces: the same catalogue state contract as CourseCard without changing the existing `/bootcamps/:slug` links, status priority, scarcity rules, or price truth.

- [ ] **Step 1: Write the failing bootcamp render contract**

Create `apps/web/prototype/components/CampCard/CampCard.spec.ts` with a complete `Bootcamp` fixture and these assertions:

```ts
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { Bootcamp } from '../../lib/bootcamps'
import { CampCard } from './CampCard'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const bootcamp: Bootcamp = {
  state: 'UPCOMING', enrollmentOpen: true, closedReason: null, seatsLeft: 20,
  seatsTaken: 0, refundable: true, mentor: null, discordUrl: null,
  course: {
    id: 'camp-a', title: 'معسكر الذكاء الاصطناعي', slug: 'ai-camp',
    shortDescription: 'من البيانات إلى نموذج يعمل.', description: null,
    thumbnailUrl: null, price: 300, compareAtPrice: 600, isFree: false,
    level: 'INTERMEDIATE', durationMinutes: 2400,
    startsAt: '2026-09-10T08:00:00.000Z', endsAt: '2026-10-10T08:00:00.000Z',
    seats: 40, createdAt: '2026-08-31T08:00:00.000Z',
  },
}

it('renders new, expanded semantics, and keeps the real detail link', () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(CampCard, {
        bootcamp,
        isNew: true,
        isExpanded: true,
        isPinned: true,
        onToggle: vi.fn(),
      }),
    ),
  )
  expect(html).toContain('camp-card--expanded')
  expect(html).toContain('جديد')
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('/bootcamps/ai-camp')
  expect(html).toContain('اكتشف المعسكر')
})
```

- [ ] **Step 2: Run the bootcamp component test and verify prop failures**

```powershell
pnpm test -- apps/web/prototype/components/CampCard/CampCard.spec.ts
```

Expected: FAIL because CampCard accepts only `bootcamp`.

- [ ] **Step 3: Add the interaction props and semantic state markup**

Define `CampCardProps` with the same optional DOM handlers and required `isExpanded`, `isPinned`, `onToggle` fields as CourseCard. Apply the handlers/classes to `<article data-catalogue-card>`, add an independent `.camp-card__new` badge, give the body `id={`camp-card-${course.id}-details`}`, and add:

```tsx
<button
  type="button"
  className="camp-card__expand"
  aria-expanded={isExpanded}
  aria-controls={`camp-card-${course.id}-details`}
  onClick={onToggle}
>
  {isPinned ? 'تصغير البطاقة' : 'عرض البطاقة'}
</button>
```

Do not move the existing status badge, scarcity condition, price branches, or details links into the button.

- [ ] **Step 4: Add compact/preview/pinned CSS using the course-card geometry**

Change the base radius to `14px`, remove hover shadow, and add:

```css
.camp-card--expanded { z-index: 3; border-color: rgba(82, 52, 183, 0.42); transform: translateY(-3px) scale(1.018); }
.camp-card--pinned { grid-column: span 2; display: grid; grid-template-columns: minmax(280px, 0.95fr) minmax(0, 1.05fr); transform: none; }
.camp-card--pinned .camp-card__media { aspect-ratio: auto; min-height: 100%; }
.camp-card__new { position: absolute; inset-block-start: 12px; inset-inline-end: 12px; z-index: 2; padding: 5px 10px; border-radius: 999px; background: #0f7a4a; color: #fff; font-size: 12px; font-weight: 700; }
.camp-card__expand { border: 0; padding: 0; background: transparent; color: #5234b7; font: inherit; font-weight: 700; cursor: pointer; }
.camp-card__expand:focus-visible { outline: 2px solid #5234b7; outline-offset: 4px; border-radius: 4px; }
@media (max-width: 640px) { .camp-card--pinned { grid-column: auto; grid-template-columns: 1fr; } .camp-card--pinned .camp-card__media { aspect-ratio: 16 / 9; } }
@media (hover: none) { .camp-card--expanded:not(.camp-card--pinned) { transform: none; } }
```

Extend the existing reduced-motion block to neutralize both expanded transforms.

- [ ] **Step 5: Run bootcamp card, pricing, accessibility, and type tests**

```powershell
pnpm test -- apps/web/prototype/components/CampCard/CampCard.spec.ts apps/web/prototype/lib/bootcamps.spec.ts apps/web/prototype/pages/bootcamp-a11y.spec.ts apps/web/prototype/pages/saudi-riyal-policy.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: all pass; the card has one expansion button and retains the original detail links and pricing rules.

- [ ] **Step 6: Commit the bootcamp-card slice**

```powershell
git add apps/web/prototype/components/CampCard/CampCard.tsx apps/web/prototype/components/CampCard/CampCard.css apps/web/prototype/components/CampCard/CampCard.spec.ts
git commit -m "feat(catalogue): redesign interactive bootcamp cards"
```

### Task 6: Wire the interactive catalogue into both public listing pages

**Files:**
- Modify: `apps/web/prototype/pages/storePublicPages.tsx:180-415`
- Modify: `apps/web/prototype/pages/store-page.css:232-248`
- Modify: `apps/web/prototype/pages/bootcampScreens.tsx:35-97`
- Modify: `apps/web/prototype/pages/bootcamps.css:261-280`
- Create: `apps/web/prototype/pages/product-catalogue-integration.spec.ts`

**Interfaces:**
- Consumes: `newestPublishedId`, `useInteractiveCatalogue`, and both card state contracts.
- Produces: newest calculation from unfiltered data, per-visible-card expansion props, and grid roots used for outside-click containment.

- [ ] **Step 1: Write failing integration guards**

Create `apps/web/prototype/pages/product-catalogue-integration.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(resolve(import.meta.dirname, name), 'utf8')

describe('public catalogue page wiring', () => {
  it('computes the store new badge from source courses, not filtered courses', () => {
    const source = read('storePublicPages.tsx')
    expect(source).toContain('newestPublishedId(sourceCourses)')
    expect(source).not.toContain('newestPublishedId(filtered)')
    expect(source).toContain('isNew={c.id === newestId}')
    expect(source).toContain('ref={catalogue.rootRef}')
  })

  it('computes the bootcamp new badge before filters', () => {
    const source = read('bootcampScreens.tsx')
    expect(source).toContain('newestPublishedId(bootcamps.data.map')
    expect(source).not.toContain('newestPublishedId(visible')
    expect(source).toContain('isNew={bootcamp.course.id === newestId}')
    expect(source).toContain('ref={catalogue.rootRef}')
  })
})
```

- [ ] **Step 2: Run the integration guard and verify it fails**

```powershell
pnpm test -- apps/web/prototype/pages/product-catalogue-integration.spec.ts
```

Expected: FAIL because neither page imports or wires catalogue behavior.

- [ ] **Step 3: Wire `StoreProductsPage` before filtering**

Import `newestPublishedId` and `useInteractiveCatalogue`. Immediately after `sourceCourses` is resolved, compute:

```ts
const newestId = useMemo(() => newestPublishedId(sourceCourses), [sourceCourses])
```

After `filtered` is computed, create:

```ts
const catalogue = useInteractiveCatalogue(filtered.map((course) => course.id))
```

Change the grid opening tag to:

```tsx
<div className="store-page__grid" ref={catalogue.rootRef}>
```

Inside the map, assign `const interaction = catalogue.cardProps(c.id)` and pass:

```tsx
id={c.id}
summary={c.summary}
isNew={c.id === newestId}
{...interaction}
```

Keep modal opening and cart actions unchanged; the interactive-target guard prevents either button from pinning.

- [ ] **Step 4: Wire `BootcampsPage` before filtering**

Import both catalogue helpers. Before `visible` is created, compute:

```ts
const newestId = newestPublishedId(
  bootcamps.data.map(({ course }) => ({ id: course.id, createdAt: course.createdAt })),
)
```

After `visible`, create:

```ts
const catalogue = useInteractiveCatalogue(visible.map(({ course }) => course.id))
```

Attach `ref={catalogue.rootRef}` to `.camp-grid`, then inside the map pass:

```tsx
isNew={bootcamp.course.id === newestId}
{...catalogue.cardProps(bootcamp.course.id)}
```

- [ ] **Step 5: Make grid expansion deterministic at every breakpoint**

Keep the current 3/2/1 column breakpoints. Add `align-items: stretch; isolation: isolate;` to both grids. In `store-page.css` and `bootcamps.css`, ensure the pinned modifier spans two columns only while two or more columns exist:

```css
.store-page__grid,
.camp-grid { align-items: stretch; isolation: isolate; }

@media (max-width: 640px) {
  .store-page__grid .etra-course-card--pinned,
  .camp-grid .camp-card--pinned { grid-column: auto; }
}
```

- [ ] **Step 6: Run integration, component, helper, and type checks**

```powershell
pnpm test -- apps/web/prototype/pages/product-catalogue-integration.spec.ts apps/web/prototype/lib/productCatalogue.spec.ts apps/web/prototype/components/CourseCard/CourseCard.spec.ts apps/web/prototype/components/CampCard/CampCard.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: all focused tests pass and TypeScript exits with code 0.

- [ ] **Step 7: Commit the page integration**

```powershell
git add apps/web/prototype/pages/storePublicPages.tsx apps/web/prototype/pages/store-page.css apps/web/prototype/pages/bootcampScreens.tsx apps/web/prototype/pages/bootcamps.css apps/web/prototype/pages/product-catalogue-integration.spec.ts
git commit -m "feat(catalogue): wire interactive public product grids"
```

### Task 7: Verify behavior and visual fidelity against the approved reference

**Files:**
- Modify if the checks reveal a defect: only files changed in Tasks 1–6.

**Interfaces:**
- Consumes: the complete public catalogue implementation.
- Produces: passing repository checks and visually validated compact, hover/focus, pinned, filtered, and mobile states.

- [ ] **Step 1: Run the complete relevant unit suite**

```powershell
pnpm test -- apps/web/prototype/lib/backendData.spec.ts apps/web/prototype/lib/productCatalogue.spec.ts apps/web/prototype/lib/bootcamps.spec.ts apps/web/prototype/components/CourseCard/CourseCard.spec.ts apps/web/prototype/components/CampCard/CampCard.spec.ts apps/web/prototype/pages/product-catalogue-integration.spec.ts apps/web/prototype/pages/bootcamp-a11y.spec.ts apps/web/prototype/pages/saudi-riyal-policy.spec.ts apps/api/src/modules/courses/bootcamps.service.spec.ts
```

Expected: every listed test file passes.

- [ ] **Step 2: Run static verification**

```powershell
pnpm --filter @etra/web typecheck
pnpm --filter @etra/web lint
```

Expected: both commands exit with code 0.

- [ ] **Step 3: Start the existing app and inspect the public store and bootcamp listings**

```powershell
pnpm dev
```

Expected: web runs on the project’s existing port 3000 and API on its configured port. In the user-approved browser, inspect `/store/products` and `/bootcamps` at 1440px, 900px, and 390px widths.

Verify all of these observable results:

- Every initial card has equal compact geometry and no unintended horizontal overflow.
- Only the newest item in each original published collection shows `جديد`; hiding it with a filter does not transfer the badge.
- Hover/focus preview overlays without moving neighboring cards.
- Clicking card whitespace pins it across two columns; clicking another transfers the pin.
- Details/cart links act immediately and do not toggle the card.
- Outside click and `Escape` clear the pin.
- Mobile has no hover-only behavior; a card tap pins and the CTA remains a separate navigation action.
- Keyboard focus is visible and expansion state is announced.
- Reduced-motion mode disables transforms/transitions.
- The visible hierarchy matches `docs/superpowers/specs/2026-08-31-interactive-product-catalogue-reference.png`: strong cover, restrained paper/rules, concise facts, decision area, minimal shadow.

- [ ] **Step 4: Run the Impeccable detector once on changed visual targets**

```powershell
node C:\Users\Gamer\.agents\skills\impeccable\scripts\detect.mjs --json apps/web/prototype/components/CourseCard/CourseCard.tsx apps/web/prototype/components/CourseCard/CourseCard.css apps/web/prototype/components/CampCard/CampCard.tsx apps/web/prototype/components/CampCard/CampCard.css apps/web/prototype/pages/storePublicPages.tsx apps/web/prototype/pages/store-page.css apps/web/prototype/pages/bootcampScreens.tsx apps/web/prototype/pages/bootcamps.css
```

Expected: no unresolved high-confidence design-system or accessibility findings. Fix any reported issue only in the relevant Task 4–6 files, then rerun that issue’s focused test and typecheck.

- [ ] **Step 5: Run the repository verification before completion**

```powershell
pnpm test
pnpm typecheck
git status --short
```

Expected: the full test and typecheck commands pass; status contains only intentional catalogue changes or pre-existing unrelated user changes.

- [ ] **Step 6: Commit verification fixes if any were required**

```powershell
git add apps/web/prototype apps/api/src/modules/courses/bootcamps.service.spec.ts
git commit -m "fix(catalogue): polish responsive interaction states"
```

If Step 3–5 required no edits, do not create an empty commit.

## Self-Review Record

- Spec coverage: public courses and bootcamps, compact/preview/pinned states, mobile behavior, newest-before-filter logic, valid-date fallback, deterministic tie-break, outside/Escape clearing, hidden-item reconciliation, non-intercepted links, keyboard semantics, reduced motion, and visual verification are each assigned to a task.
- Placeholder scan: the plan contains no deferred implementation markers or unspecified test requests; every code change has an exact path, interface, command, and expected result.
- Type consistency: `createdAt`, `newestPublishedId`, `CatalogueInteractionState`, `useInteractiveCatalogue`, `cardProps`, `isNew`, `isExpanded`, `isPinned`, and `onToggle` use the same names and types across data, controller, cards, pages, and tests.
