# ETRA Editorial Home and Bootcamps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved editorial ETRA visual world across the public shell, homepage, bootcamp listing, and bootcamp detail flow while preserving real authentication, cart, payment, seat, refund, and role behavior from the backend.

**Architecture:** Keep the current Next.js SPA and React Router boundaries. Introduce a scoped public editorial design layer, focused public-shell components, an explicit backend-resource state hook, and pure bootcamp presentation selectors; the API remains the source of truth and receives one privacy hardening change that removes private bootcamp fields from anonymous responses. This is plan 1 of 4: later plans cover the remaining public commerce/content pages, role dashboards, and final cross-platform hardening.

**Tech Stack:** Next.js 16, React 19, React Router 7, TypeScript 5.7, NestJS 11, Prisma 7, Vitest 3, plain CSS, locally hosted Thmanyah Sans, Lucide React.

## Global Constraints

- Approved visual target: `docs/superpowers/specs/assets/2026-08-23-etra-editorial-platform-approved.png`.
- Product/design contract: `docs/superpowers/specs/2026-08-23-etra-editorial-platform-redesign-design.md`.
- Use the local Thmanyah Sans files already loaded by `apps/web/app/layout.tsx`; do not add another UI font.
- Keep ETRA purple `#5234B7` and `#9E59CD` as decisive accents, not page-wide generic gradients.
- Use warm paper, near-black ink, square or 4–12px corners, fine rules, flat surfaces, and almost no shadow.
- Do not add emoji, fake ratings, fake testimonials, fake metrics, AI robots, brains, circuitry heads, neon cyberpunk, glassmorphism, floating blobs, or card-inside-card layouts.
- Do not show humans in any raster asset: no faces, bodies, hands, silhouettes, reflections, or photographic avatars. Mentor cards are typographic with geometric, non-human identifiers.
- Do not render backend-controlled `thumbnailUrl` values on the public landing or bootcamp discovery surfaces until the backend exposes an explicit media-approval invariant. Use only the approved local no-human editorial assets in this plan.
- The homepage follows the selected reference's complete section order: announcement, header, hero, live indicators, tracks, learning steps, courses/bootcamps, mentors, companies, verified experiences, closing CTA, footer.
- The backend is authoritative for `state`, `enrollmentOpen`, `closedReason`, `seatsLeft`, `refundable`, payment, and access control.
- Preserve every existing route and role behavior; no database migration is authorized by this plan.
- Keep all Arabic dates in the existing Riyadh/Gregorian formatting contract.
- Preserve the user's existing uncommitted bootcamp/admin work; inspect `git diff` before every overlapping edit and stage only files owned by the current task.
- No new UI dependency is required; use `lucide-react`, already installed.
- Every task ends with its own test run and focused commit.

## Program Split

This plan ships a complete first subsystem: the full public landing narrative plus anonymous bootcamp discovery/detail/checkout. After its visual and functional checkpoint, create separate execution plans for:

1. Store, subscriptions, cart, pricing, about, blog, join pages, and portals.
2. Student, mentor, ambassador, and admin shells and screens.
3. Cross-surface accessibility, performance, SEO, and final release hardening.

---

## File Map

### Create

- `apps/web/PRODUCT.md` — durable product truth for future Impeccable runs.
- `apps/web/prototype/theme/public-editorial.css` — public-only editorial tokens and global public-surface utilities.
- `apps/web/prototype/theme/editorial-foundation.spec.ts` — source contract for font, official logo asset, and public token floor.
- `apps/web/prototype/lib/backendResource.ts` — explicit loading/success/empty/error state model.
- `apps/web/prototype/lib/backendResource.spec.ts` — reducer/state tests.
- `apps/web/prototype/lib/useBackendResource.ts` — React data hook with retry support.
- `apps/web/prototype/lib/bootcampEditorial.ts` — pure featured/supporting selection, duration, and CTA copy.
- `apps/web/prototype/lib/bootcampEditorial.spec.ts` — presentation-model tests.
- `apps/web/prototype/layouts/public/PublicHeader.tsx` — responsive public masthead with real auth/cart destinations.
- `apps/web/prototype/layouts/public/PublicFooter.tsx` — restrained editorial footer with existing legal/contact links.
- `apps/web/prototype/layouts/public/public-shell.css` — shell styling.
- `apps/web/prototype/pages/editorial/LandingPage.tsx` — approved full reference-ordered public home surface.
- `apps/web/prototype/pages/editorial/landing-editorial.css` — exact desktop/mobile composition.
- `apps/web/prototype/pages/editorial/BootcampProgramme.tsx` — shared editorial bootcamp entry.
- `apps/web/prototype/pages/editorial/BootcampResourceState.tsx` — loading/empty/error presentation.
- `apps/web/public/editorial/etra-workshop-hero.webp` — production hero still life with no human presence.
- `apps/web/public/editorial/etra-code-fallback.webp` — fallback for web/software programmes.
- `apps/web/public/editorial/etra-data-fallback.webp` — fallback for data/security/mobile programmes.
- `apps/api/src/modules/courses/bootcamps.service.spec.ts` — anonymous/private bootcamp response boundary tests.
- `apps/api/src/modules/courses/courses.service.spec.ts` — anonymous published-course privacy tests.
- `apps/web/DESIGN.md` — built platform design system, written only after the final visual review.

### Modify

- `apps/web/app/layout.tsx` — import the public editorial layer; retain current local-font declaration.
- `apps/web/prototype/theme/tokens.css` — remove the Cairo fallback mismatch and align the base font variable with Thmanyah.
- `apps/web/prototype/index.css` — shared paper/ink defaults and reduced-motion behavior.
- `apps/web/prototype/components/Logo/Logo.tsx` — render the official logo asset instead of reconstructing it in SVG text.
- `apps/web/prototype/layouts/PublicLayout.tsx` — compose the new header/footer and preserve chat/outlet behavior.
- `apps/web/prototype/AppRoutes.tsx` — import the new landing page without disturbing the user's bootcamp/admin routes.
- `apps/web/prototype/pages/bootcampScreens.tsx` — explicit fetch states and shared editorial entry/detail composition.
- `apps/web/prototype/pages/bootcamps.css` — approved magazine-grid list/detail styling.
- `apps/web/prototype/lib/bootcamps.ts` — focused display helpers only; do not compute business state.
- `apps/web/prototype/lib/bootcamps.spec.ts` — CTA/display copy coverage.
- `apps/api/src/modules/courses/bootcamps.service.ts` — omit private `course.discordUrl` from anonymous public views.
- `apps/api/src/modules/courses/courses.service.ts` — return a sanitized public course projection from anonymous list/detail routes.
- `docs/ASSETS.md` — image source/prompt/provenance.

### Retire After Replacement

- Remove the old landing-only rules from `apps/web/prototype/pages/landing-shaguf.css` after the new route no longer imports them. Keep unrelated mentor/ambassador/portal rules by moving those rules to the later public-pages plan instead of deleting working styles now.
- Remove old homepage constants and the old `LandingPage` export from `apps/web/prototype/pages/publicScreens.tsx`; keep every other exported screen unchanged.

---

### Task 1: Lock Product Truth, Official Logo, and Editorial Foundation

**Files:**
- Create: `apps/web/PRODUCT.md`
- Create: `apps/web/prototype/theme/public-editorial.css`
- Create: `apps/web/prototype/theme/editorial-foundation.spec.ts`
- Modify: `apps/web/app/layout.tsx`
- Modify: `apps/web/prototype/theme/tokens.css`
- Modify: `apps/web/prototype/index.css`
- Modify: `apps/web/prototype/components/Logo/Logo.tsx`

