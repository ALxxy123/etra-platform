import { describe, expect, it } from 'vitest'
import {
  draftLoad,
  evidencePayload,
  loadText,
  lockedInPlan,
  moveItem,
  planPayload,
  toggleItem,
  type TemplateMilestone,
} from './guidanceJourney'

const t = (id: string, position: number, levelPosition: number | null, isRequired = true): TemplateMilestone => ({
  id,
  position,
  levelPosition,
  isRequired,
  title: id,
  estimatedHours: 12,
})
const template = [t('m1', 1, 1), t('m2', 2, 1, false), t('m3', 3, 2)]
const item = (milestoneId: string) => ({ milestoneId, targetWeek: '', note: '' })

describe('evidencePayload', () => {
  it('الـcommit لنوعَي الكود وحدهما، والفارغ يُسقط', () => {
    expect(
      evidencePayload([
        { type: 'GIT_COMMIT', url: ' https://g.it/r ', commitSha: 'abc1234', note: '' },
        { type: 'DEMO_LINK', url: 'https://d.it', commitSha: 'ignored', note: 'عرض' },
      ]),
    ).toEqual([
      { type: 'GIT_COMMIT', url: 'https://g.it/r', commitSha: 'abc1234' },
      { type: 'DEMO_LINK', url: 'https://d.it', note: 'عرض' },
    ])
  })
})

describe('محرّر الخطة', () => {
  it('الإلزامية في النطاق مقفلة، والاختيارية وما قبل البداية لا', () => {
    expect(lockedInPlan(template[0]!, 1)).toBe(true)
    expect(lockedInPlan(template[1]!, 1)).toBe(false)
    expect(lockedInPlan(template[0]!, 2)).toBe(false)
  })

  it('الإضافة بترتيب المسار، والإزالة، والنقل', () => {
    const base = [item('m1'), item('m3')]
    expect(toggleItem(base, 'm2', true, template).map((i) => i.milestoneId)).toEqual(['m1', 'm2', 'm3'])
    expect(toggleItem(base, 'm3', false, template).map((i) => i.milestoneId)).toEqual(['m1'])
    expect(moveItem(base, 1, -1).map((i) => i.milestoneId)).toEqual(['m3', 'm1'])
    expect(moveItem(base, 0, -1)).toBe(base)
  })

  it('الحمولة: الأسبوع رقم أو null، والملاحظة الفارغة تُسقط', () => {
    expect(planPayload([{ milestoneId: 'm1', targetWeek: '2', note: ' ' }], 'ملخص', 3)).toEqual({
      expectedRevision: 3,
      summary: 'ملخص',
      items: [{ milestoneId: 'm1', targetWeek: 2 }],
    })
  })

  it('الحمل مقابل المدة', () => {
    const load = draftLoad([item('m1'), item('m3')], template, 6, 4)
    expect(load).toEqual({ totalHours: 24, weeksNeeded: 4, fits: true })
    expect(loadText({ totalHours: 40, weeksNeeded: 5, fits: false }, 4)).toContain('أطول من مدة الباقة')
  })
})
