import { describe, expect, it } from 'vitest'
import { serviceWorkerUrl } from './pwa'

describe('service worker url', () => {
  it('changes with every release so a CDN copy of the old worker is never reused', () => {
    expect(serviceWorkerUrl('1.90.1')).toBe('/sw.js?v=1.90.1')
    expect(serviceWorkerUrl('1.90.2')).not.toBe(serviceWorkerUrl('1.90.1'))
  })

  it('falls back to the plain path when the build has no version', () => {
    expect(serviceWorkerUrl('')).toBe('/sw.js')
  })
})
