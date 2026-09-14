import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

describe('Next development API proxy', () => {
  it('forwards the public /api namespace to the local backend', () => {
    const source = readFileSync(new URL('./next.config.mjs', import.meta.url), 'utf8')

    expect(source).toContain("source: '/api/:path*'")
    expect(source).toContain(
      "destination: `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'}/:path*`,",
    )
  })
})

describe('platform version in the public footer', () => {
  it('exposes the package.json version at build time and renders it in the footer', () => {
    const config = readFileSync(new URL('./next.config.mjs', import.meta.url), 'utf8')
    const footer = readFileSync(
      new URL('./prototype/layouts/public/PublicFooter.tsx', import.meta.url),
      'utf8',
    )

    expect(config).toContain("new URL('./package.json', import.meta.url)")
    expect(config).toContain('NEXT_PUBLIC_APP_VERSION: appVersion')
    expect(footer).toContain('process.env.NEXT_PUBLIC_APP_VERSION')
    expect(footer).toContain('v{APP_VERSION}')
  })
})