**Interfaces:**
- Consumes: approved spec and comp from Global Constraints.
- Produces: `--etra-public-*` CSS custom properties and `Logo({ variant, height, className })` backed by official raster assets.

- [ ] **Step 1: Inspect the dirty worktree and record overlap**

Run:

```powershell
git status --short
git diff -- apps/web/app/layout.tsx apps/web/prototype/theme/tokens.css apps/web/prototype/index.css apps/web/prototype/components/Logo/Logo.tsx
```

Expected: the known user changes are visible; none of the four Task 1 files should contain unrelated work. If any does, preserve each changed hunk and patch around it.

- [ ] **Step 2: Write the failing editorial foundation test**

Create `apps/web/prototype/theme/editorial-foundation.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../../..')

describe('ETRA public editorial foundation', () => {
  it('loads all five local Thmanyah weights', () => {
    const layout = readFileSync(resolve(root, 'apps/web/app/layout.tsx'), 'utf8')
    for (const weight of ['300', '400', '500', '700', '800']) {
      expect(layout).toContain(`weight: '${weight}'`)
    }
    expect(layout).toContain("variable: '--font-ui-loaded'")
  })

  it('uses official logo files instead of reconstructed SVG text', () => {
    const logo = readFileSync(
      resolve(root, 'apps/web/prototype/components/Logo/Logo.tsx'),
      'utf8',
    )
    expect(logo).toContain("'/etralogo.png'")
    expect(logo).toContain("'/logo-ETRA-alt.png'")
    expect(logo).not.toContain('<text')
  })

  it('defines the approved paper, ink, violet, radius, and rule tokens', () => {
    const css = readFileSync(
      resolve(root, 'apps/web/prototype/theme/public-editorial.css'),
      'utf8',
    )
    expect(css).toContain('--etra-public-paper: #f6f3ed')
    expect(css).toContain('--etra-public-ink: #111016')
    expect(css).toContain('--etra-public-violet: #5234b7')
    expect(css).toContain('--etra-public-radius: 8px')
    expect(css).toContain('--etra-public-rule: rgba(17, 16, 22, 0.22)')
  })
})
```

- [ ] **Step 3: Run the test and verify it fails**

Run:

```powershell
pnpm exec vitest run apps/web/prototype/theme/editorial-foundation.spec.ts
```

Expected: FAIL because `public-editorial.css` does not exist and `Logo.tsx` still reconstructs the logo.

- [ ] **Step 4: Create the durable product truth**

Create `apps/web/PRODUCT.md` with this exact product contract:

```markdown
# ETRA Platform Product Truth

ETRA is an Arabic educational platform centered on live technical bootcamps, mentor guidance, practical application, and graduation projects. It also supports courses, subscriptions, payments, ambassadors, a blog, certificates, community, chat, support, and role-specific operations.

## Primary Public Outcome

A first-time visitor understands what ETRA is, sees real published bootcamps, evaluates dates/seats/format, and opens or registers for a suitable programme.

## Roles

- Student: discover, buy, attend, submit, progress, and earn certificates.
- Mentor: manage assigned cohorts, sessions, students, reviews, and content.
- Ambassador: manage links, analytics, and earnings.
- Admin: manage users, bootcamps, content, finance, operations, and settings.

## Non-Negotiable Product Rules

- Backend state is authoritative for seats, availability, refunds, payments, and access.
- Join links and recordings are visible only to authorized enrolled users.
- Public claims, testimonials, ratings, and metrics must come from real sources.
- The product is Arabic-first, RTL, Riyadh-time, responsive, and keyboard accessible.
```

- [ ] **Step 5: Implement the scoped editorial tokens and official logo**

Create `apps/web/prototype/theme/public-editorial.css`:

```css
.public-layout {
  --etra-public-paper: #f6f3ed;
  --etra-public-paper-bright: #fffdf8;
  --etra-public-ink: #111016;
  --etra-public-muted: #625d68;
  --etra-public-violet: #5234b7;
  --etra-public-violet-soft: #9e59cd;
  --etra-public-rule: rgba(17, 16, 22, 0.22);
  --etra-public-radius: 8px;
  --etra-public-gutter: clamp(18px, 3.2vw, 52px);
  --etra-public-max: 1440px;
  color: var(--etra-public-ink);
  background: var(--etra-public-paper);
}

.public-layout :where(h1, h2, h3) {
  color: var(--etra-public-ink);
  text-wrap: balance;
}

.public-layout :where(p) {
  text-wrap: pretty;
}

.public-editorial-rule {
  border-block-start: 1px solid var(--etra-public-rule);
}

@media (prefers-reduced-motion: reduce) {
  .public-layout *,
  .public-layout *::before,
  .public-layout *::after {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

Modify `Logo.tsx` to keep the existing prop interface but render official files:

```tsx
type LogoProps = {
  variant?: 'gradient' | 'white'
  height?: number
  className?: string
}

export function Logo({ variant = 'gradient', height = 32, className = '' }: LogoProps) {
  const src = variant === 'white' ? '/logo-ETRA-alt.png' : '/etralogo.png'
  return (
    <img
      src={src}
      alt="ETRA"
      className={className}
      width={Math.round(height * 3.2)}
      height={height}
      decoding="async"
      style={{ width: 'auto', height }}
    />
  )
}
```

In `tokens.css`, set:

```css
--font-ui: var(--font-ui-loaded, 'Thmanyah Sans'), system-ui, sans-serif;
```

Import `../prototype/theme/public-editorial.css` in `apps/web/app/layout.tsx` after `../prototype/index.css`. Keep the existing five `localFont` sources unchanged.

- [ ] **Step 6: Run the focused test and static checks**

Run:

```powershell
pnpm exec vitest run apps/web/prototype/theme/editorial-foundation.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: both commands PASS.

- [ ] **Step 7: Commit Task 1**

```powershell
git add -- apps/web/PRODUCT.md apps/web/app/layout.tsx apps/web/prototype/theme/public-editorial.css apps/web/prototype/theme/editorial-foundation.spec.ts apps/web/prototype/theme/tokens.css apps/web/prototype/index.css apps/web/prototype/components/Logo/Logo.tsx
git commit -m "feat(web): establish ETRA editorial foundation"
```

---

### Task 2: Add Explicit Backend Resource States

**Files:**
- Create: `apps/web/prototype/lib/backendResource.ts`
- Create: `apps/web/prototype/lib/backendResource.spec.ts`
- Create: `apps/web/prototype/lib/useBackendResource.ts`
- Reuse: `apps/web/prototype/lib/backendClient.ts`

**Interfaces:**
- Consumes: `backendGet<T>(path, auth)` and `backendErrorMessage(error, fallback)`.
- Produces: `ResourceState<T>`, `resourceLoading`, `resourceSuccess`, `resourceFailure`, and `useBackendResource<T>()`.

- [ ] **Step 1: Write the failing state-model tests**

Create `apps/web/prototype/lib/backendResource.spec.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  resourceFailure,
  resourceLoading,
  resourceSuccess,
} from './backendResource'

describe('backend resource state', () => {
  it('distinguishes a real empty result from loading', () => {
    expect(resourceLoading<unknown[]>([]).status).toBe('loading')
    expect(resourceSuccess<unknown[]>([], (rows) => rows.length === 0).status).toBe('empty')
  })

  it('keeps an error distinct from an empty result', () => {
    expect(resourceFailure<unknown[]>([], 'تعذر تحميل المعسكرات')).toEqual({
      status: 'error',
      data: [],
      error: 'تعذر تحميل المعسكرات',
    })
  })

  it('marks populated data as success', () => {
    expect(resourceSuccess([1], (rows) => rows.length === 0)).toEqual({
      status: 'success',
      data: [1],
      error: null,
    })
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

Run:

```powershell
pnpm exec vitest run apps/web/prototype/lib/backendResource.spec.ts
```

Expected: FAIL because `backendResource.ts` does not exist.

- [ ] **Step 3: Implement the resource state model**

Create `apps/web/prototype/lib/backendResource.ts`:

```ts
export type ResourceState<T> =
  | { status: 'loading'; data: T; error: null }
  | { status: 'success'; data: T; error: null }
  | { status: 'empty'; data: T; error: null }
  | { status: 'error'; data: T; error: string }

