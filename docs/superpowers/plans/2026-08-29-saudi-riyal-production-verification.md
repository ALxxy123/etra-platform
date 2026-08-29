# Saudi Riyal Symbol and Production Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render the official Saudi Riyal symbol beside every visual product price, keep machine-readable currency semantics correct, and verify the deployed platform and Cranl infrastructure without mutating production until a separate deployment approval.

**Architecture:** Store the official SAMA vector as a versioned local asset, expose it through one accessible `SaudiRiyalAmount` component, and keep numeric SAR values in the product model until render time. Add a read-only production verifier for health, public-data consistency, and security headers. Treat deployment as a separate gated operation using the existing Cranl deployment script and a post-deploy health/log check.

**Tech Stack:** React 19, TypeScript 5.7, CSS masks, Vitest 3, Node.js 20 fetch, NestJS health endpoints, Cranl MCP.

## Global Constraints

- The symbol source is the Saudi Central Bank (SAMA) official SVG: `https://www.sama.gov.sa/ar-sa/Currency/Documents/Saudi_Riyal_Symbol-2.svg`.
- Do not redraw, simplify, stretch, rotate, outline, or substitute the official mark.
- Keep `SAR` in structured data, payment payloads, storage records, logs, CSV headers, and API contracts; the SVG is a visual presentation layer only.
- A free product displays «مجاناً» and no currency symbol.
- Never fabricate products to make an empty production catalog look populated.
- All production probes are read-only. No deploy, seed, environment mutation, test account, purchase, email, payout, or support ticket is permitted before a separate approval.
- Never print Cranl secrets or environment values. Reports may show environment key names only.

---

## File Structure

- `apps/web/public/saudi-riyal-symbol.svg`: exact official SAMA vector.
- `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.tsx`: accessible visual amount component.
- `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.css`: current-color mask, sizing, and RTL alignment.
- `apps/web/prototype/components/SaudiRiyalAmount/saudi-riyal-asset.spec.ts`: official asset integrity test.
- `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts`: component contract test.
- `apps/web/prototype/lib/formatAr.ts`: Arabic number and text-only SAR formatting.
- `apps/web/prototype/fixtures/common.ts`: numeric course price contract.
- `apps/web/prototype/lib/backendData.ts`: API-to-product numeric mapping.
- `apps/web/prototype/components/CourseCard/CourseCard.tsx`: canonical product card price rendering.
- `apps/web/prototype/pages/{storePublicPages,publicScreens,bootcampScreens,adminScreens,adminBootcamps,adminCoupons,adminPortal,mentorScreens,ambassadorScreens}.tsx`: remaining visual SAR surfaces.
- `apps/web/prototype/pages/saudi-riyal-policy.spec.ts`: visual currency policy guard.
- `scripts/verify-production.mjs`: read-only HTTP production checks.
- `scripts/verify-production.spec.ts`: verifier unit tests with injected fetch.
- `docs/operations/production-verification.md`: commands, expected results, and Cranl secret-handling rules.

---

### Task 1: Version the exact official SAMA vector

**Files:**
- Create: `apps/web/public/saudi-riyal-symbol.svg`
- Create: `apps/web/prototype/components/SaudiRiyalAmount/saudi-riyal-asset.spec.ts`
- Create: `docs/operations/production-verification.md`

**Interfaces:**
- Produces: `/saudi-riyal-symbol.svg` as a same-origin immutable application asset.

- [ ] **Step 1: Write the failing asset-integrity test**

Create `saudi-riyal-asset.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const asset = readFileSync(resolve(__dirname, '../../../public/saudi-riyal-symbol.svg'), 'utf8')

describe('official Saudi Riyal presentation', () => {
  it('keeps the official viewBox and both SAMA paths', () => {
    expect(asset).toContain('viewBox="0 0 1124.14 1256.39"')
    expect(asset.match(/<path\b/g)).toHaveLength(2)
    expect(asset).toContain('M699.62,1113.02h0c-20.06,44.48')
    expect(asset).toContain('M1085.73,895.8c20.06-44.47')
  })
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/components/SaudiRiyalAmount/saudi-riyal-asset.spec.ts
```

