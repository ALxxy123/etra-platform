# ETRA Presentation Visual Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the existing 28-slide Day 01 presentation as a polished white executive deck using the locally hosted Alexandria font, one unique explanatory illustration per slide, restrained motion, and reliable browser/PDF output without changing the learning sequence or presentation controls.

**Architecture:** Keep the current presentation engine, slide manifest, navigation, scaling, fullscreen, and print pipeline. Replace the presentation-only visual layer with a single light `SlideFrame`, a typed illustration manifest, a reusable `SlideIllustration` component, six editorial layout patterns, and locally stored SVG/font assets. Enforce the redesign through source-level Vitest tests, responsive browser captures, and a 28-page PDF inspection.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5.7, CSS, Vitest, Playwright/browser capture tooling already used by the repository, local SVG assets from unDraw, locally hosted Alexandria variable WOFF2.

## Global Constraints

- Work directly on `main`, as explicitly requested. Do not create a worktree or feature branch.
- Preserve all unrelated modified and untracked files shown by `git status`; stage only files named by the current task.
- Keep the Day 01 route at `/presentation/day-01` and preserve all 28 slide numbers, titles, ordering, keyboard navigation, controls, fullscreen behavior, and print entry points.
- Do not edit platform pages outside `apps/web/app/presentation/day-01`, `apps/web/components/presentation`, `apps/web/presentation/day01`, and the presentation stylesheet unless this plan names the file explicitly.
- Keep every slide background `#FFFFFF`. Purple is an accent only and must not occupy more than 15% of any slide.
- Use Alexandria for all presentation text. Do not make runtime font or illustration requests.
- Use a unique locally stored SVG illustration for every slide; do not hotlink and do not repeat the same source artwork.
- Keep instructional meaning intact. Shorten wording only when required to prevent wrapping or clipping.
- Every task follows red-green-refactor: add or tighten a focused test, observe the expected failure, implement the smallest coherent change, then rerun the focused test.
- Use `apply_patch` for hand-authored edits. Asset downloads and deterministic SVG/font optimization commands may write generated/binary assets directly.
- Commit after each completed task using the exact commit message shown, staging only the files listed in that task.

---

### Task 1: Add the local Alexandria typography foundation

**Files:**

- Create: `apps/web/fonts/alexandria/Alexandria-VariableFont_wght.woff2`
- Create: `apps/web/fonts/alexandria/OFL.txt`
- Modify: `apps/web/app/presentation/day-01/layout.tsx`
- Create: `apps/web/presentation/day01/presentation-assets.spec.ts`

- [ ] **Step 1: Add a failing local-font contract test**

Create `apps/web/presentation/day01/presentation-assets.spec.ts` with a source-level check that is independent of browser font availability:

```ts
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const layoutPath = resolve(root, 'apps/web/app/presentation/day-01/layout.tsx')
const fontPath = resolve(
  root,
  'apps/web/fonts/alexandria/Alexandria-VariableFont_wght.woff2',
)
const licensePath = resolve(root, 'apps/web/fonts/alexandria/OFL.txt')

describe('Day 01 presentation assets', () => {
  it('loads Alexandria locally for the presentation route', () => {
    const layout = readFileSync(layoutPath, 'utf8')

    expect(layout).toContain("import localFont from 'next/font/local'")
    expect(layout).toContain('Alexandria-VariableFont_wght.woff2')
    expect(layout).toContain("variable: '--font-presentation'")
    expect(existsSync(fontPath)).toBe(true)
    expect(existsSync(licensePath)).toBe(true)
  })
})
```

- [ ] **Step 2: Run the focused test and confirm the expected failure**

Run:

```powershell
pnpm vitest run apps/web/presentation/day01/presentation-assets.spec.ts
```

Expected: failure because the route layout does not import `next/font/local` and the Alexandria files do not exist.

- [ ] **Step 3: Add the official font files**

Download the Alexandria variable Latin/Arabic WOFF2 and its SIL Open Font License from the official Google Fonts Alexandria family repository. Save them under the exact paths above. Verify the font file is non-empty and the license contains `SIL OPEN FONT LICENSE`:

```powershell
Get-Item 'apps/web/fonts/alexandria/Alexandria-VariableFont_wght.woff2' | Select-Object Name,Length
Select-String -Path 'apps/web/fonts/alexandria/OFL.txt' -Pattern 'SIL OPEN FONT LICENSE'
```

Expected: a non-zero font length and one license match.

- [ ] **Step 4: Scope the font to the presentation route**

Replace the route layout with:

```tsx
import localFont from 'next/font/local'
import '../../../styles/presentation.css'

const alexandria = localFont({
  src: '../../../fonts/alexandria/Alexandria-VariableFont_wght.woff2',
  variable: '--font-presentation',
  display: 'swap',
  weight: '100 900',
})

export default function DayOnePresentationLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <div className={alexandria.variable}>{children}</div>
}
```

- [ ] **Step 5: Run the focused test and typecheck**

Run:

