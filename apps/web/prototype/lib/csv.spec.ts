import { describe, expect, it } from 'vitest'
import { escapeCsvCell } from './csv'

describe('escapeCsvCell', () => {
  it.each(['=1+1', '+cmd', '-2+3', '@SUM(A1)', '\t=1', '  =HYPERLINK("x")'])(
    'neutralizes spreadsheet formulas: %j',
    (value) => {
      expect(escapeCsvCell(value)).toContain("'")
      expect(escapeCsvCell(value).trimStart().startsWith(value.trimStart()[0]!)).toBe(false)
    },
  )

  it('still applies RFC 4180 quoting', () => {
    expect(escapeCsvCell('مرحبا, بك')).toBe('"مرحبا, بك"')
  })
})