Expected: FAIL because the asset does not exist.

- [ ] **Step 3: Add the unmodified official SVG**

Download the SAMA URL once, compare its `viewBox` and both path values with this checked-in content, then create `apps/web/public/saudi-riyal-symbol.svg` exactly as follows:

```svg
<?xml version="1.0" encoding="UTF-8"?>
<svg id="Layer_1" data-name="Layer 1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1124.14 1256.39">
  <defs>
    <style>
      .cls-1 {
        fill: #231f20;
      }
    </style>
  </defs>
  <path class="cls-1" d="M699.62,1113.02h0c-20.06,44.48-33.32,92.75-38.4,143.37l424.51-90.24c20.06-44.47,33.31-92.75,38.4-143.37l-424.51,90.24Z"/>
  <path class="cls-1" d="M1085.73,895.8c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.33v-135.2l292.27-62.11c20.06-44.47,33.32-92.75,38.4-143.37l-330.68,70.27V66.13c-50.67,28.45-95.67,66.32-132.25,110.99v403.35l-132.25,28.11V0c-50.67,28.44-95.67,66.32-132.25,110.99v525.69l-295.91,62.88c-20.06,44.47-33.33,92.75-38.42,143.37l334.33-71.05v170.26l-358.3,76.14c-20.06,44.47-33.32,92.75-38.4,143.37l375.04-79.7c30.53-6.35,56.77-24.4,73.83-49.24l68.78-101.97v-.02c7.14-10.55,11.3-23.27,11.3-36.97v-149.98l132.25-28.11v270.4l424.53-90.28Z"/>
</svg>
```

Keep the fixed black fill in the source SVG; color inheritance is applied by the CSS mask and must not mutate the path geometry.

- [ ] **Step 4: Record provenance and non-mutation policy**

In `docs/operations/production-verification.md`, record:

```md
## Saudi Riyal asset provenance

- Authority: Saudi Central Bank (SAMA)
- Source: https://www.sama.gov.sa/ar-sa/Currency/Documents/Saudi_Riyal_Symbol-2.svg
- Integrity contract: viewBox `0 0 1124.14 1256.39`, two official path elements.
- Policy: do not redraw or replace the asset; re-fetch from SAMA and rerun the integrity test when updating it.
```

- [ ] **Step 5: Commit the sourced asset and provenance**

```powershell
pnpm exec vitest run apps/web/prototype/components/SaudiRiyalAmount/saudi-riyal-asset.spec.ts
git add apps/web/public/saudi-riyal-symbol.svg apps/web/prototype/components/SaudiRiyalAmount/saudi-riyal-asset.spec.ts docs/operations/production-verification.md
git commit -m "feat(web): add official Saudi Riyal asset"
```

---

### Task 2: Build one accessible amount component

**Files:**
- Create: `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.tsx`
- Create: `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.css`
- Create: `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts`
- Modify: `apps/web/prototype/lib/formatAr.ts`
- Create: `apps/web/prototype/lib/formatAr.spec.ts`
- Modify: `apps/web/app/layout.tsx`

**Interfaces:**
- Produces: `SaudiRiyalAmount({ amount, fractionDigits, className })`.
- Produces: `formatArCurrencyText(amount, fractionDigits)` for screen readers, exports, and non-visual contexts.

- [ ] **Step 1: Add failing formatter and component contract tests**

Create `formatAr.spec.ts`:

```ts
import { formatArCurrencyText } from './formatAr'

it('formats a text-only SAR amount without an abbreviation', () => {
  expect(formatArCurrencyText(1250, 2)).toBe('١٬٢٥٠٫٠٠ ريال سعودي')
})
```

