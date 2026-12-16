import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  availableActions,
  buildReviewQuery,
  decisionMeta,
  describeImpact,
  editableStatuses,
  requiresReason,
  reviewChanges,
  riyadhLocalToIso,
  snapshotChanges,
  statusMeta,
  type HistoryEvent,
  type ImpactPreview,
} from './submissionReview'
import { assignmentState, assignmentTiming, effectiveDueAt } from './bootcampLearning'

describe('مركز التسليمات — بناء الاستعلام', () => {
  it('يرسل التبويب والصفحة دائماً ولا يرسل الحقول الفارغة', () => {
    const query = new URLSearchParams(buildReviewQuery(DEFAULT_FILTERS))
    expect(Object.fromEntries(query)).toEqual({ tab: 'PENDING', page: '1', pageSize: '20' })
  })

  it('يقصّ البحث ويرسل كل تصفية مختارة', () => {
    const query = new URLSearchParams(
      buildReviewQuery({ ...DEFAULT_FILTERS, tab: 'GRADED', q: '  خالد ', courseId: 'c1', decision: 'PASSED', submittedFrom: '2026-12-01', page: 3 }),
    )
    expect(query.get('q')).toBe('خالد')
    expect(query.get('courseId')).toBe('c1')
    expect(query.get('decision')).toBe('PASSED')
    expect(query.get('submittedFrom')).toBe('2026-12-01')
    expect(query.get('page')).toBe('3')
  })

  it('يعدّ التصفيات النشطة دون التبويب والصفحة', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0)
    expect(activeFilterCount({ ...DEFAULT_FILTERS, tab: 'ALL', page: 4, q: 'س', kind: 'PROJECT' })).toBe(2)
  })
})

describe('مركز التسليمات — الإجراءات والقواعد', () => {
  it('الإجراءات حسب الحالة: التقييم للجديد، والتعديل وإعادة الفتح لما قُيّم', () => {
    expect(availableActions('SUBMITTED')).toEqual({ review: true, edit: false, reopen: false })
    expect(availableActions('GRADED')).toEqual({ review: false, edit: true, reopen: true })
    expect(availableActions('REVIEWED')).toEqual({ review: false, edit: true, reopen: true })
    expect(availableActions('RETURNED')).toEqual({ review: false, edit: true, reopen: false })
  })

  it('لا يُعرض «معاد للتعديل» في تعديل ما قُيّم — طريقه إعادة الفتح', () => {
    expect(editableStatuses('GRADED')).not.toContain('RETURNED')
    expect(editableStatuses('RETURNED')).toContain('RETURNED')
  })

  it('السبب إلزامي للتعديل لا لإتمام مراجعة أوّلية — كقاعدة الخادم', () => {
    expect(requiresReason('SUBMITTED', 'GRADED')).toBe(false)
    expect(requiresReason('REVIEWED', 'GRADED')).toBe(false)
    expect(requiresReason('REVIEWED', 'REVIEWED')).toBe(true)
    expect(requiresReason('GRADED', 'GRADED')).toBe(true)
    expect(requiresReason('RETURNED', 'GRADED')).toBe(true)
  })

  it('قرار الاجتياز يخصّ المشاريع وحدها', () => {
    expect(decisionMeta('HOMEWORK', true)).toBeNull()
    expect(decisionMeta('PROJECT', true)?.label).toBe('اجتاز')
    expect(decisionMeta('PROJECT', false)?.label).toBe('يحتاج تعديل')
    expect(decisionMeta('PROJECT', null)?.label).toBe('بلا قرار')
    expect(statusMeta('RETURNED').tone).toBe('warning')
  })
})

