/**
 * معاينة المعسكر قبل الحفظ، وجاهزيّته للنشر — بلا React.
 *
 * - `bootcampFromForm` يبني من قيم النموذج المعسكرَ كما سيصل الزائر من الخادم،
 *   فتُرسم به البطاقة والصفحة الحقيقيتان نفسُهما: لا نسخة ثانية من التصميم
 *   تنحرف عن الأصل.
 * - `bootcampReadiness` يجيب سؤال الأدمن قبل النشر: ما الناقص؟
 *
 * الحالة هنا تقديرٌ على ساعة جهاز الأدمن لأغراض المعاينة وحدها؛ الخادم هو
 * الحَكَم الفعلي (راجع `bootcamps.ts`).
 */

import {
  cleanFaqs,
  parseFeatures,
  riyadhInputToIso,
  type BootcampFormValues,
} from './bootcampForm'
import type {
  Bootcamp,
  BootcampMentor,
  BootcampState,
} from './bootcamps'
import type { BootcampPartner } from './partners'

export type PreviewContext = {
  mentor: BootcampMentor | null
  /** منهج المعسكر المحفوظ إن كان تعديلاً — النموذج لا يحرّره. */
  curriculum?: Bootcamp['curriculum']
  seatsTaken?: number
  now?: Date
}

function previewState(
  recorded: boolean,
  startsAt: string | null,
  endsAt: string | null,
  now: Date,
): BootcampState {
  if (recorded) return 'AVAILABLE'
  if (!startsAt) return 'UNSCHEDULED'
  const t = now.getTime()
  if (t < new Date(startsAt).getTime()) return 'UPCOMING'
  if (endsAt && t > new Date(endsAt).getTime()) return 'ENDED'
  return 'RUNNING'
}

/** النموذج ← معسكرٌ بشكل استجابة الخادم، جاهزٌ للبطاقة وصفحة التفاصيل. */
export function bootcampFromForm(
  form: BootcampFormValues,
  context: PreviewContext,
): Bootcamp {
  const now = context.now ?? new Date()
  const recorded = form.deliveryMode === 'RECORDED'
  const startsAt = recorded ? null : riyadhInputToIso(form.startsAt)
  const endsAt = recorded ? null : riyadhInputToIso(form.endsAt)
  const closesAt = riyadhInputToIso(form.enrollmentClosesAt)
  const price = Number(form.price) || 0
  const compareAt = form.compareAtPrice.trim() ? Number(form.compareAtPrice) : null
  const seats = form.seats.trim() ? Number(form.seats) : null
  const seatsTaken = context.seatsTaken ?? 0
  const seatsLeft = seats === null ? null : Math.max(0, seats - seatsTaken)
  const state = previewState(recorded, startsAt, endsAt, now)

  const soldOut = seatsLeft === 0
  const closed = closesAt !== null && new Date(closesAt).getTime() <= now.getTime()
  const closedReason = soldOut ? 'SOLD_OUT' : closed ? 'ENROLLMENT_CLOSED' : null

  const partners: BootcampPartner[] = form.partners
    .filter((link) => (link.name ?? '').trim().length > 0)
    .map((link, index) => ({
      id: link.partnerId || link.clientId || `preview-${index}`,
      slug: '',
      name: (link.name ?? '').trim(),
      logoUrl: link.logoUrl ?? null,
      websiteUrl: null,
      bio: null,
      type: link.type,
      hasPage: false,
    }))

  return {
    state,
    enrollmentOpen: closedReason === null,
    closedReason,
    seatsLeft,
    seatsTaken,
    refundable: !recorded && startsAt !== null && new Date(startsAt) > now,
    mentor: context.mentor,
    partners,
    curriculum: context.curriculum,
    discordUrl: null,
    course: {
      id: 'preview',
      createdAt: now.toISOString(),
      title: form.title.trim() || 'عنوان المعسكر',
      slug: form.slug.trim() || 'bootcamp-slug',
      shortDescription: form.shortDescription.trim() || null,
      description: form.description.trim() || null,
      thumbnailUrl: form.thumbnailUrl.trim() || null,
      price,
      compareAtPrice: compareAt,
      isFree: price === 0,
      level: form.level,
      durationMinutes: form.durationHours.trim()
        ? Math.round(Number(form.durationHours) * 60) || 0
        : 0,
      startsAt,
      endsAt,
      seats,
      deliveryMode: form.deliveryMode,
      comingSoon: form.comingSoon,
      features: parseFeatures(form.features),
      faqs: cleanFaqs(form.faqs),
      hasCertificate: form.hasCertificate,
      status: form.status,
      kind: 'BOOTCAMP',
      mentorId: form.mentorId || null,
      enrollmentClosesAt: closesAt,
      discordUrl: form.discordUrl.trim() || null,
    },
  }
}

/** أقسام النموذج بترتيبها — معرّفاتها مراسي التنقّل. */
export const BOOTCAMP_FORM_SECTIONS = [
  { id: 'basics', label: 'الأساسيات', hint: 'العنوان والوصف والغلاف' },
  { id: 'pricing', label: 'السعر والمقاعد', hint: 'التسعير والسعة والمدة' },
  { id: 'schedule', label: 'المواعيد', hint: 'البداية والنهاية والإقفال' },
  { id: 'content', label: 'المحتوى والمميزات', hint: 'ما يحصل عليه المشترك' },
  { id: 'team', label: 'المرشد والشركاء', hint: 'من يقدّم المعسكر' },
  { id: 'settings', label: 'الإعدادات والنشر', hint: 'المستوى والشهادة والحالة' },
] as const