export function resourceLoading<T>(data: T): ResourceState<T> {
  return { status: 'loading', data, error: null }
}

export function resourceSuccess<T>(
  data: T,
  isEmpty: (value: T) => boolean,
): ResourceState<T> {
  return isEmpty(data)
    ? { status: 'empty', data, error: null }
    : { status: 'success', data, error: null }
}

export function resourceFailure<T>(data: T, error: string): ResourceState<T> {
  return { status: 'error', data, error }
}
```

Create `apps/web/prototype/lib/useBackendResource.ts`:

```ts
import { useCallback, useEffect, useState } from 'react'
import { backendErrorMessage, backendGet } from './backendClient'
import {
  resourceFailure,
  resourceLoading,
  resourceSuccess,
  type ResourceState,
} from './backendResource'

export function useBackendResource<T>(params: {
  path: string | null
  initial: T
  auth?: boolean
  isEmpty: (value: T) => boolean
  errorMessage: string
}): ResourceState<T> & { retry: () => void } {
  const { path, initial, auth = true, isEmpty, errorMessage } = params
  const [retryKey, setRetryKey] = useState(0)
  const [state, setState] = useState<ResourceState<T>>(() => resourceLoading(initial))
  const retry = useCallback(() => setRetryKey((key) => key + 1), [])

  useEffect(() => {
    let cancelled = false
    if (!path) {
      setState(resourceSuccess(initial, isEmpty))
      return () => {
        cancelled = true
      }
    }

    setState(resourceLoading(initial))
    backendGet<T>(path, auth)
      .then((data) => {
        if (!cancelled) setState(resourceSuccess(data, isEmpty))
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState(resourceFailure(initial, backendErrorMessage(error, errorMessage)))
        }
      })

    return () => {
      cancelled = true
    }
  }, [auth, errorMessage, initial, isEmpty, path, retryKey])

  return { ...state, retry }
}
```

When calling this hook, pass module-level stable constants for `initial` and `isEmpty`; do not create arrays or callbacks inline and trigger an effect loop.

- [ ] **Step 4: Run tests and typecheck**

```powershell
pnpm exec vitest run apps/web/prototype/lib/backendResource.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```powershell
git add -- apps/web/prototype/lib/backendResource.ts apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/useBackendResource.ts
git commit -m "feat(web): distinguish backend loading empty and error states"
```

---

### Task 3: Build the Pure Editorial Bootcamp Presentation Model

**Files:**
- Create: `apps/web/prototype/lib/bootcampEditorial.ts`
- Create: `apps/web/prototype/lib/bootcampEditorial.spec.ts`
- Modify: `apps/web/prototype/lib/bootcamps.ts`
- Modify: `apps/web/prototype/lib/bootcamps.spec.ts`

**Interfaces:**
- Consumes: `Bootcamp`, `formatBootcampDate`, and backend-computed availability fields.
- Produces: `selectEditorialBootcamps`, `formatCohortDuration`, and `bootcampPrimaryAction`.

- [ ] **Step 1: Write failing presentation-model tests**

Create `apps/web/prototype/lib/bootcampEditorial.spec.ts` using the existing Bootcamp shape:

```ts
import { describe, expect, it } from 'vitest'
import type { Bootcamp } from './bootcamps'
import {
  bootcampPrimaryAction,
  formatCohortDuration,
  selectEditorialBootcamps,
} from './bootcampEditorial'

function row(id: string, overrides: Partial<Bootcamp> = {}): Bootcamp {
  return {
    state: 'UPCOMING',
    enrollmentOpen: true,
    closedReason: null,
    seatsLeft: 18,
    seatsTaken: 2,
    refundable: true,
    mentor: null,
    discordUrl: null,
    ...overrides,
    course: {
      id,
      title: `معسكر ${id}`,
      slug: id,
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 330,
      compareAtPrice: null,
      isFree: false,
      level: 'BEGINNER',
      durationMinutes: 0,
      startsAt: '2026-09-07T15:00:00.000Z',
      endsAt: '2026-10-05T15:00:00.000Z',
      seats: 20,
    },
  }
}

describe('editorial bootcamp selection', () => {
  it('features the first open upcoming or running cohort', () => {
    const ended = row('ended', { state: 'ENDED' })
    const open = row('open')
    const third = row('third')
    expect(selectEditorialBootcamps([ended, open, third])).toEqual({
      featured: open,
      supporting: [ended, third],
    })
  })

  it('falls back to the first published cohort', () => {
    const first = row('first', { state: 'ENDED', enrollmentOpen: false })
    expect(selectEditorialBootcamps([first])).toEqual({
      featured: first,
      supporting: [],
    })
  })
})

describe('editorial bootcamp copy', () => {
  it('derives cohort weeks from server dates', () => {
    expect(formatCohortDuration(row('duration'))).toBe('٤ أسابيع')
  })

  it('never fabricates duration without both dates', () => {
    const bootcamp = row('unscheduled')
    bootcamp.course.endsAt = null
    expect(formatCohortDuration(bootcamp)).toBe('المدة تُعلن قريباً')
  })

  it('uses backend closure reason for the primary action', () => {
    expect(bootcampPrimaryAction(row('open'))).toBe('اكتشف المعسكر')
    expect(
      bootcampPrimaryAction(
        row('sold', { enrollmentOpen: false, closedReason: 'SOLD_OUT', seatsLeft: 0 }),
      ),
    ).toBe('اكتملت المقاعد')
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

```powershell
pnpm exec vitest run apps/web/prototype/lib/bootcampEditorial.spec.ts
```

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the pure helpers**

Create `apps/web/prototype/lib/bootcampEditorial.ts`:

```ts
import type { Bootcamp } from './bootcamps'

export function selectEditorialBootcamps(rows: Bootcamp[]): {
  featured: Bootcamp | null
  supporting: Bootcamp[]
} {
  const featured =
    rows.find(
      (row) =>
        row.enrollmentOpen && (row.state === 'UPCOMING' || row.state === 'RUNNING'),
    ) ?? rows[0] ?? null

  return {
    featured,
    supporting: featured
      ? rows.filter((row) => row.course.id !== featured.course.id).slice(0, 2)
      : [],
  }
}

export function formatCohortDuration(bootcamp: Bootcamp): string {
  const { startsAt, endsAt } = bootcamp.course
  if (!startsAt || !endsAt) return 'المدة تُعلن قريباً'
  const start = new Date(startsAt).getTime()
  const end = new Date(endsAt).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 'المدة تُعلن قريباً'
  }
  const weeks = Math.max(1, Math.round((end - start) / (7 * 24 * 60 * 60 * 1000)))
  return `${weeks.toLocaleString('ar-SA')} أسابيع`
}