describe('مركز التسليمات — نافذة التأكيد والسجلّ', () => {
  const before = { status: 'GRADED' as const, score: 80, certificatePassed: true, feedback: 'جيد' }

  it('يعرض تغيّر الدرجة والقرار والحالة وحدها', () => {
    const changes = reviewChanges('PROJECT', 100, before, { ...before, score: 60, certificatePassed: false })
    expect(changes.map((c) => c.label)).toEqual(['الدرجة', 'قرار الاجتياز'])
    expect(changes[0]).toEqual({ label: 'الدرجة', from: '٨٠ من ١٠٠', to: '٦٠ من ١٠٠' })
    expect(reviewChanges('PROJECT', 100, before, before)).toEqual([])
  })

  it('لا يذكر قرار الاجتياز في الواجبات', () => {
    const changes = reviewChanges('HOMEWORK', 10, { ...before, certificatePassed: null }, { ...before, certificatePassed: null, score: 9 })
    expect(changes.map((c) => c.label)).toEqual(['الدرجة'])
  })

  it('يلخّص لقطتي حدث السجلّ', () => {
    const event = {
      id: 'e', type: 'REVIEW_UPDATED', actor: { id: 'm', name: 'مرشدة', role: 'MENTOR' }, reason: 'سبب', fromStatus: 'GRADED', toStatus: 'GRADED', attempt: 1,
      before: { status: 'GRADED', score: 80, certificatePassed: true }, after: { status: 'GRADED', score: 90, certificatePassed: true }, metadata: null, createdAt: '',
    } satisfies HistoryEvent
    expect(snapshotChanges(event, 100)).toEqual([{ label: 'الدرجة', from: '٨٠ من ١٠٠', to: '٩٠ من ١٠٠' }])
  })

  const summary = (status: 'READY' | 'BLOCKED', projectsPassed: number) => ({
    status, headline: '', projectsPassed, projectsTotal: 1, requiredDone: projectsPassed, requiredTotal: 1,
  })

  it('يحذّر من فقدان الاستحقاق عند سحب الاجتياز', () => {
    const preview: ImpactPreview = {
      impact: { certificate: null, before: summary('READY', 1), after: summary('BLOCKED', 0) },
      withdrawsCertificateBasis: true, certificateIssued: false, blocked: null,
    }
    const text = describeImpact(preview)!
    expect(text.tone).toBe('warning')
    expect(text.lines.join(' ')).toContain('المشاريع المعتمدة: ١ ← ٠')
  })

  it('الشهادة الصادرة: يوضح أنها لا تُمسّ ولمن القرار', () => {
    const preview: ImpactPreview = {
      impact: { certificate: { status: 'ISSUED', certificateNumber: 'ETRA-1' }, before: summary('READY', 1), after: summary('BLOCKED', 0) },
      withdrawsCertificateBasis: true, certificateIssued: true, blocked: 'ADMIN_ONLY',
    }
    const text = describeImpact(preview)!
    expect(text.tone).toBe('error')
    expect(text.lines.join(' ')).toContain('القرار للإدارة')
    expect(text.lines.join(' ')).toContain('ETRA-1')
  })
})

describe('موعد إعادة التسليم بتوقيت الرياض', () => {
  it('يحوّل قيمة datetime-local من توقيت الرياض إلى UTC', () => {
    expect(riyadhLocalToIso('2026-12-20T18:00')).toBe('2026-12-20T15:00:00.000Z')
    expect(riyadhLocalToIso('غير صالح')).toBeNull()
  })
})

describe('تجربة الطالب بعد إعادة الفتح', () => {
  const returned = {
    id: 's', assignmentId: 'a', status: 'RETURNED', reopenedAt: '2026-12-10T10:00:00Z',
    resubmitDueAt: '2026-12-20T15:00:00Z', submittedAt: '2026-12-01T10:00:00Z',
  }

  it('الموعد الخاص بالطالب يسبق موعد المهمة العام — له وحده', () => {
    expect(effectiveDueAt('2026-12-05T00:00:00Z', returned)).toBe('2026-12-20T15:00:00Z')
    expect(effectiveDueAt('2026-12-05T00:00:00Z', { ...returned, status: 'GRADED' })).toBe('2026-12-05T00:00:00Z')
    expect(effectiveDueAt('2026-12-05T00:00:00Z', null)).toBe('2026-12-05T00:00:00Z')
  })

  it('لا «تجاوز الموعد» قبل الموعد الخاص ولو مضى موعد المهمة العام', () => {
    expect(assignmentTiming('2026-12-05T00:00:00Z', returned, new Date('2026-12-15T00:00:00Z'))).toBe('ON_TIME')
    expect(assignmentTiming('2026-12-05T00:00:00Z', returned, new Date('2026-12-21T00:00:00Z'))).toBe('OVERDUE')
  })

  it('النسخة المرسلة بعد إعادة الفتح ليست «متأخرة»', () => {
    const resubmitted = { ...returned, status: 'SUBMITTED', resubmitDueAt: null, submittedAt: '2026-12-12T10:00:00Z' }
    expect(assignmentTiming('2026-12-05T00:00:00Z', resubmitted)).toBe('ON_TIME')
  })

  it('حالة واضحة لا تناقض: «أُعيد فتحه للتعديل»', () => {
    expect(assignmentState(returned)).toEqual({ label: 'أُعيد فتحه للتعديل', tone: 'warning' })
    expect(assignmentState({ ...returned, reopenedAt: null }).label).toBe('مطلوب تعديل')
  })
})
