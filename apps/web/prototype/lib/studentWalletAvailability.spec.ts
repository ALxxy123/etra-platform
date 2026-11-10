import { describe, expect, it } from 'vitest'
import { BackendError } from './backendClient'
import { walletCheckoutError, walletFallback } from './studentWalletAvailability'

describe('wallet funding fallback', () => {
  it('tells apart an empty wallet, a partial balance and a frozen wallet', () => {
    expect(walletFallback({ eligible: true })).toBeNull()
    expect(walletFallback({ eligible: false, reason: 'INSUFFICIENT_AVAILABLE_BALANCE', availableMinor: '0' })).toBe('EMPTY')
    expect(walletFallback({ eligible: false, reason: 'MIXED_WALLET_DISABLED', availableMinor: '2000' })).toBe('PARTIAL')
    expect(walletFallback({ eligible: false, reason: 'WALLET_FROZEN' })).toBe('FROZEN')
    expect(walletFallback({ eligible: false, reason: 'WALLET_SPEND_DISABLED' })).toBe('UNAVAILABLE')
  })

  it('never shows a balance the server did not send', () => {
    expect(walletFallback({ eligible: false, reason: 'MIXED_WALLET_DISABLED' })).toBe('UNAVAILABLE')
  })
})

describe('wallet checkout errors', () => {
  it('shows the student Arabic text instead of a server code', () => {
    for (const code of ['CHECKOUT_ALREADY_EXISTS', 'CHECKOUT_CHANGED', 'INSUFFICIENT_AVAILABLE_BALANCE', 'WALLET_SPENDENABLED_DISABLED', 'WALLET_BUSY']) {
      const text = walletCheckoutError(new BackendError(code, 409), 'fallback')
      expect(text).not.toBe(code)
      expect(text).toMatch(/[؀-ۿ]/)
    }
  })

  it('keeps an Arabic server message and the fallback for unknown failures', () => {
    expect(walletCheckoutError(new BackendError('أنت مسجّل في هذا المعسكر بالفعل', 400), 'fallback')).toBe('أنت مسجّل في هذا المعسكر بالفعل')
    expect(walletCheckoutError(new Error('network'), 'تعذّر بدء الشراء')).toBe('تعذّر بدء الشراء')
  })
})
