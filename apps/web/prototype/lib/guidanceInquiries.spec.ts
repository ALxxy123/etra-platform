import { describe, expect, it } from 'vitest'
import { packageNote, remainingText, studentSlaText, workDuration, workHoursNote, type InquirySla } from './guidanceInquiries'

const sla = (patch: Partial<InquirySla> = {}): InquirySla => ({
  hours: 48,
  remainingMinutes: 600,
  dueAt: '2026-10-11T14:00:00.000Z',
  overdue: false,
  firstResponseMinutes: null,
  escalated: false,
  breached: false,
  ...patch,
})

describe('packageNote', () => {
  it('يعرض تقويم الخادم الفعلي بدل الوعد بأيام ثابتة', () => {
    const calendar = { timeZone: 'Asia/Riyadh' as const, days: [5], startHour: 18, endHour: 22 }
    expect(packageNote({ included: true, slaHours: 2, direct: true }, calendar)).toContain('الجمعة')
    expect(workHoursNote(calendar)).toContain('١٨')
    expect(workHoursNote(calendar)).not.toContain('الأحد')
  })
  it('المهلة بساعات العمل مع ذكر ساعات العمل نفسها — «٤٨ ساعة» ليست يومين', () => {
    const basic = packageNote({ included: true, slaHours: 48, direct: false })
    expect(basic).toContain('أسئلة مرتبطة بمراحل خطتك')
    expect(basic).toContain('٤٨ ساعة عمل')
    expect(basic).toContain('الأحد–الخميس')
    expect(packageNote({ included: true, slaHours: 8, direct: true })).toContain('مراسلة مباشرة')
  })

  it('باقة بلا أسئلة تُقال صراحة', () => {
    expect(packageNote({ included: false, slaHours: null, direct: false })).toContain('لا تشمل')
  })
})

describe('المدد والمهلة', () => {
  it('دقائق تحت الساعة ثم ساعات', () => {
    expect(workDuration(0)).toBe('أقل من دقيقة عمل')
    expect(workDuration(45)).toBe('٤٥ دقيقة عمل')
    expect(workDuration(600)).toBe('١٠ ساعة عمل')
    expect(workDuration(-90)).toBe('٢ ساعة عمل')
  })

  it('المتبقي للمرشد، والتجاوز بمقداره — أو بلا مقدار عند نهاية الدوام', () => {
    expect(remainingText(sla())).toBe('بقي ١٠ ساعة عمل')
    expect(remainingText(sla({ remainingMinutes: -120, overdue: true }))).toBe('تجاوز المهلة بـ٢ ساعة عمل')
    expect(remainingText(sla({ remainingMinutes: 0, overdue: true }))).toBe('تجاوز المهلة')
    expect(remainingText(sla({ remainingMinutes: null }))).toBe('')
  })
})

describe('studentSlaText', () => {
  it('الموعد كما حسبه الخادم، والتأخر يُقال للطالب', () => {
    expect(studentSlaText({ status: 'WAITING_MENTOR', sla: sla() }, 'الأحد ٥:٠٠ م')).toBe('يردّ مرشدك قبل الأحد ٥:٠٠ م.')
    expect(studentSlaText({ status: 'WAITING_MENTOR', sla: sla({ overdue: true }) }, 'الأحد')).toContain('تأخّر الردّ')
  })

  it('توقف العدّاد عند طلب المعلومة، وزمن أول ردّ بعد الإجابة', () => {
    expect(studentSlaText({ status: 'WAITING_STUDENT', sla: sla({ remainingMinutes: null, dueAt: null }) }, null)).toContain('متوقفة')
    expect(studentSlaText({ status: 'ANSWERED', sla: sla({ firstResponseMinutes: 180 }) }, null)).toBe('أُجيب — أول ردّ بعد ٣ ساعة عمل.')
  })
})
