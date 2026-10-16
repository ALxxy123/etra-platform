import type { CaptureResult } from 'posthog-js'

/** Analytics needs the page route, never reset tokens, OAuth codes or fragments. */
export function sanitizeAnalyticsUrl(value: string): string {
  const route = value.split(/[?#]/, 1)[0] ?? ''
  try {
    const url = new URL(route)
    return /^https?:$/.test(url.protocol) ? url.origin + url.pathname : ''
  } catch {
    return route
  }
}

function sanitizeProperty(key: string, value: unknown): unknown {
  if (typeof value === 'string') {
    return /url|href|referrer|pathname/i.test(key) || /^(?:https?:\/\/|\/)/i.test(value)
      ? sanitizeAnalyticsUrl(value)
      : value
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeProperty(key, item))
  if (value && typeof value === 'object') return sanitizeAnalyticsProperties(value as Record<string, unknown>)
  return value
}

export function sanitizeAnalyticsProperties(properties: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties)
    // Autocapture DOM metadata can contain field values or serialized link URLs.
    .filter(([key]) => !/^\$(?:elements(?:_chain)?|el_text|search|hash|query_string)$/.test(key) && !/^(?:attr__value|\$form_)/.test(key))
    .map(([key, value]) => [key, sanitizeProperty(key, value)]))
}

/** Shared final boundary for manual events, pageleave, referrers and autocapture. */
export function sanitizeAnalyticsEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null
  return { ...event, properties: sanitizeAnalyticsProperties(event.properties) }
}