Create `SaudiRiyalAmount.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const component = readFileSync(new URL('./SaudiRiyalAmount.tsx', import.meta.url), 'utf8')

it('uses the local official asset and preserves text for assistive technology', () => {
  expect(component).toContain("'/saudi-riyal-symbol.svg'")
  expect(component).toContain('formatArCurrencyText(amount, fractionDigits)')
  expect(component).toContain('className="visually-hidden"')
  expect(component).toContain('aria-hidden="true"')
})

it('renders a number, official mark, and free state through explicit branches', () => {
  expect(component).toContain('if (amount === 0)')
  expect(component).toContain('formatArNumber(amount')
  expect(component).toContain('saudi-riyal-amount__symbol')
  expect(component).toContain('maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`')
})
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/lib/formatAr.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts
```

- [ ] **Step 3: Implement text formatting and the component**

Add to `formatAr.ts`:

```ts
export function formatArCurrencyText(value: number, fractionDigits = 0): string {
  const amount = value.toLocaleString('ar-SA', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
  return `${amount} ريال سعودي`
}
```

Create `SaudiRiyalAmount.tsx`:

```tsx
import { formatArCurrencyText, formatArNumber } from '../../lib/formatAr'
import './SaudiRiyalAmount.css'

export const SAUDI_RIYAL_SYMBOL_URL = '/saudi-riyal-symbol.svg'

type Props = { amount: number; fractionDigits?: number; className?: string }

export function SaudiRiyalAmount({ amount, fractionDigits = 0, className = '' }: Props) {
  if (amount === 0) return <span className={className}>مجاناً</span>
  return (
    <span className={`saudi-riyal-amount ${className}`.trim()}>
      <span className="visually-hidden">{formatArCurrencyText(amount, fractionDigits)}</span>
      <span className="saudi-riyal-amount__visual" aria-hidden="true">
        <span>{formatArNumber(amount, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits })}</span>
        <span
          className="saudi-riyal-amount__symbol"
          style={{ maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`, WebkitMaskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})` }}
        />
      </span>
    </span>
  )
}
```

- [ ] **Step 4: Add shape-preserving styles**

Create `SaudiRiyalAmount.css`:

```css
.saudi-riyal-amount__visual { display: inline-flex; align-items: baseline; gap: 0.28em; white-space: nowrap; }
.saudi-riyal-amount__symbol { display: inline-block; width: 0.78em; aspect-ratio: 1124.14 / 1256.39; flex: none; background: currentColor; mask-repeat: no-repeat; mask-position: center; mask-size: contain; -webkit-mask-repeat: no-repeat; -webkit-mask-position: center; -webkit-mask-size: contain; }
```

Import this CSS once in `apps/web/app/layout.tsx`.

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/lib/formatAr.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/components/SaudiRiyalAmount apps/web/prototype/lib/formatAr.ts apps/web/prototype/lib/formatAr.spec.ts apps/web/app/layout.tsx
git commit -m "feat(web): render accessible Saudi Riyal amounts"
```

---

### Task 3: Keep prices numeric and replace visual abbreviations

**Files:**
- Modify: `apps/web/prototype/fixtures/common.ts`
- Modify: `apps/web/prototype/lib/backendData.ts`
- Modify: `apps/web/prototype/components/CourseCard/CourseCard.tsx`
- Modify: `apps/web/prototype/pages/storePublicPages.tsx`
- Modify: `apps/web/prototype/pages/publicScreens.tsx`
- Modify: `apps/web/prototype/pages/bootcampScreens.tsx`
- Modify: `apps/web/prototype/pages/adminScreens.tsx`
- Modify: `apps/web/prototype/pages/adminBootcamps.tsx`
- Modify: `apps/web/prototype/pages/adminCoupons.tsx`
- Modify: `apps/web/prototype/pages/adminPortal.tsx`
- Modify: `apps/web/prototype/pages/mentorScreens.tsx`
- Modify: `apps/web/prototype/pages/ambassadorScreens.tsx`
- Create: `apps/web/prototype/pages/saudi-riyal-policy.spec.ts`

**Interfaces:**
- `PrototypeCourse.priceSar` remains the source of truth.
- `CourseCard` consumes `priceSar: number` rather than a preformatted price string.
- Text-only values continue to use `formatArCurrencyText`; visual JSX uses `SaudiRiyalAmount`.

- [ ] **Step 1: Write the failing platform policy test**