export function bootcampPrimaryAction(bootcamp: Bootcamp): string {
  if (bootcamp.enrollmentOpen) return 'اكتشف المعسكر'
  if (bootcamp.closedReason === 'SOLD_OUT') return 'اكتملت المقاعد'
  return 'أُغلق التسجيل'
}
```

Do not add browser-clock state calculations to these helpers.

- [ ] **Step 4: Extend existing display tests**

Add to `apps/web/prototype/lib/bootcamps.spec.ts`:

```ts
it('يعرض إقفال التسجيل قبل الخصم', () => {
  const closed = bootcamp({
    enrollmentOpen: false,
    closedReason: 'ENROLLMENT_CLOSED',
  })
  expect(bootcampBadge(closed)?.text).toBe('أُغلق التسجيل')
})
```

Update `bootcampBadge` before the scarcity/discount branch:

```ts
if (bootcamp.closedReason === 'ENROLLMENT_CLOSED') {
  return { text: 'أُغلق التسجيل', tone: 'gray' }
}
```

- [ ] **Step 5: Run focused tests and typecheck**

```powershell
pnpm exec vitest run apps/web/prototype/lib/bootcampEditorial.spec.ts apps/web/prototype/lib/bootcamps.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit Task 3**

```powershell
git add -- apps/web/prototype/lib/bootcampEditorial.ts apps/web/prototype/lib/bootcampEditorial.spec.ts apps/web/prototype/lib/bootcamps.spec.ts
git add -p -- apps/web/prototype/lib/bootcamps.ts
git commit -m "feat(web): add editorial bootcamp presentation model"
```

For the patch selection, stage only the `ENROLLMENT_CLOSED` display branch added by this task; leave the user's pre-existing bootcamp changes unstaged.

---

### Task 4: Produce the Approved Workshop Imagery

**Files:**
- Create: `apps/web/public/editorial/etra-workshop-hero.webp`
- Create: `apps/web/public/editorial/etra-code-fallback.webp`
- Create: `apps/web/public/editorial/etra-data-fallback.webp`
- Modify: `docs/ASSETS.md`

**Interfaces:**
- Consumes: the final approved full-page comp and its black/violet technology still-life treatment.
- Produces: a 3:2 hero source and two 4:3 programme fallbacks with embedded provenance and zero human presence.

- [ ] **Step 1: Generate the hero source with Image Gen**

Use the built-in Image Gen tool with this exact prompt and the approved comp attached as visual direction:

```text
Use case: website hero photography
Asset type: ETRA editorial homepage hero, 3:2 landscape
Primary request: a premium Saudi technology workspace still life with an open laptop showing believable code, additional monitors showing product interfaces, a paper notebook filled with product wireframes, a black ceramic cup with no visible brand, stacked technical books, and one controlled violet light across a wall of prototype notes
Style/medium: realistic editorial photography, high-fashion Arabic technology magazine, black-and-white base with restrained ETRA violet overprint
Composition/framing: wide 3:2 crop, dense working table in the lower half, usable negative space without looking empty, no marketing copy, logos, or legible brand text; code-like screen texture is allowed
Lighting/mood: low-key studio light, tactile paper detail, precise and confident
Color palette: near-black, warm paper, ETRA violet #5234B7
Constraints: absolutely no people, faces, bodies, hands, silhouettes, or human reflections; no logos, words, watermark, robots, glowing brains, cyberpunk, or stock photography gestures
```

Save the original generated output under `output/imagegen/etra-workshop-hero-source.png`, then convert it:

```powershell
New-Item -ItemType Directory -Force apps/web/public/editorial | Out-Null
ffmpeg -y -i output/imagegen/etra-workshop-hero-source.png -vf "scale=1800:1200:force_original_aspect_ratio=increase,crop=1800:1200" -c:v libwebp -quality 86 apps/web/public/editorial/etra-workshop-hero.webp
```

- [ ] **Step 2: Generate the fallback programme source**

Use the same prompt with these changed fields:

```text
Asset type: ETRA web/software programme fallback image, 4:3 landscape
Composition/framing: close crop of code screens, keyboard edge, notebook, and controlled violet light; no cup, marketing copy, logos, or legible brand text; code-like editor texture is allowed; no human presence
```

Convert:

```powershell
ffmpeg -y -i output/imagegen/etra-code-fallback-source.png -vf "scale=1200:900:force_original_aspect_ratio=increase,crop=1200:900" -c:v libwebp -quality 84 apps/web/public/editorial/etra-code-fallback.webp
```

Generate a second 4:3 fallback for data/security/mobile programmes: an empty premium desk with a data dashboard, security interface, and smartphone product UI under restrained violet light. Apply the same absolute no-human constraint and save it as `etra-data-fallback.webp`.

- [ ] **Step 3: Verify dimensions and provenance**

Run:

```powershell
ffprobe -v error -show_entries stream=width,height -of csv=p=0 apps/web/public/editorial/etra-workshop-hero.webp
ffprobe -v error -show_entries stream=width,height -of csv=p=0 apps/web/public/editorial/etra-code-fallback.webp
ffprobe -v error -show_entries stream=width,height -of csv=p=0 apps/web/public/editorial/etra-data-fallback.webp
node C:\Users\Gamer\.agents\skills\impeccable\scripts\embed-prompt.mjs --scan apps/web/public/editorial
```

Expected dimensions: `1800,1200`, `1200,900`, and `1200,900`. The bundled provenance tool does not embed metadata into WebP; for WebP assets, its generated `<image>.webp.json` sidecar plus the exact prompt in `docs/ASSETS.md` is the authoritative provenance record. A scan may still report WebP metadata as missing and must not be treated as asset failure when the matching sidecar and documentation exist.

- [ ] **Step 4: Document the assets**

Append to `docs/ASSETS.md`:

```markdown
## ETRA Editorial Platform

- `apps/web/public/editorial/etra-workshop-hero.webp` — generated for the approved 2026-08-23 editorial homepage; prompt embedded in file metadata; no human presence or third-party marks.
- `apps/web/public/editorial/etra-code-fallback.webp` — generated software-programme fallback in the same visual family; prompt embedded in file metadata; no human presence or third-party marks.
- `apps/web/public/editorial/etra-data-fallback.webp` — generated data/security/mobile fallback in the same visual family; prompt embedded in file metadata; no human presence or third-party marks.
```

- [ ] **Step 5: Commit Task 4**

```powershell
git add -- apps/web/public/editorial/etra-workshop-hero.webp apps/web/public/editorial/etra-workshop-hero.webp.json apps/web/public/editorial/etra-code-fallback.webp apps/web/public/editorial/etra-code-fallback.webp.json apps/web/public/editorial/etra-data-fallback.webp apps/web/public/editorial/etra-data-fallback.webp.json docs/ASSETS.md
git commit -m "feat(web): add ETRA editorial workshop imagery"
```

---

### Task 5: Rebuild the Public Header and Footer

**Files:**
- Create: `apps/web/prototype/layouts/public/PublicHeader.tsx`
- Create: `apps/web/prototype/layouts/public/PublicFooter.tsx`
- Create: `apps/web/prototype/layouts/public/public-shell.css`
- Modify: `apps/web/prototype/layouts/PublicLayout.tsx`
- Retire replaced public-shell rules from: `apps/web/prototype/layouts/PublicLayout.css`

**Interfaces:**
- Consumes: `Logo`, `authedCartCount`, `dashboardPathForRole`, `isEtraSessionAuthed`, `logoutEtraSession`, `readEtraRole`, `subscribeCart`.
- Produces: `<PublicHeader />` and `<PublicFooter />`; `PublicLayout` continues to render `<Outlet />` and `<PublicChatWidget />`.

- [ ] **Step 1: Add a source-contract test for the shell**

Extend `editorial-foundation.spec.ts`:

