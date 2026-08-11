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