```powershell
pnpm vitest run apps/web/presentation/day01/presentation-assets.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: both commands pass.

- [ ] **Step 6: Commit only the typography foundation**

```powershell
git add -- 'apps/web/fonts/alexandria/Alexandria-VariableFont_wght.woff2' 'apps/web/fonts/alexandria/OFL.txt' 'apps/web/app/presentation/day-01/layout.tsx' 'apps/web/presentation/day01/presentation-assets.spec.ts'
git commit -m "feat(web): add Alexandria presentation typography"
```

---

### Task 2: Build the 28-item illustration asset set and typed manifest

**Files:**

- Create: `apps/web/public/illustrations/day-01/01-product-roadmap.svg`
- Create: `apps/web/public/illustrations/day-01/02-clear-goal.svg`
- Create: `apps/web/public/illustrations/day-01/03-build-idea.svg`
- Create: `apps/web/public/illustrations/day-01/04-idea-to-product.svg`
- Create: `apps/web/public/illustrations/day-01/05-online-consulting.svg`
- Create: `apps/web/public/illustrations/day-01/06-problem-solving.svg`
- Create: `apps/web/public/illustrations/day-01/07-team-workshop.svg`
- Create: `apps/web/public/illustrations/day-01/08-target-user.svg`
- Create: `apps/web/public/illustrations/day-01/09-value-delivery.svg`
- Create: `apps/web/public/illustrations/day-01/10-mvp-launch.svg`
- Create: `apps/web/public/illustrations/day-01/11-focused-solution.svg`
- Create: `apps/web/public/illustrations/day-01/12-reduce-scope.svg`
- Create: `apps/web/public/illustrations/day-01/13-core-features.svg`
- Create: `apps/web/public/illustrations/day-01/14-decision-checklist.svg`
- Create: `apps/web/public/illustrations/day-01/15-ai-advisor.svg`
- Create: `apps/web/public/illustrations/day-01/16-structured-prompt.svg`
- Create: `apps/web/public/illustrations/day-01/17-prd-document.svg`
- Create: `apps/web/public/illustrations/day-01/18-document-structure.svg`
- Create: `apps/web/public/illustrations/day-01/19-user-journey.svg`
- Create: `apps/web/public/illustrations/day-01/20-site-map.svg`
- Create: `apps/web/public/illustrations/day-01/21-connected-data.svg`
- Create: `apps/web/public/illustrations/day-01/22-quality-check.svg`
- Create: `apps/web/public/illustrations/day-01/23-task-plan.svg`
- Create: `apps/web/public/illustrations/day-01/24-product-pitch.svg`
- Create: `apps/web/public/illustrations/day-01/25-deliverables.svg`
- Create: `apps/web/public/illustrations/day-01/26-ready-to-build.svg`
- Create: `apps/web/public/illustrations/day-01/27-next-day.svg`
- Create: `apps/web/public/illustrations/day-01/28-human-ai-future.svg`
- Create: `apps/web/presentation/day01/illustrations.ts`
- Create: `apps/web/presentation/day01/illustrations.spec.ts`

- [ ] **Step 1: Define the failing illustration manifest contract**

Create `apps/web/presentation/day01/illustrations.spec.ts`:

```ts
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { day01Illustrations, getDay01Illustration } from './illustrations'

describe('Day 01 illustration manifest', () => {
  it('maps every slide to one unique local SVG', () => {
    expect(day01Illustrations).toHaveLength(28)
    expect(day01Illustrations.map((item) => item.slide)).toEqual(
      Array.from({ length: 28 }, (_, index) => index + 1),
    )
    expect(new Set(day01Illustrations.map((item) => item.src)).size).toBe(28)
    expect(day01Illustrations.every((item) => item.src.startsWith('/illustrations/day-01/'))).toBe(
      true,
    )
    expect(day01Illustrations.every((item) => item.src.endsWith('.svg'))).toBe(true)
  })

  it('provides meaningful Arabic alt text and a supported motion', () => {
    expect(day01Illustrations.every((item) => item.alt.trim().length >= 8)).toBe(true)
    expect(
      day01Illustrations.every((item) => ['float', 'drift', 'pulse', 'none'].includes(item.motion)),
    ).toBe(true)
  })

  it('stores every declared SVG in the public directory', () => {
    for (const item of day01Illustrations) {
      const filePath = resolve(process.cwd(), 'apps/web/public', item.src.slice(1))
      expect(existsSync(filePath), item.src).toBe(true)
    }
  })

  it('returns the requested slide and rejects an invalid number', () => {
    expect(getDay01Illustration(15).slide).toBe(15)
    expect(() => getDay01Illustration(0)).toThrow('Missing Day 01 illustration for slide 0')
  })
})
```

- [ ] **Step 2: Run the test and confirm the expected module failure**

```powershell
pnpm vitest run apps/web/presentation/day01/illustrations.spec.ts
```

Expected: failure because `illustrations.ts` does not exist.

- [ ] **Step 3: Add the typed illustration manifest**

Create `apps/web/presentation/day01/illustrations.ts` with these public types and a 28-entry literal array:

```ts
export type IllustrationMotion = 'float' | 'drift' | 'pulse' | 'none'
export type IllustrationPlacement = 'start' | 'end' | 'center' | 'spot'

export type Day01Illustration = {
  slide: number
  src: string
  alt: string
  motion: IllustrationMotion
  placement: IllustrationPlacement
}

