import posthog from 'posthog-js'

/**
 * Purpose-built browser logs exported to PostHog. Keep records here so this
 * integration never forwards the application's existing console output.
 */
export const posthogLogs = {
  paymentConfirmed(): void {
    posthog.logger.info('payment_confirmed', {
      surface: 'payment_callback',
    })
  },

  paymentVerificationTimedOut(): void {
    posthog.logger.warn('payment_verification_timed_out', {
      surface: 'payment_callback',
    })
  },
}
