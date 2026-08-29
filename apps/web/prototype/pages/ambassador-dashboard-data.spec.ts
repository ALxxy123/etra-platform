import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./ambassadorScreens.tsx', import.meta.url),
  'utf8',
)

describe('ambassador dashboard data truth', () => {
  it('keeps failures distinct from real zero or empty data', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('DashboardResourceState')
  })

  it('uses only the real ambassador read models', () => {
    expect(source).toContain("'/ambassadors/dashboard'")
    expect(source).toContain("'/ambassadors/referrals'")
    expect(source).toContain("'/ambassadors/earnings'")
  })
})