```ts
it('keeps the approved primary public navigation and removes emoji navigation', () => {
  const header = readFileSync(
    resolve(root, 'apps/web/prototype/layouts/public/PublicHeader.tsx'),
    'utf8',
  )
  for (const label of ['الرئيسية', 'المعسكرات', 'تجربة التعلّم', 'عن إترا']) {
    expect(header).toContain(label)
  }
  expect(header).not.toMatch(/[🎯🛒💳🎓🏆]/u)
})
```

- [ ] **Step 2: Run the source-contract test and verify it fails**

```powershell
pnpm exec vitest run apps/web/prototype/theme/editorial-foundation.spec.ts
```

Expected: FAIL because `PublicHeader.tsx` does not exist.

- [ ] **Step 3: Build the header with existing auth/cart truth**

Implement `PublicHeader.tsx` with these exact destinations and state rules:

```tsx
const primaryLinks = [
  { to: '/', label: 'الرئيسية', end: true },
  { to: '/bootcamps', label: 'المعسكرات' },
  { to: '/about#learning-experience', label: 'تجربة التعلّم' },
  { to: '/about', label: 'عن إترا' },
] as const
```

The component must:

```tsx
<header className="editorial-header">
  <NavLink to="/" aria-label="إترا — الرئيسية" className="editorial-header__brand">
    <Logo height={42} />
  </NavLink>
  <nav aria-label="التنقل الرئيسي">{/* primaryLinks */}</nav>
  <div className="editorial-header__actions">
    <Link to={sessionAuthed ? dashboardPathForRole(userRole) : '/login'}>
      {sessionAuthed ? 'منصتي' : 'تسجيل الدخول'}
    </Link>
    <Link to="/bootcamps" className="editorial-header__cta">استعرض المعسكرات</Link>
    {showCartButton ? <Link to="/cart" aria-label="السلة">{/* ShoppingBag + real count */}</Link> : null}
  </div>
</header>
```

Use `Menu`, `X`, and `ShoppingBag` from `lucide-react` for the mobile drawer. The drawer opens from a real button with `aria-expanded`, closes on route change, and contains the same links and actions. Do not add a search bar to the masthead.

- [ ] **Step 4: Build the restrained footer**

`PublicFooter.tsx` must preserve:

- Terms `/terms`
- Privacy `/privacy`
- Platform links `/`, `/about`, `/store/products`, `/bootcamps`, `/blog`
- Email `etrahub@gmail.com`
- WhatsApp `+966 55 145 9985`
- Existing social destinations

Use Lucide icons and a warm-paper/ink footer with one violet rule. Do not use a full-height purple gradient or rounded cards.

- [ ] **Step 5: Compose the shell**

Reduce `PublicLayout.tsx` to this responsibility:

```tsx
export function PublicLayout() {
  const location = useLocation()
  const isDashboardPath =
    location.pathname.startsWith('/student') ||
    location.pathname.startsWith('/mentor') ||
    location.pathname.startsWith('/ambassador') ||
    location.pathname.startsWith('/admin')
  const hidePublicFooter = AUTH_NO_FOOTER_PATHS.has(location.pathname) || isDashboardPath

  return (
    <div className="public-layout">
      {!isDashboardPath ? <PublicHeader /> : null}
      <main className="public-main"><Outlet /></main>
      {!hidePublicFooter ? <PublicFooter /> : null}
      <PublicChatWidget />
    </div>
  )
}
```

Import `./public/public-shell.css`. Remove only the replaced header/footer rules from `PublicLayout.css`; leave any still-used compatibility selectors until `rg` proves they have no consumers.

- [ ] **Step 6: Run tests, lint, and typecheck**

```powershell
pnpm exec vitest run apps/web/prototype/theme/editorial-foundation.spec.ts
pnpm --filter @etra/web lint
pnpm --filter @etra/web typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit Task 5**

```powershell
git add -- apps/web/prototype/layouts/public apps/web/prototype/layouts/PublicLayout.tsx apps/web/prototype/layouts/PublicLayout.css apps/web/prototype/theme/editorial-foundation.spec.ts
git commit -m "feat(web): rebuild public editorial shell"
```

---

### Task 6: Build the Approved Homepage

**Files:**
- Create: `apps/web/prototype/pages/editorial/LandingPage.tsx`
- Create: `apps/web/prototype/pages/editorial/BootcampProgramme.tsx`
- Create: `apps/web/prototype/pages/editorial/BootcampResourceState.tsx`
- Create: `apps/web/prototype/pages/editorial/landing-editorial.css`
- Modify: `apps/web/prototype/AppRoutes.tsx`
- Modify: `apps/web/prototype/pages/publicScreens.tsx`
- Modify: `apps/web/prototype/pages/landing-shaguf.css`

**Interfaces:**
- Consumes: `useBackendResource<Bootcamp[]>`, `useBackendResource<PublicCoursePage>`, `selectEditorialBootcamps`, `formatBootcampDate`, `formatCohortDuration`, `bootcampBadge`, `/courses/bootcamps`, and `/courses?pageSize=24`.
- Produces: `LandingPage`, `BootcampProgramme`, and reusable resource-state UI.

- [ ] **Step 1: Add a homepage content contract test**

Create `apps/web/prototype/pages/editorial/landing-content.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const file = resolve(import.meta.dirname, 'LandingPage.tsx')

describe('approved ETRA homepage content', () => {
  it('introduces ETRA before rendering live bootcamps', () => {
    const source = readFileSync(file, 'utf8')
    const aboutIndex = source.indexOf('تعلّم التقنية بمسار واضح')
    const bootcampIndex = source.indexOf('المعسكرات القادمة')
    expect(aboutIndex).toBeGreaterThan(-1)
    expect(bootcampIndex).toBeGreaterThan(aboutIndex)
  })

  it('uses the real public bootcamp endpoint and no fake trust claims', () => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain("path: '/courses/bootcamps'")
    expect(source).toContain("path: '/courses?pageSize=24'")
    expect(source).not.toContain('آلاف المتعلّمين')
    expect(source).not.toContain('★★★★★')
    expect(source).not.toContain('avatarUrl')
  })

  it('keeps the approved full-page section order', () => {
    const source = readFileSync(file, 'utf8')
    const ordered = [
      'المؤشرات الحية',
      'المسارات الاحترافية',
      'كيف نتعلّم في إترا؟',
      'الدورات والمعسكرات',
      'مرشدين ممارسين',
      'إترا للشركات',
      'تجارب متعلمي إترا',
      'جاهز تبدأ رحلتك التقنية؟',
    ]
    let cursor = -1
    for (const label of ordered) {
      const next = source.indexOf(label)
      expect(next).toBeGreaterThan(cursor)
      cursor = next
    }
  })
})
```

- [ ] **Step 2: Run the test and verify it fails**

```powershell
pnpm exec vitest run apps/web/prototype/pages/editorial/landing-content.spec.ts
```

Expected: FAIL because `LandingPage.tsx` does not exist.

- [ ] **Step 3: Implement the reusable resource state**

`BootcampResourceState.tsx` accepts:

```ts
type Props = {
  status: 'loading' | 'empty' | 'error'
  error?: string | null
  onRetry?: () => void
}
```

Render three layout-stable editorial states:

- `loading`: three ruled rows with `aria-label="جارٍ تحميل المعسكرات"`.
- `empty`: `لا توجد معسكرات معلنة الآن — سنعرض الدفعة القادمة هنا فور نشرها.`
- `error`: the backend error plus a real `button` labeled `إعادة المحاولة`.

- [ ] **Step 4: Implement the shared editorial programme**

`BootcampProgramme.tsx` accepts:

```ts
type Props = {
  bootcamp: Bootcamp
  variant: 'featured' | 'supporting' | 'list'
}
```

It renders:

- `course.thumbnailUrl ?? '/editorial/etra-workshop-fallback.webp'`
- title and short description
- `formatBootcampDate(course.startsAt)`
- `formatCohortDuration(bootcamp)`
- seats only when `seatsLeft !== null`
- `bootcampBadge(bootcamp)`
- a `<Link to={`/bootcamps/${course.slug}`}>` using `bootcampPrimaryAction(bootcamp)`

Closed actions remain links to details for explanation, but must not look like enabled purchase buttons.

- [ ] **Step 5: Implement the homepage order and real data**

`LandingPage.tsx` begins:

```tsx
const NO_BOOTCAMPS: Bootcamp[] = []
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0