export const day01Illustrations = [
  {
    slide: 1,
    src: '/illustrations/day-01/01-product-roadmap.svg',
    alt: 'رحلة مرئية تنتقل من الفكرة إلى منتج قابل للتنفيذ',
    motion: 'drift',
    placement: 'end',
  },
  {
    slide: 2,
    src: '/illustrations/day-01/02-clear-goal.svg',
    alt: 'هدف واضح في مركز لوحة التخطيط',
    motion: 'pulse',
    placement: 'start',
  },
  {
    slide: 3,
    src: '/illustrations/day-01/03-build-idea.svg',
    alt: 'فريق يحول فكرة مبهمة إلى تصور واضح',
    motion: 'float',
    placement: 'end',
  },
  {
    slide: 4,
    src: '/illustrations/day-01/04-idea-to-product.svg',
    alt: 'مراحل تحول الفكرة الأولية إلى منتج',
    motion: 'drift',
    placement: 'start',
  },
  {
    slide: 5,
    src: '/illustrations/day-01/05-online-consulting.svg',
    alt: 'منصة تربط المستخدم بمستشار محترف',
    motion: 'float',
    placement: 'start',
  },
  {
    slide: 6,
    src: '/illustrations/day-01/06-problem-solving.svg',
    alt: 'تحليل منظم لاكتشاف جذور المشكلة',
    motion: 'pulse',
    placement: 'end',
  },
  {
    slide: 7,
    src: '/illustrations/day-01/07-team-workshop.svg',
    alt: 'فريق يشارك في ورشة كتابة الأفكار',
    motion: 'drift',
    placement: 'start',
  },
  {
    slide: 8,
    src: '/illustrations/day-01/08-target-user.svg',
    alt: 'شخصية مستخدم تمثل الفئة المستهدفة',
    motion: 'float',
    placement: 'center',
  },
  {
    slide: 9,
    src: '/illustrations/day-01/09-value-delivery.svg',
    alt: 'قيمة المنتج تنتقل بوضوح إلى المستخدم',
    motion: 'drift',
    placement: 'end',
  },
  {
    slide: 10,
    src: '/illustrations/day-01/10-mvp-launch.svg',
    alt: 'إطلاق نسخة أولى صغيرة قابلة للاختبار',
    motion: 'float',
    placement: 'end',
  },
  {
    slide: 11,
    src: '/illustrations/day-01/11-focused-solution.svg',
    alt: 'مقارنة بين حل واسع ونسخة مركزة',
    motion: 'none',
    placement: 'spot',
  },
  {
    slide: 12,
    src: '/illustrations/day-01/12-reduce-scope.svg',
    alt: 'إزالة الزوائد للوصول إلى نطاق أصغر',
    motion: 'drift',
    placement: 'start',
  },
  {
    slide: 13,
    src: '/illustrations/day-01/13-core-features.svg',
    alt: 'اختيار الخصائص الأساسية للنسخة الأولى',
    motion: 'pulse',
    placement: 'end',
  },
  {
    slide: 14,
    src: '/illustrations/day-01/14-decision-checklist.svg',
    alt: 'قائمة تحقق تدعم قرار اختيار الخصائص',
    motion: 'none',
    placement: 'center',
  },
  {
    slide: 15,
    src: '/illustrations/day-01/15-ai-advisor.svg',
    alt: 'تعاون الإنسان مع مساعد ذكاء اصطناعي',
    motion: 'float',
    placement: 'end',
  },
  {
    slide: 16,
    src: '/illustrations/day-01/16-structured-prompt.svg',
    alt: 'تعليمة واضحة منظمة إلى أجزاء مترابطة',
    motion: 'drift',
    placement: 'start',
  },
  {
    slide: 17,
    src: '/illustrations/day-01/17-prd-document.svg',
    alt: 'كتابة مستند متطلبات المنتج بشكل منظم',
    motion: 'float',
    placement: 'start',
  },
  {
    slide: 18,
    src: '/illustrations/day-01/18-document-structure.svg',
    alt: 'أقسام وثيقة مترابطة تكوّن مواصفات كاملة',
    motion: 'none',
    placement: 'end',
  },
  {
    slide: 19,
    src: '/illustrations/day-01/19-user-journey.svg',
    alt: 'مسار متسلسل يوضح رحلة المستخدم',
    motion: 'drift',
    placement: 'end',
  },
  {
    slide: 20,
    src: '/illustrations/day-01/20-site-map.svg',
    alt: 'خريطة هرمية تربط صفحات المنتج',
    motion: 'none',
    placement: 'start',
  },
  {
    slide: 21,
    src: '/illustrations/day-01/21-connected-data.svg',
    alt: 'عناصر بيانات مترابطة داخل قاعدة منظمة',
    motion: 'pulse',
    placement: 'spot',
  },
  {
    slide: 22,
    src: '/illustrations/day-01/22-quality-check.svg',
    alt: 'فحص جودة يطابق النتيجة مع معايير القبول',
    motion: 'none',
    placement: 'end',
  },
  {
    slide: 23,
    src: '/illustrations/day-01/23-task-plan.svg',
    alt: 'خطة مهام مرتبة تنقل الفريق إلى التنفيذ',
    motion: 'drift',
    placement: 'start',
  },
  {
    slide: 24,
    src: '/illustrations/day-01/24-product-pitch.svg',
    alt: 'متحدث يقدم قصة المنتج بوضوح',
    motion: 'float',
    placement: 'start',
  },
  {
    slide: 25,
    src: '/illustrations/day-01/25-deliverables.svg',
    alt: 'حزمة مخرجات منظمة وجاهزة للتسليم',
    motion: 'pulse',
    placement: 'center',
  },
  {
    slide: 26,
    src: '/illustrations/day-01/26-ready-to-build.svg',
    alt: 'فحص نهائي يؤكد جاهزية خطة المنتج',
    motion: 'none',
    placement: 'center',
  },
  {
    slide: 27,
    src: '/illustrations/day-01/27-next-day.svg',
    alt: 'استعداد المتدرب للواجب واليوم التالي',
    motion: 'drift',
    placement: 'end',
  },
  {
    slide: 28,
    src: '/illustrations/day-01/28-human-ai-future.svg',
    alt: 'مستقبل منتج يصنعه الإنسان مع الذكاء الاصطناعي',
    motion: 'float',
    placement: 'end',
  },
] satisfies Day01Illustration[]

