import { describe, expect, it } from 'vitest'
import { sanitizeAnalyticsEvent, sanitizeAnalyticsProperties, sanitizeAnalyticsUrl } from './analyticsPrivacy'

describe('analytics privacy boundary', () => {
  it.each([
    ['https://etra.test/reset-password?token=unused-secret#private', 'https://etra.test/reset-password'],
    ['/payment/callback?paymentId=private&gateway=tabby', '/payment/callback'],
    ['https://user:password@etra.test/reset-password?token=secret', 'https://etra.test/reset-password'],
  ])('retains only origin and route from %s', (input, expected) => {
    expect(sanitizeAnalyticsUrl(input)).toBe(expected)
  })

  it.each(['$pageview', '$pageleave', '$autocapture', 'signup_completed'])('scrubs %s including nested persisted referrers', (event) => {
    const properties = {
      $current_url: 'https://etra.test/reset-password?token=unused-secret#fragment-secret',
      $referrer: 'https://etra.test/reset-password?token=referrer-secret',
      $set: { $initial_current_url: 'https://etra.test/reset-password?token=initial-secret' },
      $set_once: { $initial_referrer: 'https://etra.test/reset-password?token=first-secret' },
      $elements: [{ attr__href: '/reset-password?token=link-secret', attr__value: 'field-secret' }],
      $elements_chain: 'a[href="/reset-password?token=chain-secret"]',
      $el_text: 'field-secret',
      role: 'STUDENT',
    }
    const sanitized = sanitizeAnalyticsEvent({ uuid: 'bdb856a3-a32f-4bf4-a452-f9870fc89123', event, properties })
    expect(JSON.stringify(sanitized)).not.toMatch(/secret/)
    expect(sanitized?.properties.$current_url).toBe('https://etra.test/reset-password')
    expect(sanitized?.properties.role).toBe('STUDENT')
    expect(properties.$current_url).toContain('unused-secret')
  })

  it('sanitizes explicit event URLs and omits captured form data', () => {
    expect(sanitizeAnalyticsProperties({ destination: '/reset-password?token=secret', $form_value: 'private', attr__value: 'private', paymentId: 'uuid' })).toEqual({ destination: '/reset-password', paymentId: 'uuid' })
  })
})
