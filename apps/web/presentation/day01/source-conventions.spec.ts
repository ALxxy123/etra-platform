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