Create `saudi-riyal-policy.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const priceSurfaces = [
  '../components/CourseCard/CourseCard.tsx',
  './storePublicPages.tsx',
  './publicScreens.tsx',
  './bootcampScreens.tsx',
  './adminScreens.tsx',
  './adminBootcamps.tsx',
  './adminCoupons.tsx',
  './adminPortal.tsx',
  './mentorScreens.tsx',
  './ambassadorScreens.tsx',
]

describe('Saudi Riyal visual policy', () => {
  it('keeps course cards numeric until render time', () => {
    const card = read('../components/CourseCard/CourseCard.tsx')
    expect(card).toContain('priceSar: number')
    expect(card).toContain('<SaudiRiyalAmount amount={priceSar}')
    expect(card).not.toContain('price: string')
  })

  it('imports the official amount component on every monetary surface', () => {
    for (const path of priceSurfaces) expect(read(path)).toContain('SaudiRiyalAmount')
  })

  it('does not use a visual SAR currency formatter or legacy abbreviation', () => {
    for (const path of priceSurfaces) {
      const source = read(path)
      expect(source).not.toContain("currency: 'SAR'")
      expect(source).not.toMatch(/>[^<{]*(?:ر\.س|ريال)[^<{]*</)
    }
  })
})
```

Do not include JSON-LD files in `priceSurfaces`: structured data must retain `priceCurrency: 'SAR'`.

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run apps/web/prototype/pages/saudi-riyal-policy.spec.ts
```

Expected: FAIL on `CourseCard.price`, public cart formatting, and existing literal abbreviations.

- [ ] **Step 3: Remove the preformatted course price**

In `fixtures/common.ts`, remove `price: string` from `PrototypeCourse`. In `backendData.ts`, stop assigning `price`; retain the parsed finite, non-negative `priceSar` and derive free state only from `isFree || priceSar === 0`.

Change the `CourseCard` contract and footer:

```tsx
export type CourseCardProps = {
  domain?: string
  title: string
  instructor?: string
  priceSar: number
  cta: string
  ctaTo?: string
  onDetailsClick?: () => void
  onAddToCart?: () => void
  primaryActionLabel?: string
  durationLabel?: string
  thumbnail?: string
  progress?: number
  statusBadge?: string
}

<span className="etra-course-card__price"><SaudiRiyalAmount amount={priceSar} /></span>
```

Update every `CourseCard` call to pass `priceSar={course.priceSar}`.

- [ ] **Step 4: Replace remaining visual product and transaction amounts**

Use these exact rules in each listed page:

- Product cards, product modals, cart lines, totals, bootcamp prices, transaction amounts, earnings, payouts, and discount-value previews render `<SaudiRiyalAmount amount={numericValue} fractionDigits={requiredDigits} />`.
- Input labels such as «السعر» and «المبلغ» do not embed a typed URL or legacy currency abbreviation; add an adjacent static symbol icon in the field suffix when the input component supports it.
- Native `<option>` price-range labels use plain Arabic wording such as «أقل من ٢٠٠» because an SVG cannot be rendered inside an option.
- Legal prose may say «الريال السعودي» because it names the currency rather than displaying an amount.
- JSON-LD and payment payloads retain the literal code `SAR`.
- CSV and screen-reader text use `formatArCurrencyText`.

Run an inventory after the edits:

```powershell
rg -n "ر\.س|[٠-٩0-9].*ريال|formatCheckoutSar|currency:\s*'SAR'" apps/web/prototype -g "*.tsx" -g "*.ts"
```

Review every result. Only legal prose, structured data, tests, and text-only export/accessibility helpers may remain.

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run apps/web/prototype/pages/saudi-riyal-policy.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts apps/web/prototype/pages/editorial/landing-components.spec.ts apps/web/prototype/lib/bootcampEditorial.spec.ts
pnpm --filter @etra/web typecheck
git add apps/web/prototype/fixtures/common.ts apps/web/prototype/lib/backendData.ts apps/web/prototype/components/CourseCard/CourseCard.tsx apps/web/prototype/pages/storePublicPages.tsx apps/web/prototype/pages/publicScreens.tsx apps/web/prototype/pages/bootcampScreens.tsx apps/web/prototype/pages/adminScreens.tsx apps/web/prototype/pages/adminBootcamps.tsx apps/web/prototype/pages/adminCoupons.tsx apps/web/prototype/pages/adminPortal.tsx apps/web/prototype/pages/mentorScreens.tsx apps/web/prototype/pages/ambassadorScreens.tsx apps/web/prototype/pages/saudi-riyal-policy.spec.ts
git commit -m "refactor(web): standardize visual Saudi Riyal prices"
```

