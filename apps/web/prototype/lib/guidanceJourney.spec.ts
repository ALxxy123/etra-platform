import { describe, expect, it } from 'vitest'
import {
  acceptsFile,
  draftLoad,
  evidenceFileIssue,
  evidencePayload,
  fileSizeText,
  guidanceLabEvidencePath,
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

describe('lab evidence dashboard navigation', () => {
  it.each([
    ['/student/guidance/milestones/one', '/student/guidance/labs?attemptId=attempt-1'],
    ['/mentor/guidance/reviews/one', '/mentor/guidance/labs?attemptId=attempt-1&panel=reviews'],
    ['/admin/guidance/enrollments/one', '/admin/guidance/labs?attemptId=attempt-1&panel=reviews'],
  ])('keeps %s within its dashboard', (pathname, expected) => {
    expect(guidanceLabEvidencePath(pathname, 'attempt-1')).toBe(expected)
  })
})

describe('evidencePayload', () => {
  it('يرسل معرّف النتيجة الداخلية وحده، ويهمله بعد تغيير نوع الدليل', () => {
    const row = { type: 'LAB_RESULT' as const, url: 'https://old.example/result', commitSha: '', note: 'نتيجتي', file: null, guidanceLabAttemptId: 'lab-attempt' }
    expect(evidencePayload([row])).toEqual([{ type: 'LAB_RESULT', guidanceLabAttemptId: 'lab-attempt', note: 'نتيجتي' }])
    expect(evidencePayload([{ ...row, type: 'FILE' }])).toEqual([{ type: 'FILE', url: 'https://old.example/result', note: 'نتيجتي' }])
  })
  it('الـcommit لنوعَي الكود وحدهما، والفارغ يُسقط', () => {
    expect(
      evidencePayload([
        { type: 'GIT_COMMIT', url: ' https://g.it/r ', commitSha: 'abc1234', note: '', file: null },
        { type: 'DEMO_LINK', url: 'https://d.it', commitSha: 'ignored', note: 'عرض', file: null },
      ]),
    ).toEqual([
      { type: 'GIT_COMMIT', url: 'https://g.it/r', commitSha: 'abc1234' },
      { type: 'DEMO_LINK', url: 'https://d.it', note: 'عرض' },
    ])
  })

  it('الملف المرفوع يُرسل بمعرّفه بدل الرابط — لنوع يقبل الملف وحده', () => {
    const file = { id: 'f1', name: 'تصميم.pdf', contentType: 'application/pdf' as const, size: 2048, sha256: 'x' }
    expect(evidencePayload([{ type: 'ARCHITECTURE_DOC', url: 'https://ignored.example', commitSha: '', note: 'ص٢', file }])).toEqual([
      { type: 'ARCHITECTURE_DOC', fileId: 'f1', note: 'ص٢' },
    ])
    // غيّر الطالب النوع إلى ما يثبته رابط بعد أن رفع ملفاً: يُرسل الرابط لا الملف.
    expect(evidencePayload([{ type: 'DEMO_LINK', url: 'https://d.it', commitSha: '', note: '', file }])).toEqual([{ type: 'DEMO_LINK', url: 'https://d.it' }])
    expect(acceptsFile('ARCHITECTURE_DOC')).toBe(true)
    expect(acceptsFile('FILE')).toBe(true)
    expect(acceptsFile('GIT_COMMIT')).toBe(false)
    expect(acceptsFile('CODE')).toBe(false)
    expect(acceptsFile('DEMO_LINK')).toBe(false)
  })
})

describe('ملف الدليل قبل رفعه', () => {
  it('الحجم والصيغة يُفحصان قبل الرفع', () => {
    expect(evidenceFileIssue({ size: 0, type: 'application/pdf' })).toBe('الملف فارغ.')
    expect(evidenceFileIssue({ size: 10 * 1024 * 1024 + 1, type: 'application/pdf' })).toBe('حجم الملف يجب ألا يتجاوز ١٠ ميغابايت.')
    expect(evidenceFileIssue({ size: 1000, type: 'application/zip' })).toBe('الصيغ المقبولة: PDF أو PNG أو JPG أو WEBP.')
    expect(evidenceFileIssue({ size: 1000, type: 'image/png' })).toBeNull()
    // متصفح لا يعرف النوع: الخادم يقرؤه من المحتوى.
    expect(evidenceFileIssue({ size: 1000, type: '' })).toBeNull()
  })

  it('الحجم كما يُقرأ', () => {
    expect(fileSizeText(300)).toBe('١ ك.ب')
    expect(fileSizeText(204_800)).toBe('٢٠٠ ك.ب')
    expect(fileSizeText(1_572_864)).toBe('١٫٥ م.ب')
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