export function getDay01Illustration(slide: number): Day01Illustration {
  const illustration = day01Illustrations.find((item) => item.slide === slide)

  if (!illustration) {
    throw new Error(`Missing Day 01 illustration for slide ${slide}`)
  }

  return illustration
}
```

- [ ] **Step 4: Select and download 28 unique unDraw SVGs**

Use [unDraw Illustrations](https://undraw.co/illustrations) and its search to select one distinct illustration matching each numbered concept and filename. Use the exact concept-to-slide map in the approved design spec. Download SVG, not PNG. Keep the original source slug while recording provenance for Task 7.

Selection acceptance rules:

- Each file is a different original unDraw illustration.
- The illustration clearly supports its slide concept without reading decorative captions.
- No asset contains an embedded raster image, external URL, script, or font reference.
- The primary color is changed to `#5234B7`; secondary accents use `#8D5CC2`, `#6F6976`, `#E8E3ED`, or `#F5F2FA` only.
- Preserve `viewBox`; remove fixed width/height only if it prevents responsive sizing.
- Save all files under `apps/web/public/illustrations/day-01/` with the exact filenames listed in this task.

- [ ] **Step 5: Validate SVG safety, palette, uniqueness, and file presence**

Run:

```powershell
$svgFiles = Get-ChildItem 'apps/web/public/illustrations/day-01' -Filter '*.svg'
$svgFiles.Count
rg -n '<script|(?:xlink:)?href="https?://|data:image|@font-face' 'apps/web/public/illustrations/day-01' -g '*.svg'
rg -L '#5234B7|#5234b7' 'apps/web/public/illustrations/day-01' -g '*.svg'
Get-FileHash $svgFiles.FullName | Group-Object Hash | Where-Object Count -gt 1
```

Expected: count `28`; the three validation searches/groupings produce no matches or duplicate groups.

- [ ] **Step 6: Run the manifest test**

```powershell
pnpm vitest run apps/web/presentation/day01/illustrations.spec.ts
```

Expected: all four tests pass.

- [ ] **Step 7: Commit the illustration library and manifest**

```powershell
git add -- 'apps/web/public/illustrations/day-01' 'apps/web/presentation/day01/illustrations.ts' 'apps/web/presentation/day01/illustrations.spec.ts'
git commit -m "feat(web): add Day 01 illustration library"
```

---

### Task 3: Simplify the shared slide chrome and add `SlideIllustration`

**Files:**

- Modify: `apps/web/components/presentation/SlideFrame.tsx`
- Modify: `apps/web/components/presentation/EtraLogo.tsx`
- Create: `apps/web/components/presentation/SlideIllustration.tsx`
- Create: `apps/web/presentation/day01/source-conventions.spec.ts`

- [ ] **Step 1: Add failing source-convention tests**

Create `apps/web/presentation/day01/source-conventions.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('Day 01 presentation source conventions', () => {
  it('renders one light slide style while chapters migrate', () => {
    const frame = read('apps/web/components/presentation/SlideFrame.tsx')
    const logo = read('apps/web/components/presentation/EtraLogo.tsx')

    expect(frame).toContain('className={`etra-slide etra-slide--light')
    expect(frame).not.toContain('etra-slide--${tone}')
    expect(logo).not.toContain("tone?: 'light' | 'dark'")
  })

  it('provides a shared illustration component backed by the manifest', () => {
    const illustration = read('apps/web/components/presentation/SlideIllustration.tsx')

    expect(illustration).toContain('getDay01Illustration(slide)')
    expect(illustration).toContain('etra-illustration--${motion}')
    expect(illustration).toContain('etra-illustration--${placement}')
  })
})
```

- [ ] **Step 2: Run the test and confirm both contracts fail**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts
```

Expected: failures because the frame still interpolates the tone and `SlideIllustration.tsx` is missing.

- [ ] **Step 3: Convert `SlideFrame` and `EtraLogo` to one light style**

Keep `tone?: 'light' | 'dark'` temporarily as a compatibility input so the unmigrated chapter files still typecheck, but stop reading or rendering it. Keep `number`, `title`, `className`, and `children`, and render a fixed `etra-slide etra-slide--light` class. Remove the old glow and contour elements and replace them with one low-opacity corner mark:

```tsx
<article
  className={`etra-slide etra-slide--light ${className}`}
  aria-label={`${formatSlideNumber(number)} — ${title}`}
>
  <div className="etra-slide__corner-mark" aria-hidden="true" />
  <header className="etra-slide__chrome">
    <EtraLogo />
    <span className="etra-slide__number" aria-hidden="true">
      {formatSlideNumber(number)}
    </span>
  </header>
  <div className="etra-slide__content">{children}</div>
</article>
```

Make `EtraLogo` accept no props and always render `className="etra-logo"`.

- [ ] **Step 4: Add the reusable illustration renderer**

Create `SlideIllustration.tsx`:

```tsx
import Image from 'next/image'
import { getDay01Illustration } from '../../presentation/day01/illustrations'

type SlideIllustrationProps = {
  slide: number
  className?: string
  decorative?: boolean
  priority?: boolean
}

export function SlideIllustration({
  slide,
  className = '',
  decorative = false,
  priority = false,
}: SlideIllustrationProps) {
  const { src, alt, motion, placement } = getDay01Illustration(slide)

  return (
    <figure
      className={`etra-illustration etra-illustration--${motion} etra-illustration--${placement} ${className}`}
    >
      <Image
        src={src}
        alt={decorative ? '' : alt}
        fill
        priority={priority}
        sizes="(max-width: 900px) 44vw, 720px"
      />
    </figure>
  )
}
```

- [ ] **Step 5: Run focused tests and typecheck**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts apps/web/presentation/day01/illustrations.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: tests and typecheck pass because `tone` remains accepted only as a temporary ignored compatibility prop.

- [ ] **Step 6: Commit the shared component refactor**

```powershell
git add -- 'apps/web/components/presentation/SlideFrame.tsx' 'apps/web/components/presentation/EtraLogo.tsx' 'apps/web/components/presentation/SlideIllustration.tsx' 'apps/web/presentation/day01/source-conventions.spec.ts'
git commit -m "refactor(web): unify presentation slide chrome"
```

