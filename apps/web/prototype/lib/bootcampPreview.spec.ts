import { describe, expect, it } from 'vitest'
import { EMPTY_BOOTCAMP_FORM, type BootcampFormValues } from './bootcampForm'
import {
  bootcampFromForm,
  bootcampReadiness,
  incompleteSections,
  readinessSummary,
  scheduleSpanDays,
} from './bootcampPreview'

const NOW = new Date('2026-10-05T09:00:00Z')

const filled: BootcampFormValues = {
  ...EMPTY_BOOTCAMP_FORM,
  title: 'معسكر الذكاء الاصطناعي',
  slug: 'ai-bootcamp',
  shortDescription: 'ابنِ مشروعاً حقيقياً مع مرشد ممارس خلال أسابيع.',
  description: 'ن'.repeat(200),
  thumbnailUrl: 'https://cdn.example/cover.webp',
  price: '300',
  compareAtPrice: '500',
  durationHours: '12',
  seats: '20',
  startsAt: '2026-11-01T20:00',
  endsAt: '2026-11-15T20:00',
  features: 'ميزة ١\nميزة ٢\nميزة ٣',
  mentorId: 'm1',
  faqs: [
    { question: 'متى يبدأ المعسكر؟', answer: 'في الموعد المعلن.' },
    { question: 'هل توجد شهادة؟', answer: 'نعم عند الإتمام.' },
  ],
}

describe('bootcampFromForm', () => {
  it('يبني معسكراً قادماً بمقاعد وخصم من قيم النموذج', () => {
    const b = bootcampFromForm(filled, { mentor: null, seatsTaken: 5, now: NOW })
    expect(b.state).toBe('UPCOMING')
    expect(b.seatsLeft).toBe(15)
    expect(b.enrollmentOpen).toBe(true)
    expect(b.refundable).toBe(true)
    expect(b.course.compareAtPrice).toBe(500)
    expect(b.course.durationMinutes).toBe(720)
    expect(b.course.features).toHaveLength(3)
    // الموعد يُقرأ بتوقيت الرياض لا بتوقيت الجهاز
    expect(b.course.startsAt).toBe('2026-11-01T17:00:00.000Z')
  })

  it('المسجّل متاح فوراً بلا مواعيد', () => {
    const b = bootcampFromForm({ ...filled, deliveryMode: 'RECORDED' }, { mentor: null, now: NOW })
    expect(b.state).toBe('AVAILABLE')
    expect(b.course.startsAt).toBeNull()
    expect(b.refundable).toBe(false)
  })

  it('نفاد المقاعد وإقفال التسجيل يقفلان الشراء بسببهما', () => {
    const sold = bootcampFromForm(filled, { mentor: null, seatsTaken: 20, now: NOW })
    expect(sold.closedReason).toBe('SOLD_OUT')
    expect(sold.enrollmentOpen).toBe(false)
    const closed = bootcampFromForm(
      { ...filled, enrollmentClosesAt: '2026-10-01T00:00' },
      { mentor: null, now: NOW },
    )
    expect(closed.closedReason).toBe('ENROLLMENT_CLOSED')
  })

  it('بلا موعد بداية تبقى الحالة غير مجدول، وبلا مقاعد لا حدّ', () => {
    const b = bootcampFromForm({ ...filled, startsAt: '', endsAt: '', seats: '' }, { mentor: null, now: NOW })
    expect(b.state).toBe('UNSCHEDULED')
    expect(b.seatsLeft).toBeNull()
  })

  it('الشريك بلا اسم لا يُعرض', () => {
    const b = bootcampFromForm(
      { ...filled, partners: [{ partnerId: '', clientId: 'c', type: 'PARTNERSHIP', name: ' ' }] },
      { mentor: null, now: NOW },
    )
    expect(b.partners).toEqual([])
  })
})

describe('bootcampReadiness', () => {
  it('النموذج الفارغ ينقصه المطلوب في الأساسيات والساعات والموعد', () => {
    const summary = readinessSummary(bootcampReadiness(EMPTY_BOOTCAMP_FORM))
    expect(summary.requiredMissing.map((i) => i.id)).toEqual(
      expect.arrayContaining(['title', 'slug', 'short', 'hours', 'dates']),
    )
  })

  it('النموذج المكتمل جاهز ١٠٠٪', () => {
    const summary = readinessSummary(bootcampReadiness(filled))
    expect(summary.requiredMissing).toEqual([])
    expect(summary.percent).toBe(100)
  })

  it('المعسكر المسجّل لا يُطالَب بموعد', () => {
    const items = bootcampReadiness({ ...EMPTY_BOOTCAMP_FORM, deliveryMode: 'RECORDED' })
    expect(items.some((i) => i.id === 'dates')).toBe(false)
  })

  it('يوزّع النقص على الأقسام', () => {
    const sections = incompleteSections(bootcampReadiness({ ...filled, mentorId: '', thumbnailUrl: '' }))
    expect(sections.team.missing).toBe(1)
    expect(sections.basics.missing).toBe(1)
    expect(sections.basics.requiredMissing).toBe(0)
    expect(sections.pricing.missing).toBe(0)
  })
})

describe('scheduleSpanDays', () => {
  it('يعدّ يومَي البداية والنهاية', () => {
    expect(scheduleSpanDays(filled)).toBe(15)
  })
  it('null حين ينقص أحد التاريخين أو تنعكس', () => {
    expect(scheduleSpanDays({ ...filled, endsAt: '' })).toBeNull()
    expect(scheduleSpanDays({ ...filled, endsAt: '2026-10-01T00:00' })).toBeNull()
  })
})
