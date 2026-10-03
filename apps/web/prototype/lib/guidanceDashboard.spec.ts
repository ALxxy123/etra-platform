import { describe, expect, it } from 'vitest'
import { daysLeftText, mentorTaskLink, nextActionButton, nextActionLink, waitingText } from './guidanceDashboard'

describe('روابط الإجراء التالي', () => {
  it('كل صفحة برابطها، والمرحلة بمعرّفها', () => {
    expect(nextActionLink('e1', { page: 'sessions' })).toBe('/student/guidance/e1')
    expect(nextActionLink('e1', { page: 'plan' })).toBe('/student/guidance/e1/plan')
    expect(nextActionLink('e1', { page: 'milestone', milestoneId: 'm1' })).toBe('/student/guidance/e1/milestones/m1')
    expect(nextActionLink('e1', { page: 'milestone' })).toBe('/student/guidance/e1/milestones')
    expect(nextActionLink('e1', { page: 'report' })).toBe('/student/guidance/e1/report')
    expect(nextActionLink('e1', { page: 'plans' })).toBe('/guidance/plans')
    expect(nextActionLink('e1', { page: 'inquiries', inquiryId: 'q1' })).toBe('/student/guidance/e1/inquiries/q1')
    expect(nextActionLink('e1', { page: 'inquiries' })).toBe('/student/guidance/e1/inquiries')
  })

  it('الزر فعلٌ حين على الطالب خطوة', () => {
    expect(nextActionButton({ kind: 'ACT', page: 'plan' })).toBe('ابدأ الآن')
    expect(nextActionButton({ kind: 'WAIT', page: 'milestones' })).toBe('افتح')
    expect(nextActionButton({ kind: 'DONE', page: 'report' })).toBe('افتح تقريري')
  })
})

describe('طابور المرشد', () => {
  it('كل بند بصفحته', () => {
    expect(mentorTaskLink({ page: 'review', enrollmentId: 'e1', submissionId: 's1' })).toBe('/mentor/guidance/reviews/s1')
    expect(mentorTaskLink({ page: 'journey', enrollmentId: 'e1' })).toBe('/mentor/guidance/students/e1')
    expect(mentorTaskLink({ page: 'project', enrollmentId: 'e1' })).toBe('/mentor/guidance/students/e1/project')
    expect(mentorTaskLink({ page: 'completion', enrollmentId: 'e1' })).toBe('/mentor/guidance/students/e1/completion')
    expect(mentorTaskLink({ page: 'sessions', enrollmentId: 'e1' })).toBe('/mentor/guidance/sessions')
    expect(mentorTaskLink({ page: 'inquiry', enrollmentId: 'e1', inquiryId: 'q1' })).toBe('/mentor/guidance/inquiries/q1')
    expect(mentorTaskLink({ page: 'risk', enrollmentId: 'e1' })).toBe('/mentor/guidance/risk')
  })

  it('مدة الانتظار بالساعات ثم الأيام', () => {
    expect(waitingText(0)).toBe('منذ أقل من ساعة')
    expect(waitingText(5)).toBe('ينتظر منذ ٥ ساعة')
    expect(waitingText(30)).toBe('ينتظر منذ يوم')
    expect(waitingText(50)).toBe('ينتظر منذ يومين')
    expect(waitingText(100)).toBe('ينتظر منذ ٤ أيام')
  })
})

describe('daysLeftText', () => {
  it('قبل البدء، وبعد النهاية، وبالمثنى والجمع', () => {
    expect(daysLeftText({ daysLeft: null, endsAt: null })).toContain('لم تبدأ')
    expect(daysLeftText({ daysLeft: 0, endsAt: '2026-10-01' })).toBe('انتهت مدة باقتك.')
    expect(daysLeftText({ daysLeft: 2, endsAt: '2026-10-01' })).toBe('بقي يومان من مدة باقتك.')
    expect(daysLeftText({ daysLeft: 7, endsAt: '2026-10-01' })).toBe('بقي ٧ أيام من مدة باقتك.')
    expect(daysLeftText({ daysLeft: 28, endsAt: '2026-10-01' })).toBe('بقي ٢٨ يوماً من مدة باقتك.')
  })
})
