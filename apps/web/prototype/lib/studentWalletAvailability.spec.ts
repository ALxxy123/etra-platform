import { describe, expect, it } from 'vitest'
import { BackendError } from './backendClient'
import { walletCheckoutError } from './studentWalletAvailability'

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
