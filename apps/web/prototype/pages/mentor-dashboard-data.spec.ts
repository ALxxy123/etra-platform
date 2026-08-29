import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./mentorScreens.tsx', import.meta.url),
  'utf8',
)

describe('mentor dashboard data truth', () => {
  it('uses explicit resource states and real mentor endpoints', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('DashboardResourceState')
    expect(source).toContain('`/users/mentor/students/${id}`')
    expect(source).toContain("'/reports/mentor/earnings'")
  })

  it('removes unsupported or inert mentor claims', () => {
    expect(source).not.toContain('EMPTY_EARNINGS')
    expect(source).not.toContain('formatArCurrency(0)')
    expect(source).not.toContain('تقييم جماعي')
    expect(source).not.toContain('اعتماد الشهادة')
    expect(source).not.toContain('مرشد معتمد')
  })

  it('wires review, profile save, and CSV exports', () => {
    expect(source).toContain(
      'backendPatch(`/assignments/submissions/${selected.id}/review`',
    )
    expect(source).toContain("backendPatch<MentorProfileData>('/users/me'")
    expect(source).toContain('downloadCsv(')
  })
})