---

### Task 4: Replace the mixed visual theme with the white executive design system

**Files:**

- Modify: `apps/web/styles/presentation.css`
- Modify: `apps/web/presentation/presentation-style.spec.ts`

- [ ] **Step 1: Tighten stylesheet contract tests before rewriting CSS**

Extend `apps/web/presentation/presentation-style.spec.ts` with these assertions while preserving the current scale/print tests:

```ts
it('defines the approved white executive design tokens', () => {
  expect(css).toContain('--etra-primary: #5234b7')
  expect(css).toContain('--etra-secondary: #8d5cc2')
  expect(css).toContain('--etra-ink: #18151d')
  expect(css).toContain('--etra-muted: #6f6976')
  expect(css).toContain('--etra-soft: #f5f2fa')
  expect(css).toContain('--etra-line: #e8e3ed')
  expect(css).toContain('font-family: var(--font-presentation)')
})

it('keeps every slide white and has no dark slide variant', () => {
  expect(css).toMatch(/\.etra-slide\s*\{[^}]*background:\s*#fff/is)
  expect(css).not.toContain('.etra-slide--dark')
  expect(css).not.toMatch(/background:\s*(linear-gradient|radial-gradient)[^;]*#(?:5234b7|6f3cc3)/i)
})

it('supports restrained illustration motion and reduced motion', () => {
  expect(css).toContain('@keyframes etra-illustration-float')
  expect(css).toContain('@keyframes etra-illustration-drift')
  expect(css).toContain('@keyframes etra-illustration-pulse')
  expect(css).toContain('@media (prefers-reduced-motion: reduce)')
  expect(css).toMatch(/prefers-reduced-motion:[\s\S]*animation:\s*none/)
})

it('forces final visible states for print', () => {
  expect(css).toMatch(/@media print[\s\S]*animation:\s*none\s*!important/)
  expect(css).toMatch(/@media print[\s\S]*opacity:\s*1\s*!important/)
  expect(css).toMatch(/@media print[\s\S]*transform:\s*none\s*!important/)
})
```

- [ ] **Step 2: Run the focused stylesheet test and confirm the expected failures**

```powershell
pnpm vitest run apps/web/presentation/presentation-style.spec.ts
```

Expected: the new token, white-only, illustration motion, and print-final-state assertions fail.

- [ ] **Step 3: Rebuild the stylesheet around one token system**

Replace the presentation visual rules while preserving functional selectors for viewport scaling, active slide state, controls, progress, and print pagination. The root token block must be:

```css
.etra-presentation {
  --etra-primary: #5234b7;
  --etra-secondary: #8d5cc2;
  --etra-ink: #18151d;
  --etra-muted: #6f6976;
  --etra-soft: #f5f2fa;
  --etra-line: #e8e3ed;
  --etra-canvas: #fff;
  --etra-shadow: 0 28px 80px rgb(24 21 29 / 12%);
  --etra-title-size: clamp(66px, 4.3vw, 76px);
  --etra-body-size: clamp(27px, 1.8vw, 32px);
  font-family: var(--font-presentation), Arial, sans-serif;
  color: var(--etra-ink);
  background: #eeeaf2;
}

.etra-slide {
  position: relative;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background: #fff;
  color: var(--etra-ink);
}
```

Add six layout primitives used by the chapters:

- `.etra-layout-cover`
- `.etra-layout-split` and `.etra-layout-split--reverse`
- `.etra-layout-focus`
- `.etra-layout-compare`
- `.etra-layout-process`
- `.etra-layout-closing`

Use a consistent slide safe area of `78px 118px 86px`, a 55/45 split grid, title sizes from the spec, flat panels, one-pixel separators, and no heavy shadows. Keep the logo at top-left and number at top-right in logical placement matching the existing RTL content.

- [ ] **Step 4: Add restrained entry and loop animations**

Implement title entry at 520ms with at most 16px vertical travel, illustration entry delayed 140ms, and the approved loops:

```css
@keyframes etra-illustration-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
}

@keyframes etra-illustration-drift {
  0%, 100% { transform: translate3d(0, 0, 0); }
  50% { transform: translate3d(5px, -4px, 0); }
}

@keyframes etra-illustration-pulse {
  0%, 100% { filter: drop-shadow(0 16px 32px rgb(82 52 183 / 8%)); }
  50% { filter: drop-shadow(0 18px 36px rgb(82 52 183 / 16%)); }
}
```

Add `prefers-reduced-motion` and `@media print` overrides that disable all animation and force final opacity/transform.

- [ ] **Step 5: Add responsive safeguards**

At the scaled-canvas level, ensure the fixed 1920×1080 slide remains the source of truth. For actual CSS viewport fallbacks, add rules for `max-width: 1440px` and `max-height: 800px` that preserve the 16:9 frame and controls without changing slide typography internally. Do not create mobile reflow for the deck.

- [ ] **Step 6: Run focused tests**

```powershell
pnpm vitest run apps/web/presentation/presentation-style.spec.ts apps/web/presentation/core/scale.spec.ts
```

Expected: all style and scaling tests pass.

- [ ] **Step 7: Commit the design system**

```powershell
git add -- 'apps/web/styles/presentation.css' 'apps/web/presentation/presentation-style.spec.ts'
git commit -m "style(web): add white executive presentation system"
```

---

### Task 5: Redesign slides 01–14 with unique explanatory visuals

**Files:**

- Modify: `apps/web/presentation/day01/slides/Chapter01.tsx`
- Modify: `apps/web/presentation/day01/slides/Chapter02.tsx`
- Modify: `apps/web/presentation/day01/slides/Chapter03.tsx`
- Modify: `apps/web/presentation/day01/source-conventions.spec.ts`

