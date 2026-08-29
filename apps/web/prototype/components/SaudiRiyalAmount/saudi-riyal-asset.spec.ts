import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const asset = readFileSync(
  resolve(__dirname, '../../../public/saudi-riyal-symbol.svg'),
  'utf8',
)

describe('official Saudi Riyal presentation', () => {
  it('keeps the official viewBox and both SAMA paths', () => {
    expect(asset).toContain('viewBox="0 0 1124.14 1256.39"')
    expect(asset.match(/<path\b/g)).toHaveLength(2)
    expect(asset).toContain('M699.62,1113.02h0c-20.06,44.48')
    expect(asset).toContain('M1085.73,895.8c20.06-44.47')
  })
})
