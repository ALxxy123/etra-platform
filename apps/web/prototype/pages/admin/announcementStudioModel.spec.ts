import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_SPECS } from '../../lib/productImage'
import { internalPath } from '../../components/AnnouncementBanner/AnnouncementBanner'
import {
  contentReady,
  ctaProblem,
  fromRiyadhInput,
  payloadFrom,
  testIsStale,
  toRiyadhInput,
  type AnnouncementDraft,
} from './announcementStudioModel'

const draft = (overrides: Partial<AnnouncementDraft> = {}): AnnouncementDraft => ({
  title: 'معسكر جديد',
  body: 'التسجيل مفتوح',
  audience: 'ALL',
  notifyInApp: true,
  sendEmail: true,
  imageUrls: [],
  ctaLabel: '',
  ctaUrl: '',
  emailSubject: '',
  preheader: '',
  personalize: true,
  featuredCourseId: '',
  excludeEnrolled: true,
  ...overrides,
})

describe('زرّ الدعوة', () => {
  it('يقبل الزرّ الكامل أو غيابه، ويرفض نصفه والروابط الغريبة', () => {
    expect(ctaProblem(draft())).toBeNull()
    expect(ctaProblem(draft({ ctaLabel: 'سجّل', ctaUrl: '/bootcamps/x' }))).toBeNull()
    expect(ctaProblem(draft({ ctaLabel: 'سجّل' }))).toMatch(/معاً/)
    expect(ctaProblem(draft({ ctaLabel: 'سجّل', ctaUrl: 'bootcamps' }))).toMatch(/يبدأ بـ/)
    expect(ctaProblem(draft({ ctaLabel: 'سجّل', ctaUrl: '//evil.example' }))).toMatch(/يبدأ بـ/)
  })

  it('الحفظ لا يرسل زرّاً ناقصاً — الخادم يرفضه فيضيع الحفظ كله', () => {
    const payload = payloadFrom(draft({ ctaLabel: 'سجّل', featuredCourseId: '' }))
    expect(payload.ctaLabel).toBeNull()
    expect(payload.ctaUrl).toBeNull()
    expect(payload.featuredCourseId).toBeNull()
  })
})

describe('الحفظ التلقائي', () => {
  it('لا يحفظ قبل العنوان والمحتوى', () => {
    expect(contentReady(draft({ title: 'ab' }))).toBe(false)
    expect(contentReady(draft({ body: '  ' }))).toBe(false)
    expect(contentReady(draft())).toBe(true)
  })
})

describe('توقيت الرياض', () => {
  it('يحوّل ذهاباً وإياباً بلا انزياح', () => {
    const at = new Date('2026-10-01T15:30:00Z')
    expect(toRiyadhInput(at)).toBe('2026-10-01T18:30')
    expect(fromRiyadhInput('2026-10-01T18:30')?.toISOString()).toBe('2026-10-01T15:30:00.000Z')
    expect(fromRiyadhInput('غير صالح')).toBeNull()
  })
})

describe('تحذير التجربة', () => {
  it('قديمة إن لم تُرسل أو عُدّل الإعلان بعدها', () => {
    expect(testIsStale(null)).toBe(true)
    expect(testIsStale({ lastTestSentAt: null, updatedAt: '2026-09-29T10:00:00Z' })).toBe(true)
    expect(
      testIsStale({ lastTestSentAt: '2026-09-29T10:00:00Z', updatedAt: '2026-09-29T10:00:00Z' }),
    ).toBe(false)
    expect(
      testIsStale({ lastTestSentAt: '2026-09-29T10:00:00Z', updatedAt: '2026-09-29T10:05:00Z' }),
    ).toBe(true)
  })
})

describe('صورة الإعلان', () => {
  it('JPEG بلا قصّ وبعرض ضعف البريد — تظهر في كل عملاء البريد وحادّة على الريتنا', () => {
    const spec = IMAGE_SPECS.announcement
    expect(spec.format).toBe('jpeg')
    expect(spec.fit).toBe('contain')
    expect(spec.max.width).toBe(1200)
    expect(spec.quality).toBeGreaterThanOrEqual(0.92)
    expect(spec.purpose).toBe('announcement-images')
  })

  it('JPEG يُسطَّح على أبيض قبل الرسم — وإلا صارت الشفافية سوداء', () => {
    const source = readFileSync(new URL('../../lib/productImage.ts', import.meta.url), 'utf8')
    expect(source).toMatch(/format === "jpeg"[\s\S]{0,80}fillStyle = "#ffffff"/)
  })
})

describe('رابط زرّ الشريط', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('داخلي فقط', () => {
    vi.stubGlobal('window', { location: { origin: 'https://etra.sa' } })
    expect(internalPath('/bootcamps/x')).toBe('/bootcamps/x')
    expect(internalPath('https://etra.sa/bootcamps/x?y=1')).toBe('/bootcamps/x?y=1')
    expect(internalPath('https://evil.example/x')).toBeNull()
    expect(internalPath('//evil.example/x')).toBeNull()
    expect(internalPath(null)).toBeNull()
  })
})
