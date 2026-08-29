import { expect, it } from 'vitest'
import { formatArCurrencyText } from './formatAr'

it('formats a text-only SAR amount without an abbreviation', () => {
  expect(formatArCurrencyText(1250, 2)).toBe('١٬٢٥٠٫٠٠ ريال سعودي')
})
