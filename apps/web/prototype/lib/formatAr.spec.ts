import { describe, expect, it } from 'vitest'
import { formatArCurrencyText, formatLessonsCount } from './formatAr'

it('formats a text-only SAR amount without an abbreviation', () => {
  expect(formatArCurrencyText(1250, 2)).toBe('١٬٢٥٠٫٠٠ ريال سعودي')
})

describe('formatLessonsCount', () => {
  it('درس واحد for 1', () => {
    expect(formatLessonsCount(1)).toBe('درس واحد')
  })

  it('درسان for 2', () => {
    expect(formatLessonsCount(2)).toBe('درسان')
  })

  it('X دروس for 3 through 10', () => {
    expect(formatLessonsCount(3)).toBe('٣ دروس')
    expect(formatLessonsCount(5)).toBe('٥ دروس')
    expect(formatLessonsCount(10)).toBe('١٠ دروس')
  })

  it('X درسًا for 11 and above', () => {
    expect(formatLessonsCount(11)).toBe('١١ درسًا')
    expect(formatLessonsCount(25)).toBe('٢٥ درسًا')
  })
})

it('never rounds a price with halalas to a whole riyal', () => {
  expect(formatArCurrencyText(299.5, 0)).toBe('٢٩٩٫٥٠ ريال سعودي')
  expect(formatArCurrencyText(199.99, 0)).toBe('١٩٩٫٩٩ ريال سعودي')
  expect(formatArCurrencyText(300, 0)).toBe('٣٠٠ ريال سعودي')
})
