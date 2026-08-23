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
