import { afterEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({ init: vi.fn(), capture: vi.fn(), reset: vi.fn(), identify: vi.fn() }))
// يُنفَّذ مصنع الوحدة عند أول `import()` فقط — فعدّاده يثبت أن المكتبة لم تُجلب.
const loads = vi.hoisted(() => ({ posthog: 0 }))
vi.mock('posthog-js', () => {
  loads.posthog += 1
  return { default: posthog }
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); vi.clearAllMocks(); loads.posthog = 0 })

describe('analytics SDK configuration', () => {
  it('installs sanitizer for automatic capture and strips query from manual pageviews', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
    vi.stubGlobal('window', { location: { origin: 'https://etra.test' } })
    const analytics = await import('./analytics')
    analytics.initAnalytics()
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ before_send: expect.any(Function), mask_all_text: true, mask_all_element_attributes: true, disable_session_recording: true })))
    analytics.trackPageview('/reset-password?token=unused-secret#private')
    await vi.waitFor(() => expect(posthog.capture).toHaveBeenCalledWith('$pageview', { $current_url: 'https://etra.test/reset-password' }))
    const [initialization] = posthog.init.mock.calls
    if (!initialization) throw new Error('analytics was not initialized')
    const options = initialization[1]
    expect(options.before_send({ event: '$pageleave', properties: { $current_url: 'https://etra.test/reset-password?token=secret' } }).properties.$current_url).toBe('https://etra.test/reset-password')
  })
})

describe('analytics bundle cost', () => {
  it('never loads posthog-js when no key is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', '')
    vi.stubGlobal('window', { location: { origin: 'https://etra.test' } })
    const analytics = await import('./analytics')
    analytics.initAnalytics()
    analytics.trackPageview('/')
    analytics.track(analytics.AnalyticsEvent.SIGNUP)
    analytics.identifyUser({ id: 'u-1' })
    analytics.identifyUser(null)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(analytics.analyticsEnabled).toBe(false)
    expect(loads.posthog).toBe(0)
    expect(posthog.init).not.toHaveBeenCalled()
    expect(posthog.capture).not.toHaveBeenCalled()
  })

  it('keeps call order once the library arrives: init first, then the queued calls', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
    vi.stubGlobal('window', { location: { origin: 'https://etra.test' } })
    const order: string[] = []
    posthog.init.mockImplementation(() => { order.push('init') })
    posthog.identify.mockImplementation(() => { order.push('identify') })
    posthog.capture.mockImplementation((event: string) => { order.push(`capture:${event}`) })
    const analytics = await import('./analytics')
    analytics.initAnalytics()
    // قبل وصول المكتبة: هذه النداءات تنتظر التهيئة ولا تضيع.
    analytics.trackPageview('/')
    analytics.identifyUser({ id: 'u-1', role: 'STUDENT' })
    analytics.track(analytics.AnalyticsEvent.CHECKOUT_STARTED, { courseId: 'c-1' })
    await vi.waitFor(() => expect(order).toHaveLength(4))
    expect(order).toEqual(['init', 'capture:$pageview', 'identify', 'capture:checkout_started'])
    expect(posthog.identify).toHaveBeenCalledWith('u-1', { role: 'STUDENT' })
  })

  it('swallows a failed library load instead of breaking the app', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test')
    vi.stubGlobal('window', { location: { origin: 'https://etra.test' } })
    posthog.init.mockImplementation(() => { throw new Error('blocked by an extension') })
    const analytics = await import('./analytics')
    expect(() => analytics.initAnalytics()).not.toThrow()
    expect(() => analytics.trackPageview('/')).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(posthog.capture).not.toHaveBeenCalled()
  })
})
