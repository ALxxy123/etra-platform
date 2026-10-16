import { afterEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn(), reset: vi.fn(), identify: vi.fn() }))
vi.mock('posthog-js', () => ({ default: posthog }))

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); vi.clearAllMocks() })

describe('analytics SDK configuration', () => {
  it('installs sanitizer for automatic capture and strips query from manual pageviews', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
    vi.stubGlobal('window', { location: { origin: 'https://etra.test' } })
    const analytics = await import('./analytics')
    analytics.initAnalytics()
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ before_send: expect.any(Function), mask_all_text: true, mask_all_element_attributes: true, disable_session_recording: true }))
    analytics.trackPageview('/reset-password?token=unused-secret#private')
    expect(posthog.capture).toHaveBeenCalledWith('$pageview', { $current_url: 'https://etra.test/reset-password' })
    const [initialization] = posthog.init.mock.calls
    if (!initialization) throw new Error('analytics was not initialized')
    const options = initialization[1]
    expect(options.before_send({ event: '$pageleave', properties: { $current_url: 'https://etra.test/reset-password?token=secret' } }).properties.$current_url).toBe('https://etra.test/reset-password')
  })
})
