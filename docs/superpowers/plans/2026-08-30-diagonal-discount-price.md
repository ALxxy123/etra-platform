# Diagonal Discount Price Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every valid pre-discount Saudi-riyal amount appear muted and crossed by a thin upward diagonal line matching the approved reference.

**Architecture:** Keep discount validation and markup unchanged. Implement the approved appearance in the shared `SaudiRiyalAmount` `struck` modifier so every existing course, store, and bootcamp consumer receives the same result without page-specific CSS.

**Tech Stack:** React, TypeScript, CSS, Vitest, pnpm

## Global Constraints

- The line runs from lower left to upper right across both the Arabic digits and official Saudi-riyal symbol.
- The old amount is a medium muted gray and visually lighter than the current price.
- Keep the hidden «السعر قبل الخصم» accessibility copy and existing discount validation unchanged.
- Support Arabic digits, the Saudi-riyal symbol, and responsive font sizes without clipping.
- Do not change discount calculations, backend data, admin forms, current-price styling, or the savings badge.

---

### Task 1: Shared diagonal pre-discount amount

**Files:**
- Modify: `apps/web/prototype/pages/saudi-riyal-policy.spec.ts:18-61`
- Modify: `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.css:29-52`
- Verify: `apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.tsx:32-55`

**Interfaces:**
- Consumes: `SaudiRiyalAmountProps.struck?: boolean` and the emitted `.saudi-riyal-amount--struck` class.
- Produces: a shared muted old-price style with a `::after` diagonal strike; no TypeScript interface changes.

- [ ] **Step 1: Write the failing CSS policy test**

Add a CSS reader and this focused test to `saudi-riyal-policy.spec.ts`:

```ts
const amountCss = () =>
  read('../components/SaudiRiyalAmount/SaudiRiyalAmount.css')

it('renders old prices muted with an upward diagonal strike', () => {
  const css = amountCss()
  const struck = css.slice(
    css.indexOf('.saudi-riyal-amount--struck {'),
    css.indexOf('.saudi-riyal-amount--struck::after'),
  )
  const strike = css.slice(css.indexOf('.saudi-riyal-amount--struck::after'))

  expect(struck).toContain('color: var(--text-secondary, #777283)')
  expect(struck).toContain('font-weight: var(--fw-regular, 400)')
  expect(strike).toContain('transform: rotate(-8deg)')
  expect(strike).toContain('background: currentColor')
})
```

- [ ] **Step 2: Run the focused test and verify the new assertion fails**

Run:

```powershell
pnpm vitest run apps/web/prototype/pages/saudi-riyal-policy.spec.ts
```

Expected: FAIL in `renders old prices muted with an upward diagonal strike` because the current modifier has no muted color, regular font weight, or rotation.

- [ ] **Step 3: Implement the minimal shared visual change**

Update the modifier and its existing pseudo-element in `SaudiRiyalAmount.css`:

```css
.saudi-riyal-amount--struck {
  position: relative;
  color: var(--text-secondary, #777283);
  font-weight: var(--fw-regular, 400);
}

.saudi-riyal-amount--struck::after {
  content: "";
  position: absolute;
  inset-inline: -0.08em;
  inset-block-start: 52%;
  height: 1.5px;
  background: currentColor;
  border-radius: 1px;
  transform: rotate(-8deg);
  transform-origin: center;
  pointer-events: none;
}
```

Retain the existing explanatory and accessibility comments around these declarations.

- [ ] **Step 4: Run the focused policy and component tests**

Run:

```powershell
pnpm vitest run apps/web/prototype/pages/saudi-riyal-policy.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.spec.ts apps/web/prototype/pages/editorial/landing-components.spec.ts
```

Expected: all selected tests PASS, including the existing `struck` class and hidden «السعر قبل الخصم» assertions.

- [ ] **Step 5: Run web type checking**

Run:

```powershell
pnpm --filter @etra/web typecheck
```

Expected: command exits successfully with no TypeScript errors introduced by the change.

- [ ] **Step 6: Verify the result visually**

Start the existing web development server using its package script, open a product with a valid `compareAtPrice` in the browser, and inspect desktop and 390-pixel mobile widths. Confirm the line crosses both the number and symbol, slopes upward toward the right, remains thin and gray, and is not clipped.

- [ ] **Step 7: Commit the implementation**

```powershell
git add -- apps/web/prototype/pages/saudi-riyal-policy.spec.ts apps/web/prototype/components/SaudiRiyalAmount/SaudiRiyalAmount.css
git commit -m "fix: match diagonal discount price styling"
```
