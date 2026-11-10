import posthog from 'posthog-js';
import { sanitizeAnalyticsEvent } from './lib/analyticsPrivacy';

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

if (!key) {
  if (process.env.NODE_ENV !== 'production') {
    console.error('NEXT_PUBLIC_POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_KEY is configured');
  }
} else if (!host) {
  if (process.env.NODE_ENV !== 'production') {
    console.error('NEXT_PUBLIC_POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_HOST is configured');
  }
} else {
  posthog.init(key, {
    api_host: host,
    capture_pageview: false,
    capture_pageleave: true,
    persistence: 'localStorage+cookie',
    mask_all_text: true,
    mask_all_element_attributes: true,
    before_send: sanitizeAnalyticsEvent,
    capture_exceptions: true,
    defaults: '2026-01-30',
    debug: process.env.NODE_ENV === 'development',
  });
}
