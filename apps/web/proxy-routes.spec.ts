import { describe, expect, it } from 'vitest'
import { shouldBypassSpaRewrite } from './proxy-routes'

describe('SPA rewrite exclusions', () => {
  it('lets native presentation routes reach the App Router', () => {
    expect(shouldBypassSpaRewrite('/presentation/day-01')).toBe(true)
    expect(shouldBypassSpaRewrite('/presentation/day-02')).toBe(true)
  })

  it('preserves existing native and asset exclusions', () => {
    expect(shouldBypassSpaRewrite('/')).toBe(true)
    expect(shouldBypassSpaRewrite('/api/auth/refresh')).toBe(true)
    expect(shouldBypassSpaRewrite('/payment/callback')).toBe(true)
    expect(shouldBypassSpaRewrite('/_next/static/chunk.js')).toBe(true)
    expect(shouldBypassSpaRewrite('/etra-logo.png')).toBe(true)
  })

  it('continues rewriting prototype routes to the SPA root', () => {
    expect(shouldBypassSpaRewrite('/bootcamps')).toBe(false)
    expect(shouldBypassSpaRewrite('/student/courses')).toBe(false)
  })
})