---

### Task 4: Add a read-only production verifier

**Files:**
- Create: `scripts/verify-production.mjs`
- Create: `scripts/verify-production.spec.ts`
- Modify: `package.json`
- Modify: `docs/operations/production-verification.md`

**Interfaces:**
- Produces: `pnpm verify:production` with optional `PRODUCTION_URL`; defaults to `https://etra.sa`.
- Exits non-zero on health, database, response-shape, or security-header failure.
- Reports real public counts, including zero, without treating an empty catalog as a failure.

- [ ] **Step 1: Write failing pure verifier tests**

Create `scripts/verify-production.spec.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import { inspectHeaders, verifyProduction } from './verify-production.mjs'

describe('production verification', () => {
  it('requires the platform security headers', () => {
    const headers = new Headers({
      'content-security-policy': "default-src 'self'",
      'strict-transport-security': 'max-age=31536000',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    })
    expect(inspectHeaders(headers)).toEqual([])
    headers.delete('content-security-policy')
    expect(inspectHeaders(headers)).toEqual(['content-security-policy'])
  })

  it('accepts real empty public collections and rejects a down database', async () => {
    const okFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { status: 'ok', db: 'up', uptime: 30 } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [], total: 0 } }), { status: 200, headers: secureHeaders() }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { items: [], total: 0 } }), { status: 200, headers: secureHeaders() }))
    await expect(verifyProduction('https://etra.sa', okFetch)).resolves.toMatchObject({ courses: 0, posts: 0 })

    const downFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: { status: 'degraded', db: 'down' } }), { status: 200 }))
    await expect(verifyProduction('https://etra.sa', downFetch)).rejects.toThrow(/database/i)
  })
})

function secureHeaders() {
  return {
    'content-security-policy': "default-src 'self'",
    'strict-transport-security': 'max-age=31536000',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
  }
}
```

- [ ] **Step 2: Verify RED**

```powershell
pnpm exec vitest run scripts/verify-production.spec.ts
```

- [ ] **Step 3: Implement injected-fetch verification**

In `verify-production.mjs`, export `inspectHeaders(headers)` and `verifyProduction(baseUrl, request = fetch)`. Probe exactly:

1. `GET /api/health`: require HTTP 200, `status === 'ok'`, `db === 'up'`, and finite non-negative `uptime`.
2. `GET /api/courses?limit=1`: require the normal success envelope and a finite non-negative `total`; zero is valid.
3. `GET /api/blog/posts?limit=1`: require the normal success envelope and a finite non-negative `total`; zero is valid.
4. On both public collection responses require `content-security-policy`, `strict-transport-security`, `x-content-type-options`, and `x-frame-options`.

The CLI entry point prints only URL, pass/fail, counts, status, database state, uptime, and missing header names. It never prints cookies, authorization headers, response headers wholesale, Cranl environment values, or response bodies.

Add to `package.json`:

```json
"verify:production": "node scripts/verify-production.mjs"
```

- [ ] **Step 4: Document safe Cranl dry-run setup**

Add `pnpm verify:production` to the operations document. For a Cranl dry run, instruct the operator to inject `CRANL_API_TOKEN` and `CRANL_APP_ID` into the process environment through their secret manager, never through committed files or copied command history, then run:

```powershell
$env:DRY_RUN = '1'
node scripts/cranl-deploy.mjs
Remove-Item Env:DRY_RUN
```

Also document the Codex MCP configuration rule without including a token:

```toml
[mcp_servers.cranl]
bearer_token_env_var = "CRANL_API_TOKEN"
```

If the current config puts a token itself in `bearer_token_env_var`, stop and ask the operator to rotate that token and restart Codex after correcting the variable name. Do not copy or print the old token.

- [ ] **Step 5: Verify and commit**

