import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { day01Illustrations } from './illustrations'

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

  it('documents the source and license for every Day 01 illustration', () => {
    const assets = readFileSync(resolve(root, 'docs/ASSETS.md'), 'utf8')

    expect(assets).toContain('Legacy / unused by current Day 01 deck')
    expect(assets).not.toContain(
      'The presentation includes a visible “Illustration by Storyset” link on every slide using these assets.',
    )
    expect(assets).toContain('https://undraw.co/license')
    expect(assets).toContain('2026-08-11')
    for (const item of day01Illustrations) {
      expect(assets).toContain(item.src.split('/').at(-1)!)
    }
  })
})