- [ ] **Step 1: Add failing chapter integration assertions**

Extend `source-conventions.spec.ts`:

```ts
const earlyChapters = [
  'apps/web/presentation/day01/slides/Chapter01.tsx',
  'apps/web/presentation/day01/slides/Chapter02.tsx',
  'apps/web/presentation/day01/slides/Chapter03.tsx',
].map(read)

it('uses one unique manifest illustration in each of slides 1 through 14', () => {
  const source = earlyChapters.join('\n')

  for (let slide = 1; slide <= 14; slide += 1) {
    expect(source).toContain(`<SlideIllustration slide={${slide}}`)
  }
  expect(source).not.toContain('tone="dark"')
  expect(source).not.toContain('inverted')
})
```

- [ ] **Step 2: Run the convention test and confirm it fails on missing illustrations and dark props**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts
```

Expected: failure until all 14 `SlideIllustration` instances are present and legacy props are removed.

- [ ] **Step 3: Recompose Chapter 01, slides 01–05**

Use these exact layout assignments:

| Slide | Layout | Illustration placement | Content treatment |
| --- | --- | --- | --- |
| 01 | `etra-layout-cover` | end, priority | Large 112–124px title, one-sentence promise, compact journey line |
| 02 | `etra-layout-focus` | center/spot | One dominant learning objective plus three concise outcomes |
| 03 | `etra-layout-split` | end | Problem statement on one side, idea-building visual on the other |
| 04 | `etra-layout-process` | start | Preserve idea-to-product sequence as a clean horizontal path |
| 05 | `etra-layout-split--reverse` | start | Consulting platform example with the professional-network visual |

Import `SlideIllustration`, remove any `tone="dark"`, `inverted`, and Storyset credit usage, and render exactly one `SlideIllustration` per slide.

- [ ] **Step 4: Recompose Chapter 02, slides 06–09**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 06 | split | Problem-discovery questions with analysis visual |
| 07 | split reverse | Workshop exercise with short numbered prompts |
| 08 | focus | Target persona definition with one large persona visual |
| 09 | process | Value delivery from problem to result; no decorative cards |

Keep body copy at 27–32px and never reduce it to fit.

- [ ] **Step 5: Recompose Chapter 03, slides 10–14**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 10 | cover/split | MVP definition and first-launch visual |
| 11 | compare | Full solution vs focused version with a thin divider |
| 12 | process | Scope reduction in three explicit removals |
| 13 | split | Core-feature selection with only essential items emphasized |
| 14 | focus | Decision checklist; use check marks plus explanatory visual |

- [ ] **Step 6: Check all early chapter sources for prohibited patterns**

```powershell
rg -n 'tone="dark"|inverted|StorysetCredit|storyset.com' 'apps/web/presentation/day01/slides/Chapter0[1-3].tsx'
rg -o '<SlideIllustration slide=\{[0-9]+\}' 'apps/web/presentation/day01/slides/Chapter0[1-3].tsx'
```

Expected: first command has no matches; second prints 14 instances numbered 1 through 14 exactly once.

- [ ] **Step 7: Run focused tests and typecheck**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts apps/web/presentation/day01/slides.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: all commands pass.

- [ ] **Step 8: Commit slides 01–14**

```powershell
git add -- 'apps/web/presentation/day01/slides/Chapter01.tsx' 'apps/web/presentation/day01/slides/Chapter02.tsx' 'apps/web/presentation/day01/slides/Chapter03.tsx' 'apps/web/presentation/day01/source-conventions.spec.ts'
git commit -m "feat(web): redesign Day 01 slides 01 through 14"
```

---

### Task 6: Redesign slides 15–28 and complete illustration coverage

**Files:**

- Modify: `apps/web/presentation/day01/slides/Chapter04.tsx`
- Modify: `apps/web/presentation/day01/slides/Chapter05.tsx`
- Modify: `apps/web/presentation/day01/slides/Chapter06.tsx`
- Modify: `apps/web/presentation/day01/slides/Chapter07.tsx`
- Modify: `apps/web/components/presentation/SlideFrame.tsx`
- Modify: `apps/web/components/presentation/SlidePrimitives.tsx`
- Modify: `apps/web/presentation/day01/source-conventions.spec.ts`

- [ ] **Step 1: Add failing full-deck integration assertions**

Extend the convention test to read all seven chapters and assert:

```ts
const allChapters = Array.from({ length: 7 }, (_, index) =>
  read(`apps/web/presentation/day01/slides/Chapter0${index + 1}.tsx`),
)