export function LandingPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: '/courses/bootcamps',
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: 'تعذّر تحميل المعسكرات. حاول مجدداً.',
  })
  const courses = useBackendResource<PublicCoursePage>({
    path: '/courses?pageSize=24',
    initial: EMPTY_COURSE_PAGE,
    auth: false,
    isEmpty: (page) => page.items.length === 0,
    errorMessage: 'تعذّر تحميل الدورات. حاول مجدداً.',
  })
  const { featured, supporting } = selectEditorialBootcamps(bootcamps.data)
```

Define `PublicCourse` locally with only the sanitized public fields consumed by the page: `id`, `title`, `slug`, `shortDescription`, `thumbnailUrl`, `price`, `isFree`, `level`, `durationMinutes`, and optional `category.name`. Do not type or consume private course fields.

The JSX order must be:

1. `<section className="editorial-intro" aria-labelledby="etra-intro-title">`
2. `<p className="editorial-index">01 / عن إترا</p>`
3. approved headline and definition copy
4. primary link `/bootcamps`; secondary link `/about`
5. hero image `/editorial/etra-workshop-hero.webp`
6. manifesto strip: `تعلّم مباشر`, `مراجعة من المرشد`, `مشروع تطبيقي`
7. `<section className="editorial-bootcamps" aria-labelledby="home-bootcamps-title">`
8. `<p className="editorial-index">02 / المعسكرات القادمة</p>`
9. real resource state or featured/supporting programmes
10. live indicator strip: published bootcamp count from successful bootcamp data, course total from `PublicCoursePage.total`, unique mentor count derived from bootcamp mentors, and an unavailable marker for community size because no public aggregate exists; never fabricate counts
11. professional tracks derived from unique `course.category.name` values; when no categories exist, show one honest preparation state instead of six invented tracks
12. four numbered learning steps
13. published courses and bootcamps with real state, date, duration, price, and seats; images use only `etra-code-fallback.webp` or `etra-data-fallback.webp` by deterministic category/level mapping. Do not render raw `thumbnailUrl` because no public media-approval invariant exists yet.
14. verified mentor records deduplicated from `bootcamp.mentor`, rendered as name, specialization context, and geometric initials without `avatarUrl` or any `<img>`
15. ETRA for companies CTA
16. approved learner reviews only; because no public reviews endpoint exists in this plan, render the honest empty state «سننشر تجارب موثقة هنا فور اعتمادها» and no quote/name/rating
17. closing CTA and the full public footer

- [ ] **Step 6: Match the approved composition in CSS**

In `landing-editorial.css`, implement:

```css
.editorial-intro__grid {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  min-height: min(720px, calc(100vh - 84px));
  border-block-end: 1px solid var(--etra-public-rule);
}

.editorial-intro__title {
  max-width: 8.5ch;
  font-size: clamp(56px, 7.2vw, 112px);
  font-weight: 800;
  line-height: 0.98;
  letter-spacing: -0.045em;
}

.editorial-intro__media img {
  width: 100%;
  height: 100%;
  min-height: 540px;
  object-fit: cover;
  filter: saturate(0.2) contrast(1.05);
}

.editorial-bootcamps__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(260px, 0.65fr);
  border-block: 1px solid var(--etra-public-rule);
}
```

At `max-width: 820px`, use one column, title `clamp(44px, 13vw, 72px)`, image min-height `340px`, actions stacked, and programme entries separated by rules. Do not shrink the desktop grid as a single object.

- [ ] **Step 7: Route to the new page without losing other exports**

In `AppRoutes.tsx`:

```ts
import { LandingPage } from './pages/editorial/LandingPage'
```

Remove `LandingPage` from the `publicScreens` grouped import only. In `publicScreens.tsx`, remove the old landing component and only the constants used exclusively by it. Confirm no other exported page uses the removed symbols with:

```powershell
rg -n "heroPhoneTeachers|landingProgramCards|howItWorksSteps|faqItems" apps/web/prototype/pages/publicScreens.tsx
```

Expected: no matches after removal.

- [ ] **Step 8: Run tests, lint, typecheck, and build**

```powershell
pnpm exec vitest run apps/web/prototype/pages/editorial/landing-content.spec.ts apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/bootcampEditorial.spec.ts
pnpm --filter @etra/web lint
pnpm --filter @etra/web typecheck
pnpm --filter @etra/web build
```

Expected: PASS; `/` builds and the SPA route table remains intact.

- [ ] **Step 9: Commit Task 6**

```powershell
git add -- apps/web/prototype/pages/editorial apps/web/prototype/pages/publicScreens.tsx apps/web/prototype/pages/landing-shaguf.css
git add -p -- apps/web/prototype/AppRoutes.tsx
git commit -m "feat(web): build approved ETRA editorial homepage"
```

For `AppRoutes.tsx`, stage only the new `LandingPage` import adjustment; keep the user's pre-existing bootcamp/admin route hunks unstaged.

---

### Task 7: Rebuild Bootcamp Listing and Detail While Preserving Checkout

**Files:**
- Modify: `apps/web/prototype/pages/bootcampScreens.tsx`
- Modify: `apps/web/prototype/pages/bootcamps.css`
- Reuse: `apps/web/prototype/pages/editorial/BootcampProgramme.tsx`
- Reuse: `apps/web/prototype/pages/editorial/BootcampResourceState.tsx`
- Modify: `apps/web/prototype/lib/bootcamps.spec.ts`

**Interfaces:**
- Consumes: existing `addCourseToCart`, `isEtraSessionAuthed`, `backendPost('/payments/course')`, and public bootcamp endpoints.
- Produces: editorial `/bootcamps` and `/bootcamps/:slug` without changing their URLs or commerce behavior.

- [ ] **Step 1: Add CTA-state tests before changing JSX**

Add to `bootcamps.spec.ts`:

```ts
import { bootcampPrimaryAction } from './bootcampEditorial'

