import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const presentationCssPath = fileURLToPath(
  new URL('../styles/presentation.css', import.meta.url),
)

describe('presentation motion styles', () => {
  it('preserves horizontal centering while revealing the MVP definition', () => {
    const css = readFileSync(presentationCssPath, 'utf8')

    expect(css).toMatch(
      /\.mvp-hero__definition\.reveal\s*\{[^}]*animation-name:\s*etra-reveal-centered/,
    )
    expect(css).toMatch(
      /@keyframes etra-reveal-centered\s*\{[\s\S]*?translate\(-50%,\s*24px\)[\s\S]*?translate\(-50%,\s*0\)/,
    )
    expect(css).toMatch(
      /@media print[\s\S]*?\.mvp-hero__definition\.reveal\s*\{[^}]*transform:\s*translateX\(-50%\)\s*!important/,
    )
  })

  it('uses layout-aware zoom for print instead of transform shrink-to-fit', () => {
    const css = readFileSync(presentationCssPath, 'utf8')

    expect(css).toMatch(/@page\s*\{[^}]*size:\s*13\.333333in 7\.5in/)
    expect(css).toMatch(
      /@media print[\s\S]*?\.etra-slide\s*\{[^}]*zoom:\s*0\.6666667[^}]*transform:\s*none\s*!important/,
    )
  })
})
