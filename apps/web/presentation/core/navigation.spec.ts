import { describe, expect, it } from 'vitest'
import {
  formatSlideNumber,
  getIndexForKey,
  getNextIndex,
  getPreviousIndex,
} from './navigation'

describe('presentation navigation', () => {
  it('keeps next navigation inside the slide range', () => {
    expect(getNextIndex(0, 28)).toBe(1)
    expect(getNextIndex(27, 28)).toBe(27)
  })

  it('keeps previous navigation inside the slide range', () => {
    expect(getPreviousIndex(5)).toBe(4)
    expect(getPreviousIndex(0)).toBe(0)
  })

  it('maps presentation keys without consuming unrelated browser shortcuts', () => {
    expect(getIndexForKey('ArrowRight', 4, 28)).toEqual({ index: 5, handled: true })
    expect(getIndexForKey(' ', 27, 28)).toEqual({ index: 27, handled: true })
    expect(getIndexForKey('ArrowLeft', 0, 28)).toEqual({ index: 0, handled: true })
    expect(getIndexForKey('Home', 11, 28)).toEqual({ index: 0, handled: true })
    expect(getIndexForKey('End', 11, 28)).toEqual({ index: 27, handled: true })
    expect(getIndexForKey('r', 11, 28)).toEqual({ index: 11, handled: false })
  })

  it('formats slide chrome as a two-digit number only', () => {
    expect(formatSlideNumber(1)).toBe('01')
    expect(formatSlideNumber(28)).toBe('28')
  })
})