it('لا يعرض دعوة شراء لمعسكر مغلق', () => {
  expect(
    bootcampPrimaryAction(
      bootcamp({ enrollmentOpen: false, closedReason: 'ENROLLMENT_CLOSED' }),
    ),
  ).toBe('أُغلق التسجيل')
})
```

- [ ] **Step 2: Run the focused test**

```powershell
pnpm exec vitest run apps/web/prototype/lib/bootcamps.spec.ts
```

Expected: PASS after Task 3; this locks behavior before the visual rewrite.

- [ ] **Step 3: Replace silent fetch fallback on `/bootcamps`**

Replace `useBackendData` with:

```tsx
const resource = useBackendResource<Bootcamp[]>({
  path: '/courses/bootcamps',
  initial: NO_BOOTCAMPS,
  auth: false,
  isEmpty: isEmptyBootcamps,
  errorMessage: 'تعذّر تحميل المعسكرات. حاول مجدداً.',
})
```

Render:

- editorial heading `معسكرات حيّة، ومشاريع تُعرض.`
- a short explanation of live sessions and mentor review
- `BootcampResourceState` for loading/empty/error
- `BootcampProgramme variant="list"` for success

- [ ] **Step 4: Give detail loading/error/not-found distinct states**

Use `useBackendResource<Bootcamp | null>` with `isEmpty: (value) => value === null`. Because a 404 and a network error are different, update the hook call to display backend 404 text when `BackendError.status === 404`; do not label every failure as loading.

The detail order is:

1. back link to `/bootcamps`
2. index/status line
3. title and description
4. image
5. dates, mentor, seats, price, and refund rule
6. one primary action

- [ ] **Step 5: Preserve exact commerce behavior**

Keep these existing branches unchanged in meaning:

```ts
if (!isEtraSessionAuthed()) {
  navigate(`/login?next=${encodeURIComponent(`/bootcamps/${course.slug}`)}`)
  return
}
```

```ts
const checkout = await backendPost<{ paymentUrl: string }>('/payments/course', {
  courseId: course.id,
})
window.location.href = checkout.paymentUrl
```

The list may still add to cart if that is the current product decision; the detail CTA remains direct payment. Disabled closed/sold-out buttons must expose the server reason in visible text.

- [ ] **Step 6: Implement the list/detail CSS from the selected world**

Use one uneven editorial grid at desktop and a single ruled column on mobile. Required CSS floor:

```css
.bootcamps-page,
.bootcamp-detail {
  background: var(--etra-public-paper);
  color: var(--etra-public-ink);
}

.bootcamps-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(300px, 0.85fr);
  border-block: 1px solid var(--etra-public-rule);
}

.bootcamp-detail__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(320px, 0.75fr);
  gap: clamp(28px, 5vw, 72px);
}

@media (max-width: 820px) {
  .bootcamps-grid,
  .bootcamp-detail__grid { grid-template-columns: 1fr; }
  .bootcamp-detail__side { position: static; }
}
```

Remove hover lift, large rounded cards, pill badges, and decorative shadows from this surface.

- [ ] **Step 7: Run web verification**

```powershell
pnpm exec vitest run apps/web/prototype/lib/bootcamps.spec.ts apps/web/prototype/lib/bootcampEditorial.spec.ts apps/web/prototype/lib/backendResource.spec.ts
pnpm --filter @etra/web lint
pnpm --filter @etra/web typecheck
pnpm --filter @etra/web build
```

Expected: PASS.

- [ ] **Step 8: Commit Task 7**

```powershell
git add -- apps/web/prototype/pages/bootcampScreens.tsx apps/web/prototype/pages/bootcamps.css apps/web/prototype/lib/bootcamps.spec.ts
git commit -m "feat(web): redesign public bootcamp journey"
```

---

### Task 8: Harden Anonymous Course and Bootcamp API Contracts

**Files:**
- Create: `apps/api/src/modules/courses/bootcamps.service.spec.ts`
- Create: `apps/api/src/modules/courses/courses.service.spec.ts`
- Modify: `apps/api/src/modules/courses/bootcamps.service.ts`
- Modify: `apps/api/src/modules/courses/courses.service.ts`

**Interfaces:**
- Consumes: Prisma `Course`, `evaluateBootcamp`, and existing role-specific service methods.
- Produces: anonymous bootcamp and published-course views with no nested or top-level `discordUrl`, `createdById`, or payment-provider identifiers; enrolled/admin/mentor views retain authorized private data.

- [ ] **Step 1: Write the failing privacy test**

Create `apps/api/src/modules/courses/bootcamps.service.spec.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import { BootcampsService } from './bootcamps.service'

const course = {
  id: 'course-1',
  title: 'معسكر المنتجات',
  slug: 'product-bootcamp',
  kind: 'BOOTCAMP',
  status: 'PUBLISHED',
  startsAt: new Date('2026-09-07T15:00:00.000Z'),
  endsAt: new Date('2026-10-05T15:00:00.000Z'),
  enrollmentClosesAt: null,
  seats: 20,
  discordUrl: 'https://discord.gg/private',
  mentor: null,
} as const

