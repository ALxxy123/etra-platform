import { describe, expect, it } from 'vitest'
import type { GuidanceProjectStatus } from '@etra/validators'
import { briefDraft, briefPayload, cyclesText, projectNextStep, projectSteps, type ProjectView, type StudentProject } from './guidanceProject'

const project = (status: GuidanceProjectStatus, gated = false): ProjectView => ({
  id: 'p1',
  title: 'نظام حجز',
  brief: 'سيناريو',
  deliverables: 'مستودع',
  evidenceTypes: ['GIT_COMMIT'],
  requiresDesign: gated,
  requiresDefense: gated,
  status,
  dueAt: null,
  acceptedAt: null,
  passedAt: null,
  defense: null,
  rubric: { id: 'r1', key: 'r', title: 'Rubric', passingScore: 70, criteria: [] },
  submissions: [],
})
const actions = (patch: Partial<StudentProject['actions']> = {}): StudentProject['actions'] => ({
  live: true,
  canSubmitDesign: false,
  canSubmitBuild: false,
  nextUsesCycle: false,
  noCycles: false,
  appealOpen: false,
  canAppeal: false,
  ...patch,
})

describe('projectSteps', () => {
  it('بلا دفاع: خطوة واحدة — قبول التنفيذ', () => {
    expect(projectSteps(project('ASSIGNED'))).toEqual([{ label: 'قبول التنفيذ', done: false }])
    expect(projectSteps(project('PASSED'))).toEqual([{ label: 'قبول التنفيذ', done: true }])
  })

  it('مع الدفاع: التصميم ثم التنفيذ ثم الدفاع', () => {
    expect(projectSteps(project('BUILDING', true)).map((s) => s.done)).toEqual([true, false, false])
    expect(projectSteps(project('DEFENSE', true)).map((s) => s.done)).toEqual([true, true, false])
    expect(projectSteps(project('PASSED', true)).map((s) => s.done)).toEqual([true, true, true])
    expect(projectSteps(project('DESIGN_CHANGES', true)).map((s) => s.done)).toEqual([false, false, false])
  })
})

describe('projectNextStep', () => {
  it('بلا مشروع، وببوابة تصميم، وبلا رصيد', () => {
    expect(projectNextStep({ project: null, actions: actions() })).toContain('يسند مرشدك')
    expect(projectNextStep({ project: project('ASSIGNED', true), actions: actions() })).toContain('تصميم')
    expect(projectNextStep({ project: project('ASSIGNED'), actions: actions() })).toContain('سلّمه')
    expect(projectNextStep({ project: project('CHANGES_REQUESTED'), actions: actions({ noCycles: true }) })).toContain('استُنفدت')
    expect(projectNextStep({ project: project('CHANGES_REQUESTED'), actions: actions() })).toContain('تستهلك دورة')
  })

  it('الاعتراض المفتوح يسبق أي خطوة', () => {
    expect(projectNextStep({ project: project('CHANGES_REQUESTED'), actions: actions({ appealOpen: true }) })).toContain('اعتراضك قيد البتّ')
  })
})

describe('الرصيد ووصف المشروع', () => {
  it('الدورات: المتبقي من الممنوح، أو أن الباقة لا تشملها', () => {
    expect(cyclesText({ granted: 3, available: 1 })).toBe('دورات إعادة التسليم المتبقية: ١ من ٣.')
    expect(cyclesText(null)).toContain('لا تشمل')
  })

  it('النموذج يبدأ بأول Rubric، والحمولة تُسقط الموعد الفارغ', () => {
    const draft = briefDraft(null, [{ id: 'r9', key: 'r', title: 'R', passingScore: 70, criteria: [] }])
    expect(draft).toMatchObject({ rubricId: 'r9', evidenceTypes: ['GIT_COMMIT'], due: '' })
    expect(briefPayload({ ...draft, title: 'ع', brief: 'ب', deliverables: 'م' })).toEqual({
      title: 'ع',
      brief: 'ب',
      deliverables: 'م',
      rubricId: 'r9',
      evidenceTypes: ['GIT_COMMIT'],
    })
    expect(briefPayload({ ...draft, due: '2026-11-01' }).dueAt).toBe('2026-11-01T23:59:00+03:00')
  })

  it('موعد المشروع القائم يُعرض بيوم الرياض', () => {
    const existing = { ...project('ASSIGNED'), dueAt: '2026-11-01T20:59:00.000Z' }
    expect(briefDraft(existing, []).due).toBe('2026-11-01')
  })
})