it('uses one illustration per slide across the complete deck', () => {
  const source = allChapters.join('\n')

  for (let slide = 1; slide <= 28; slide += 1) {
    expect(source).toContain(`<SlideIllustration slide={${slide}}`)
  }
  expect(source.match(/<SlideIllustration slide=\{/g)).toHaveLength(28)
  expect(source).not.toMatch(/tone="dark"|inverted|StorysetCredit|storyset\.com/)
})

it('removes all legacy dark and attribution compatibility APIs', () => {
  const frame = read('apps/web/components/presentation/SlideFrame.tsx')
  const primitives = read('apps/web/components/presentation/SlidePrimitives.tsx')

  expect(frame).not.toContain("tone?: 'light' | 'dark'")
  expect(primitives).not.toContain('inverted')
  expect(primitives).not.toContain('StorysetCredit')
  expect(primitives).not.toContain('storyset.com')
})
```

- [ ] **Step 2: Run the test and confirm it fails for slides 15–28**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts
```

Expected: the full-deck test fails because slides 15–28 are not all migrated.

- [ ] **Step 3: Finish Chapter 04, slides 15–18**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 15 | split | Human role and AI advisor role as complementary columns |
| 16 | process | Prompt anatomy in a clear sequence, illustration on the edge |
| 17 | split reverse | PRD purpose with a document visual and restrained sample block |
| 18 | process | PRD structure as connected sections, not a dashboard grid |

Preserve code/document semantics where present, but use Alexandria for Arabic copy and monospace only for genuine machine-readable snippets.

- [ ] **Step 4: Recompose Chapter 05, slides 19–21**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 19 | process | User journey as one continuous sequence |
| 20 | split | Sitemap hierarchy with a supporting site-map visual |
| 21 | focus/split | Connected data model; retain the informative schema diagram |

The explanatory illustration supports the diagram and must not cover labels or lines.

- [ ] **Step 5: Recompose Chapter 06, slides 22–25**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 22 | compare | Requirement vs acceptance check with quality visual |
| 23 | process | Execution tasks in ordered stages, not floating cards |
| 24 | split reverse | Product pitch narrative and presenter visual |
| 25 | focus | Final deliverables grouped into a concise handoff set |

- [ ] **Step 6: Recompose Chapter 07, slides 26–28**

Use:

| Slide | Layout | Content treatment |
| --- | --- | --- |
| 26 | focus | Final readiness check with one decisive status statement |
| 27 | split | Homework and Day 02 preparation with next-step visual |
| 28 | `etra-layout-closing` | White closing, strong summary, human-and-AI future visual |

Keep slide 28 white; use purple only in the title accent, line, and SVG.

- [ ] **Step 7: Remove the temporary compatibility APIs**

After all seven chapters have stopped passing legacy props, remove `tone` from `SlideFrameProps`, remove `inverted` from `SlideTitle`, render only `etra-title-block`, and delete `StorysetCredit`. Keep `IconDisc` only if a migrated slide still uses it for a real concept.

- [ ] **Step 8: Run full source checks**

```powershell
rg -n 'tone="dark"|inverted|StorysetCredit|storyset.com' 'apps/web/presentation/day01/slides'
rg -n "tone\?: 'light' \| 'dark'|inverted|StorysetCredit|storyset.com" 'apps/web/components/presentation/SlideFrame.tsx' 'apps/web/components/presentation/SlidePrimitives.tsx'
rg -o '<SlideIllustration slide=\{[0-9]+\}' 'apps/web/presentation/day01/slides' | Measure-Object
```

Expected: both prohibited-pattern searches have no matches; the illustration count is exactly `28`.

- [ ] **Step 9: Run focused tests and typecheck**

```powershell
pnpm vitest run apps/web/presentation/day01/source-conventions.spec.ts apps/web/presentation/day01/slides.spec.ts apps/web/presentation/day01/illustrations.spec.ts
pnpm --filter @etra/web typecheck
```

Expected: all commands pass.

- [ ] **Step 10: Commit slides 15–28 and final shared API cleanup**

```powershell
git add -- 'apps/web/presentation/day01/slides/Chapter04.tsx' 'apps/web/presentation/day01/slides/Chapter05.tsx' 'apps/web/presentation/day01/slides/Chapter06.tsx' 'apps/web/presentation/day01/slides/Chapter07.tsx' 'apps/web/components/presentation/SlideFrame.tsx' 'apps/web/components/presentation/SlidePrimitives.tsx' 'apps/web/presentation/day01/source-conventions.spec.ts'
git commit -m "feat(web): redesign Day 01 slides 15 through 28"
```

---

### Task 7: Record asset provenance and license compliance

**Files:**

- Create or modify: `docs/ASSETS.md`
- Modify: `apps/web/presentation/day01/presentation-assets.spec.ts`

- [ ] **Step 1: Add a failing provenance coverage test**

Extend `presentation-assets.spec.ts`:

```ts
import { day01Illustrations } from './illustrations'

it('documents the source and license for every Day 01 illustration', () => {
  const assets = readFileSync(resolve(root, 'docs/ASSETS.md'), 'utf8')

  expect(assets).toContain('https://undraw.co/license')
  expect(assets).toContain('2026-08-11')
  for (const item of day01Illustrations) {
    expect(assets).toContain(item.src.split('/').at(-1)!)
  }
})
```

- [ ] **Step 2: Run the focused test and confirm the documentation failure**

```powershell
pnpm vitest run apps/web/presentation/day01/presentation-assets.spec.ts
```

Expected: failure because `docs/ASSETS.md` is missing or does not list all 28 assets.

- [ ] **Step 3: Write the asset register**

Create or extend `docs/ASSETS.md` with:

- Alexandria name, official source URL, local WOFF2 path, `OFL.txt` path, and SIL OFL license.
- unDraw license URL `https://undraw.co/license`, download date `2026-08-11`, and a statement that the project stores modified local copies without hotlinking.
- A 28-row table with slide number, local filename, exact unDraw illustration title, exact original illustration page URL/slug captured during Task 2, and modifications (`recolored to ETRA palette; optimized SVG`).
- The restrictions from the approved design: do not redistribute as a standalone library and do not use for model training/testing.

- [ ] **Step 4: Run the asset documentation test**

```powershell
pnpm vitest run apps/web/presentation/day01/presentation-assets.spec.ts
```

Expected: test passes.

- [ ] **Step 5: Commit asset documentation**

```powershell
git add -- 'docs/ASSETS.md' 'apps/web/presentation/day01/presentation-assets.spec.ts'
git commit -m "docs: record presentation asset provenance"
```

---

### Task 8: Perform automated, visual, responsive, and PDF verification

**Files:**

- Modify if defects are found: `apps/web/styles/presentation.css`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter01.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter02.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter03.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter04.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter05.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter06.tsx`
- Modify if defects are found: `apps/web/presentation/day01/slides/Chapter07.tsx`
- Create: `artifacts/etra-day-01-visual-review/` screenshots/montage
- Replace: `artifacts/etra-day-01.pdf`

- [ ] **Step 1: Run all automated checks**

```powershell
pnpm test
pnpm --filter @etra/web typecheck
pnpm --filter @etra/web lint
pnpm --filter @etra/web build
```

Expected: all tests pass, TypeScript reports no errors, ESLint reports no errors, and Next.js completes a production build including `/presentation/day-01`.

- [ ] **Step 2: Start the production-equivalent presentation locally**

Use the existing web command:

```powershell
pnpm --filter @etra/web dev
```

Expected: the route loads at `http://localhost:3000/presentation/day-01` with no browser console errors or external font/image requests.

- [ ] **Step 3: Capture and inspect all 28 slides at 1920×1080**

Use the repository/browser capture workflow to navigate to each slide using the engine’s supported slide query/hash/navigation behavior, capture one PNG per slide into `artifacts/etra-day-01-visual-review/1920x1080/`, and build a 7×4 contact sheet.

For every slide, verify:

- Background pixels at all four corners are white.
- Title and body text do not clip, collide, or wrap unexpectedly.
- Logo and slide number remain in the same locations.
- Exactly one explanatory illustration is visible and not cropped.
- Purple remains an accent and no large saturated block dominates the slide.
- RTL ordering is natural; Latin abbreviations such as MVP and PRD remain readable.

- [ ] **Step 4: Run DOM overflow checks on every slide**

In the browser evaluation loop, inspect each `.etra-slide` descendant with visible content. Flag elements whose bounding box exceeds the 1920×1080 slide bounds by more than one pixel, excluding intentionally clipped corner decoration. Expected: zero flagged content elements across 28 slides.

- [ ] **Step 5: Verify responsive viewport scaling**

Capture slides 1, 10, 15, 18, 22, and 28 at both `1440×900` and `1366×768`. Verify the full 16:9 canvas remains visible, controls are reachable, no text changes size relative to the slide, and no horizontal page scroll is introduced.

- [ ] **Step 6: Verify motion and accessibility settings**

Check normal motion on slides 1, 15, and 28: title entry is subtle, the illustration follows after roughly 140ms, and looping movement stays within 6px. Emulate `prefers-reduced-motion: reduce`; expected: titles and illustrations are immediately visible and static. Inspect all 28 illustration images; expected: non-empty Arabic alt text unless explicitly rendered decorative.

- [ ] **Step 7: Export and validate the final PDF**

Use the existing print/export workflow to replace `artifacts/etra-day-01.pdf`. Validate:

- Exactly 28 pages.
- Every page is 16:9 with a white background.
- Controls and progress UI are absent.
- All title and illustration animations are in their final visible state.
- Fonts are embedded or rendered consistently without fallback glyph changes.

Render the PDF to images, create a montage, then inspect pages 1, 10, 15, 18, 22, and 28 at full size.

- [ ] **Step 8: Fix visual defects with focused regression checks**

For each discovered defect, patch only the relevant chapter/CSS rule, rerun the closest Vitest file, recapture the affected slide at all three viewports, and regenerate the PDF only after browser review passes. Repeat until the contact sheet and six full-size PDF pages meet every criterion.

- [ ] **Step 9: Run the final clean verification**

```powershell
pnpm test
pnpm --filter @etra/web typecheck
pnpm --filter @etra/web lint
pnpm --filter @etra/web build
git status --short
```

Expected: all four verification commands pass. `git status` may still show the user’s pre-existing unrelated changes, but no redesign file remains unstaged.

- [ ] **Step 10: Commit final visual QA fixes and PDF**

Stage only presentation files actually changed during QA plus the final review artifacts and PDF:

```powershell
git add -- 'apps/web/styles/presentation.css' 'apps/web/presentation/day01/slides' 'artifacts/etra-day-01-visual-review' 'artifacts/etra-day-01.pdf'
git commit -m "test(web): verify ETRA presentation redesign"
```

If a listed source directory contains no QA changes, Git will simply stage nothing from it. Confirm the staged diff contains no unrelated prototype or validator files before committing with `git diff --cached --name-only`.

---

## Completion Criteria

- All 28 slides retain their original order, audience-facing purpose, and working presentation controls.
- All 28 slides use a white background, Alexandria typography, consistent logo/number chrome, and one unique explanatory SVG.
- No `tone="dark"`, inverted title mode, Storyset credit, hotlinked asset, or runtime external font request remains in the Day 01 presentation.
- The illustration manifest, asset files, Arabic alt text, provenance documentation, and allowed motion types are fully covered by tests.
- `pnpm test`, web typecheck, web lint, and web production build all pass.
- Visual review passes at 1920×1080, 1440×900, and 1366×768 with no content overflow.
- `artifacts/etra-day-01.pdf` contains 28 visually approved 16:9 pages.

## Plan Self-Review Checklist

- [ ] Confirm every approved design-spec section is mapped to at least one task: white visual system, Alexandria, 28 unique illustrations, six layouts, motion, reduced motion, accessibility, provenance, responsive QA, and PDF QA.
- [ ] Scan this plan and all newly written implementation files for unfinished-marker tokens and incomplete code blocks; the scan must return no implementation gaps.
- [ ] Confirm `IllustrationMotion`, `IllustrationPlacement`, `Day01Illustration`, and `SlideIllustrationProps` use the same names and literal values in tests and implementation.
- [ ] Confirm every `git add` command names only in-scope files and preserves the user’s unrelated dirty worktree changes.
- [ ] Confirm final commands and expected outcomes are concrete enough for a fresh agent to execute without asking design questions.