function service() {
  const prisma = {
    course: {
      findMany: vi.fn().mockResolvedValue([course]),
      findFirst: vi.fn().mockResolvedValue(course),
    },
    enrollment: {
      groupBy: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  }
  return { prisma, bootcamps: new BootcampsService(prisma as never) }
}

describe('BootcampsService public privacy', () => {
  it('does not expose a join link anywhere in the anonymous list', async () => {
    const { bootcamps } = service()
    const [view] = await bootcamps.listPublished()
    expect(view?.discordUrl).toBeNull()
    expect(view?.course).not.toHaveProperty('discordUrl')
  })

  it('does not expose a join link to an anonymous detail viewer', async () => {
    const { bootcamps } = service()
    const view = await bootcamps.getBySlug('product-bootcamp')
    expect(view.discordUrl).toBeNull()
    expect(view.course).not.toHaveProperty('discordUrl')
  })
})
```

- [ ] **Step 2: Run the test and verify the leak fails**

```powershell
pnpm exec vitest run apps/api/src/modules/courses/bootcamps.service.spec.ts
```

Expected: FAIL because the current nested `course` object still contains `discordUrl`.

- [ ] **Step 3: Sanitize private fields according to authorization**

Change the view type and mapper so anonymous views omit the nested secret:

```ts
type BootcampCourseView = Omit<Course, 'discordUrl'> & { discordUrl?: string | null };

export interface BootcampView extends BootcampAvailability {
  course: BootcampCourseView;
  seatsTaken: number;
  mentor: { id: string; fullName: string; avatarUrl: string | null } | null;
  discordUrl: string | null;
}
```

Replace `toView` with:

```ts
private toView(
  course: Course & { mentor: BootcampView['mentor'] },
  seatsTaken: number,
  canSeePrivate: boolean,
): BootcampView {
  const { mentor, discordUrl, ...publicCourse } = course;
  return {
    ...evaluateBootcamp(course, seatsTaken),
    course: canSeePrivate ? { ...publicCourse, discordUrl } : publicCourse,
    seatsTaken,
    mentor,
    discordUrl: canSeePrivate ? discordUrl : null,
  };
}
```

Do not change `listForAdmin`, `listForMentor`, `listMine`, or `enrolledDetail` call sites that already pass `true`.

- [ ] **Step 4: Add an authorized-view regression test**

Add:

```ts
it('keeps the private link for an enrolled viewer', async () => {
  const { prisma, bootcamps } = service()
  prisma.enrollment.findFirst.mockResolvedValue({ id: 'enrollment-1' } as never)
  const view = await bootcamps.getBySlug('product-bootcamp', 'student-1')
  expect(view.discordUrl).toBe('https://discord.gg/private')
  expect(view.course).toHaveProperty('discordUrl', 'https://discord.gg/private')
})
```

- [ ] **Step 5: Run API tests and typecheck**

```powershell
pnpm exec vitest run apps/api/src/modules/courses/bootcamps.service.spec.ts apps/api/src/modules/courses/bootcamp-status.spec.ts apps/api/src/modules/payments/payments.service.spec.ts
pnpm --filter @etra/api typecheck
```

Expected: PASS.

- [ ] **Step 6: Add public course list/detail privacy tests and sanitize their projection**

In `courses.service.spec.ts`, prove that anonymous `list()` and `findBySlug()` results omit `discordUrl`, `createdById`, and `streampayProductId` while preserving the public fields consumed by cards and detail pages (`id`, `title`, `slug`, `thumbnailUrl`, `price`, `isFree`, `level`, `category`, dates, duration, and seat count). Run the test before implementation and confirm it fails on the current raw Prisma result.

Implement one shared private-field omission helper or explicit public mapper in `courses.service.ts`; do not change admin/mentor service methods or the purchased bootcamp detail contract.

Run:

```powershell
pnpm exec vitest run apps/api/src/modules/courses/courses.service.spec.ts apps/api/src/modules/courses/bootcamps.service.spec.ts
pnpm --filter @etra/api typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit Task 8**

```powershell
git add -- apps/api/src/modules/courses/bootcamps.service.ts apps/api/src/modules/courses/bootcamps.service.spec.ts apps/api/src/modules/courses/courses.service.ts apps/api/src/modules/courses/courses.service.spec.ts
git commit -m "fix(api): protect private course and bootcamp fields"
```

---

### Task 9: Visual Reproduction, Responsive QA, and Design Documentation

**Files:**
- Create during verification: `.impeccable/review/hero-repro.png`
- Create during verification: `.impeccable/review/desktop.png`
- Create during verification: `.impeccable/review/mobile.png`
- Create: `apps/web/DESIGN.md`
- Modify if visual fixes require it: files from Tasks 1, 5, 6, and 7 only.

**Interfaces:**
- Consumes: approved comp, working frontend/API, and all focused task tests.
- Produces: verified desktop/mobile implementation and the child-app design authority.

- [ ] **Step 1: Run the complete non-E2E verification set**

```powershell
pnpm exec vitest run apps/web/prototype/theme/editorial-foundation.spec.ts apps/web/prototype/lib/backendResource.spec.ts apps/web/prototype/lib/bootcampEditorial.spec.ts apps/web/prototype/lib/bootcamps.spec.ts apps/web/prototype/pages/editorial/landing-content.spec.ts apps/api/src/modules/courses/bootcamps.service.spec.ts apps/api/src/modules/courses/bootcamp-status.spec.ts apps/api/src/modules/payments/payments.service.spec.ts
pnpm --filter @etra/web lint
pnpm --filter @etra/web typecheck
pnpm --filter @etra/api typecheck
pnpm --filter @etra/web build
```

Expected: PASS.

- [ ] **Step 2: Start the real web/API stack with bootcamp demo data**

Use the existing environment and seed script; do not reset a database that contains user data. On a disposable local development database only:

```powershell
pnpm --filter @etra/api db:generate
node apps/api/scripts/seed-bootcamp-demo.mjs
pnpm --parallel --filter @etra/api --filter @etra/web dev
```

Expected: API on `http://localhost:4000`, web on `http://localhost:3000`, and at least three published bootcamps returned from `/api/courses/bootcamps`.

- [ ] **Step 3: Reproduce the approved first viewport before inspecting later sections**

Capture `/` at 1440×1024 after fonts and images settle. Save it as `.impeccable/review/hero-repro.png`. Compare beside:

`docs/superpowers/specs/assets/2026-08-23-etra-editorial-platform-approved.png` (the final full-page, no-human revision)

One batched fix pass must address:

- title scale and line breaks
- image crop and violet treatment
- header density
- exact fold where `02 / المعسكرات القادمة` becomes visible
- rule alignment and section proportions
- Thmanyah weight and Arabic shaping

- [ ] **Step 4: Capture desktop and mobile in one inspection round**

Capture:

- `/` at 1440×1024 → `.impeccable/review/desktop.png`
- `/` at 390×844 → `.impeccable/review/mobile.png`
- `/bootcamps` at both widths
- one `/bootcamps/:slug` at both widths

Validate every file visually before continuing: no blank state, wrong route, half-loaded image, clipped text, horizontal scroll, or hidden CTA.

- [ ] **Step 5: Run the Impeccable mechanical detector once**

```powershell
node C:\Users\Gamer\.agents\skills\impeccable\scripts\detect.mjs --json apps/web/prototype/theme/public-editorial.css apps/web/prototype/layouts/public apps/web/prototype/pages/editorial apps/web/prototype/pages/bootcampScreens.tsx apps/web/prototype/pages/bootcamps.css
```

Expected: JSON output. Fix mechanical findings in one batch; do not run the detector a second time.

- [ ] **Step 6: Run the finish review required by Impeccable**

Use the `impeccable_finish_reviewer` with no inherited conversation history and pass:

- original user request
- approved design/spec paths
- changed artifact paths
- `.impeccable/review/hero-repro.png`
- `.impeccable/review/desktop.png`
- `.impeccable/review/mobile.png`
- detector output
- `C:\Users\Gamer\.agents\skills\impeccable\reference\craft-floor.md`

Act on its exact disposition (`recapture`, `rebuild`, `fix`, or `ship`) within the skill's bounded review budget.

- [ ] **Step 7: Write the built design authority**

After the final visual correction, create `apps/web/DESIGN.md` documenting only what actually shipped:

```markdown
# ETRA Platform Editorial Design System

## Product Mode
Public marketing and discovery surfaces persuade; authenticated dashboards operate.

## Visual Thesis
An Arabic technology magazine becomes a working studio. Warm paper, near-black ink, precise rules, real programme data, and one decisive ETRA violet accent replace generic SaaS cards and gradients.

## Typography
Thmanyah Sans 300/400/500/700/800 is the UI and display family. Display lines are short, heavy, and editorial; body copy remains 16–18px with natural Arabic line height.

## Public Tokens
Use the `--etra-public-*` variables in `prototype/theme/public-editorial.css`. Corners are 4–12px; shadows are exceptional; rules and alignment provide separation.

## Imagery
Use ETRA-owned or generated technology still-life photography with no human presence, restrained violet treatment, and embedded provenance. Never use photographic avatars, people, hands, silhouettes, reflections, robots, glowing brains, fake profiles, or stock-photo gestures.

## Components
The public header is compact and task-focused. Programme entries use uneven editorial composition. Dashboards inherit typography and tokens later but keep operational density.

## Motion and Accessibility
Use one restrained opacity/translate entrance sequence; disable it under reduced motion. Maintain visible focus, RTL semantics, AA contrast, and mobile recomposition.
```

- [ ] **Step 8: Run final verification after documentation**

```powershell
pnpm exec vitest run
pnpm lint
pnpm typecheck
pnpm build
git diff --check
```

Expected: all commands PASS. If repository-wide tests require unavailable external services, record the exact failing command and run every focused test above successfully; do not describe an unrun suite as passing.

- [ ] **Step 9: Commit the verified subsystem**

```powershell
git add -- apps/web/DESIGN.md .impeccable/review/hero-repro.png .impeccable/review/desktop.png .impeccable/review/mobile.png
git status --short
git commit -m "feat: ship ETRA editorial home and bootcamp experience"
```

If the finish reviewer required corrections after the earlier task commits, stage each corrected file with `git add -p -- <exact-file>` and select only the review-fix hunks. Before committing, confirm `git diff --cached --name-only` includes only Task 9 documentation, evidence, and review-fix hunks, while the user's unrelated pre-existing modifications remain unstaged.

---

## Completion Checkpoint

Plan 1 is complete only when:

- `/` matches the approved editorial composition at 1440×1024.
- the first viewport defines ETRA and the bootcamp heading is visible at the fold.
- `/bootcamps` and `/bootcamps/:slug` use real backend data with distinct loading/empty/error states.
- checkout, login redirect, sold-out/closed states, refunds, and private links preserve backend truth.
- anonymous API responses contain no private join link at any nesting level.
- desktop and mobile evidence has passed the bounded finish review.
- `apps/web/DESIGN.md` records the world that actually shipped.
