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
    const rows = assets
      .split('\n')
      .filter((line) => /^\|\s*\d+\s*\|/.test(line))
      .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))

    expect(rows).toHaveLength(28)
    expect(rows.map(([slide]) => Number(slide))).toEqual(
      Array.from({ length: 28 }, (_, index) => index + 1),
    )
    expect(new Set(rows.map(([, filename]) => filename)).size).toBe(28)
    expect(new Set(rows.map(([, , title]) => title)).size).toBe(28)
    expect(new Set(rows.map(([, , , sourceUrl]) => sourceUrl)).size).toBe(28)

    for (const item of day01Illustrations) {
      const filename = `\`${item.src.split('/').at(-1)!}\``
      const row = rows.find(([, documentedFilename]) => documentedFilename === filename)
      expect(row, filename).toBeDefined()
      expect(row?.[2]).toMatch(/\S/)
      expect(row?.[3]).toMatch(/^https:\/\/undraw\.co\/illustration\/[a-z0-9-]+_[a-z0-9]+$/)
      expect(row?.[4]).toMatch(/recolored to ETRA palette; optimized SVG/i)
    }
  })
})