```powershell
pnpm exec vitest run scripts/verify-production.spec.ts
pnpm verify:production
git add scripts/verify-production.mjs scripts/verify-production.spec.ts package.json docs/operations/production-verification.md
git commit -m "test(ops): add read-only production verification"
```

Expected live result at the current production state: health `ok`, database `up`, required headers present, and real course/blog totals reported even when they are zero.

---

### Task 5: Run the local completion gate and bounded UI review

**Files:**
- Modify only files required by test, accessibility, or detector findings.

- [ ] **Step 1: Run focused policy and production tests**

```powershell
pnpm exec vitest run apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts apps/web/prototype/pages/saudi-riyal-policy.spec.ts scripts/verify-production.spec.ts
```

- [ ] **Step 2: Run the repository verification suite**

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Expected: zero failures. Database-backed E2E tests may be skipped only when `TEST_DATABASE_URL` is absent; report the skip explicitly.

- [ ] **Step 3: Run the Impeccable detector once for the changed money UI**

```powershell
node C:\Users\Gamer\.agents\skills\impeccable\scripts\detect.mjs --json apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.tsx apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.css apps/web/prototype/components/CourseCard/CourseCard.tsx apps/web/prototype/pages/storePublicPages.tsx apps/web/prototype/pages/publicScreens.tsx
```

Fix blocking findings in one batch and rerun the focused tests. Do not repeatedly redesign the component after it meets the approved specification.

- [ ] **Step 4: Perform one visual confirmation round**

At 390×844 and 1440×900, verify a paid product card, free product card, product detail modal, cart line, cart total, admin product row, and one dashboard monetary row. Confirm that the official symbol is sharp, proportional, baseline-aligned, readable in light/dark surfaces, and absent from «مجاناً».

If browser automation remains unavailable because of a local browser-plugin version mismatch, report that limitation and use screenshots from the running local app only after the user opens the required authenticated routes. Do not claim visual verification for routes that were not observed.

- [ ] **Step 5: Commit any bounded verification fixes**

Run `git status --short` and `git diff --check`. If Step 3 or Step 4 required a fix, return to the owning task, rerun that task's exact verification command, and commit only the explicit files from that task. Skip a new commit when the review requires no code changes.

---

### Task 6: Deploy only after a separate explicit approval

**Files:**
- No source changes expected.

- [ ] **Step 1: Present the pre-deploy evidence and request approval**

Provide the exact commit SHA, clean focused diff, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, and `pnpm verify:production` results. State that authenticated production actions have not been performed. Ask for an explicit «انشر الآن» before continuing.

- [ ] **Step 2: Capture a read-only Cranl baseline**

With secrets supplied only through the process environment, run:

```powershell
$env:DRY_RUN = '1'
node scripts/cranl-deploy.mjs
Remove-Item Env:DRY_RUN
pnpm verify:production
```

Record the latest deployment status, health status, database state, and uptime. Do not record or display token or environment values.

- [ ] **Step 3: Deploy the approved commit**

```powershell
node scripts/cranl-deploy.mjs
```

The script must observe a successful Cranl build and a lower live uptime before it reports that traffic switched to the new process.

- [ ] **Step 4: Run post-deploy verification**

```powershell
pnpm verify:production
```

Use Cranl read-only log access to inspect the deployment log and runtime log for the deployed interval. Require no build error, no boot loop, health `ok`, database `up`, active SSL on `etra.sa` and `www.etra.sa`, and no new 5xx pattern. Do not issue authenticated write requests.

- [ ] **Step 5: Report the deployment result**

Report the deployed SHA, Cranl deployment status, traffic-switch evidence, health/database status, SSL domains, public counts, security-header status, and any skipped authenticated dashboard checks. If any required post-deploy check fails, stop and report it; do not trigger another deployment automatically.

---

## Phase Completion Gate

This phase is complete only when the exact SAMA geometry is versioned, all visual product prices use the shared symbol component, free products omit it, structured/payment data still uses `SAR`, the read-only verifier passes, the full local suite passes, and any production deployment has both explicit approval and post-deploy traffic/health evidence.