export type BootcampSectionId = (typeof BOOTCAMP_FORM_SECTIONS)[number]['id']

export type ReadinessItem = {
  id: string
  section: BootcampSectionId
  label: string
  /** `required` يمنع النشر المنطقي · `recommended` يُحسّن الصفحة فقط. */
  level: 'required' | 'recommended'
  done: boolean
  /** ما يفعله الأدمن لإكمالها. */
  tip: string
}

export function bootcampReadiness(form: BootcampFormValues): ReadinessItem[] {
  const recorded = form.deliveryMode === 'RECORDED'
  const features = parseFeatures(form.features)
  const startsAt = riyadhInputToIso(form.startsAt)
  const hours = Number(form.durationHours)

  const items: ReadinessItem[] = [
    {
      id: 'title',
      section: 'basics',
      label: 'عنوان واضح',
      level: 'required',
      done: form.title.trim().length >= 3,
      tip: 'اكتب عنواناً من ٣ أحرف فأكثر.',
    },
    {
      id: 'slug',
      section: 'basics',
      label: 'رابط (slug) صالح',
      level: 'required',
      done: /^[a-z0-9-]{3,}$/.test(form.slug.trim()),
      tip: 'أحرف إنجليزية صغيرة وأرقام وشرطات.',
    },
    {
      id: 'short',
      section: 'basics',
      label: 'وصف مختصر للبطاقة',
      level: 'required',
      done: form.shortDescription.trim().length >= 20,
      tip: 'جملتان تلخّصان المعسكر (٢٠ حرفاً فأكثر).',
    },
    {
      id: 'description',
      section: 'basics',
      label: 'وصف كامل',
      level: 'recommended',
      done: form.description.trim().length >= 120,
      tip: 'اشرح ما سيتعلّمه المشترك وكيف يسير المعسكر.',
    },
    {
      id: 'cover',
      section: 'basics',
      label: 'صورة غلاف',
      level: 'recommended',
      done: form.thumbnailUrl.trim().length > 0,
      tip: 'بلا غلاف تظهر صورة إترا الاحتياطية.',
    },
    {
      id: 'hours',
      section: 'pricing',
      label: 'عدد الساعات',
      level: 'required',
      done: Number.isFinite(hours) && hours > 0,
      tip: 'يظهر للزائر ويُطبع في الشهادة.',
    },
    {
      id: 'features',
      section: 'content',
      label: 'ثلاث مميزات على الأقل',
      level: 'recommended',
      done: features.length >= 3,
      tip: 'سطر لكل ميزة — تظهر قائمةً مُعلَّمة في الصفحة.',
    },
    {
      id: 'faqs',
      section: 'content',
      label: 'سؤالان شائعان على الأقل',
      level: 'recommended',
      done: cleanFaqs(form.faqs).length >= 2,
      tip: 'تجيب عن أسئلة المشتري قبل أن يسألها وتقلّل رسائل الدعم.',
    },
    {
      id: 'mentor',
      section: 'team',
      label: 'مرشد مسنَد',
      level: 'recommended',
      done: form.mentorId.trim().length > 0,
      tip: 'بلا مرشد لا أحد يدير الجلسات والتسجيلات.',
    },
  ]

  if (!recorded) {
    items.splice(6, 0, {
      id: 'dates',
      section: 'schedule',
      label: 'موعد البداية',
      level: 'required',
      done: startsAt !== null,
      tip: 'بدونه تبقى الحالة «غير مجدول» للزائر.',
    })
  }
  return items
}

/** ملخّص الجاهزية: كم أُنجز، وهل اكتملت المطلوبات. */
export function readinessSummary(items: ReadinessItem[]): {
  done: number
  total: number
  requiredMissing: ReadinessItem[]
  percent: number
} {
  const done = items.filter((item) => item.done).length
  return {
    done,
    total: items.length,
    requiredMissing: items.filter((i) => i.level === 'required' && !i.done),
    percent: items.length ? Math.round((done / items.length) * 100) : 0,
  }
}

/** الأقسام التي فيها نقصٌ، لتلوين شريط التنقّل. */
export function incompleteSections(
  items: ReadinessItem[],
): Record<BootcampSectionId, { missing: number; requiredMissing: number }> {
  const result = Object.fromEntries(
    BOOTCAMP_FORM_SECTIONS.map(({ id }) => [id, { missing: 0, requiredMissing: 0 }]),
  ) as Record<BootcampSectionId, { missing: number; requiredMissing: number }>
  for (const item of items) {
    if (item.done) continue
    result[item.section].missing += 1
    if (item.level === 'required') result[item.section].requiredMissing += 1
  }
  return result
}

/** مدة المعسكر بالأيام للملخّص الحيّ في قسم المواعيد، أو `null`. */
export function scheduleSpanDays(form: BootcampFormValues): number | null {
  const start = riyadhInputToIso(form.startsAt)
  const end = riyadhInputToIso(form.endsAt)
  if (!start || !end) return null
  const span = new Date(end).getTime() - new Date(start).getTime()
  if (span < 0) return null
  return Math.floor(span / 86_400_000) + 1
}
