import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./studentScreens.tsx', import.meta.url),
  'utf8',
)

describe('student dashboard data truth', () => {
  it('uses explicit resource states for every dashboard read', () => {
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
    expect(source).toContain('DashboardResourceState')
  })

  it('does not invent activity, level, duration, or quiz outcomes', () => {
    expect(source).not.toContain('سبعة أيام متتالية')
    expect(source).not.toContain('المستوى: متوسط')
    expect(source).not.toContain('اختبارات ناجحة')
    expect(source).not.toContain('durationMinutes ?? 60')
  })

  it('implements assignment filtering as an accessible control', () => {
    expect(source).toContain('setAssignmentTab')
    expect(source).toContain('filteredAssignments')
    expect(source).toContain('aria-pressed={assignmentTab === tab}')
  })
})
