import { describe, expect, it } from 'vitest'
import type { GuidanceMilestoneStatus } from '@etra/validators'
import {
  currentMilestone,
  dueAtIso,
  needsRemedial,
  nextStepText,
  passBlock,
  progressPercent,
  scorePayload,
  scorePreview,
  skillLevelText,
  type Criterion,
  type MilestoneRow,
} from './guidanceProgress'

const row = (status: GuidanceMilestoneStatus, attemptsUsed = 0, attemptsAllowed = 3): MilestoneRow => ({
  progressId: `p-${status}`,
  milestoneId: `m-${status}`,
  position: 1,
  status,
  attemptsUsed,
  attemptsAllowed,
  title: status,
  estimatedHours: 10,
  isRequired: true,
  targetWeek: null,
  note: null,
  passedAt: null,
})

const criteria: Criterion[] = [
  { id: 'c1', title: 'الصحة', description: null, weight: 60, isCritical: true },
  { id: 'c2', title: 'الوضوح', description: null, weight: 40, isCritical: false },
]

describe('عرض التقدّم', () => {
  it('المرحلة الحالية أول غير مجتازة وغير مقفلة، والنسبة من المجتاز', () => {
    const rows = [row('PASSED'), row('CHANGES_REQUESTED'), row('LOCKED'), row('LOCKED')]
    expect(currentMilestone(rows)?.status).toBe('CHANGES_REQUESTED')
    expect(progressPercent(rows)).toBe(25)
    expect(progressPercent([])).toBe(0)
    expect(currentMilestone([row('PASSED')])).toBeNull()
  })

  it('طلب التعديل يذكر المتبقي، ونفاد المحاولات يحيل للمرشد', () => {
    expect(nextStepText(row('CHANGES_REQUESTED', 1))).toContain('المحاولات المتبقية: ٢')
    expect(nextStepText(row('CHANGES_REQUESTED', 3))).toContain('استُنفدت')
    expect(needsRemedial(row('CHANGES_REQUESTED', 3))).toBe(true)
    expect(needsRemedial(row('CHANGES_REQUESTED', 2))).toBe(false)
    expect(needsRemedial(row('SUBMITTED', 3))).toBe(false)
  })

  it('بلا دليل ⇒ «غير مقاس» لا صفر', () => {
    expect(skillLevelText(null, 3)).toBe('غير مقاس — المستهدف ٣')
    expect(skillLevelText(3, 4)).toBe('٣ من ٤ المستهدف')
  })
})

describe('معاينة التقييم — تطابق حساب الخادم', () => {
  it('ناقصة حتى يُقيَّم كل معيار، والحمولة للمختار وحده', () => {
    expect(scorePreview(criteria, { c1: 3 })).toEqual({ complete: false, scorePercent: null, criticalMet: null })
    expect(scorePayload(criteria, { c1: 0 })).toEqual([{ criterionId: 'c1', level: 0 }])
    expect(passBlock(scorePreview(criteria, { c1: 3 }), 70)).toContain('قيّم كل المعايير')
  })

  it('الدرجة موزونة، والحرج دون «مقبول» يمنع الاجتياز ولو علت الدرجة', () => {
    expect(scorePreview(criteria, { c1: 3, c2: 3 })).toEqual({ complete: true, scorePercent: 75, criticalMet: true })
    expect(passBlock(scorePreview(criteria, { c1: 3, c2: 3 }), 70)).toBeNull()
    expect(passBlock(scorePreview(criteria, { c1: 1, c2: 4 }), 50)).toContain('حرج')
    expect(passBlock(scorePreview(criteria, { c1: 2, c2: 2 }), 70)).toContain('دون حدّ النجاح')
  })

  it('بلا Rubric يقرّر المرشد', () => {
    expect(passBlock(scorePreview([], {}), null)).toBeNull()
  })
})

describe('dueAtIso', () => {
  it('نهاية اليوم بتوقيت الرياض، والفارغ بلا موعد', () => {
    expect(dueAtIso('2026-10-20')).toBe('2026-10-20T23:59:00+03:00')
    expect(dueAtIso('')).toBeUndefined()
  })
})
