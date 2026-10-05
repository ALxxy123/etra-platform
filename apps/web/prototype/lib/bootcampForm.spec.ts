import { describe, expect, it } from 'vitest'
import {
  EMPTY_BOOTCAMP_FORM,
  bootcampPayload,
  bootcampToForm,
  isoToRiyadhInput,
  parseFeatures,
  riyadhInputToIso,
  validateBootcampForm,
  type BootcampFormValues,
} from './bootcampForm'

function form(overrides: Partial<BootcampFormValues> = {}): BootcampFormValues {
  return {
    ...EMPTY_BOOTCAMP_FORM,
    title: 'معسكر الذكاء الاصطناعي',
    slug: 'ai-bootcamp',
    price: '330',
    ...overrides,
  }
}

describe('توقيت الرياض', () => {
  it('يقرأ ما يكتبه الأدمن بتوقيت الرياض لا بتوقيت جهازه', () => {
    // ٨:٠٠ مساءً بالرياض = ١٧:٠٠ UTC مهما كان جهاز الأدمن
    expect(riyadhInputToIso('2026-12-08T20:00')).toBe('2026-12-08T17:00:00.000Z')
  })

  it('يعيد العرض بتوقيت الرياض', () => {
    expect(isoToRiyadhInput('2026-12-08T17:00:00.000Z')).toBe('2026-12-08T20:00')
  })

  it('يدور دورة كاملة بلا انزياح', () => {
    const local = '2026-01-01T00:30'
    expect(isoToRiyadhInput(riyadhInputToIso(local))).toBe(local)
  })

  it('يقبل القيمة بثوانٍ كما ترسلها بعض المتصفّحات', () => {
    expect(riyadhInputToIso('2026-12-08T20:00:00')).toBe('2026-12-08T17:00:00.000Z')
  })

  it('الفارغ والتالف يصيران null لا Invalid Date', () => {
    expect(riyadhInputToIso('')).toBeNull()
    expect(riyadhInputToIso('  ')).toBeNull()
    expect(riyadhInputToIso('ليس تاريخاً')).toBeNull()
    expect(isoToRiyadhInput(null)).toBe('')
    expect(isoToRiyadhInput('ليس تاريخاً')).toBe('')
  })
})

describe('التحقّق — مرآة قيود القاعدة', () => {
  it('يقبل نموذجاً سليماً', () => {
    expect(validateBootcampForm(form())).toBeNull()
  })

  it('يرفض سعر شطب لا يفوق السعر (courses_compare_at_above_price)', () => {
    expect(validateBootcampForm(form({ compareAtPrice: '330' }))).toMatch(/أعلى من السعر/)
    expect(validateBootcampForm(form({ compareAtPrice: '200' }))).toMatch(/أعلى من السعر/)
    expect(validateBootcampForm(form({ compareAtPrice: '650' }))).toBeNull()
  })

  it('يرفض نهاية قبل بداية (courses_dates_ordered)', () => {
    const bad = form({ startsAt: '2026-12-18T20:00', endsAt: '2026-12-08T20:00' })
    expect(validateBootcampForm(bad)).toMatch(/النهاية قبل تاريخ البداية/)
  })

  it('يقبل تساوي البداية والنهاية — القاعدة تقبله', () => {
    const same = form({ startsAt: '2026-12-08T20:00', endsAt: '2026-12-08T20:00' })
    expect(validateBootcampForm(same)).toBeNull()
  })

  it('يرفض مقاعد صفراً أو كسراً (courses_seats_positive)', () => {
    expect(validateBootcampForm(form({ seats: '0' }))).toMatch(/عدد صحيح موجب/)
    expect(validateBootcampForm(form({ seats: '-5' }))).toMatch(/عدد صحيح موجب/)
    expect(validateBootcampForm(form({ seats: '2.5' }))).toMatch(/عدد صحيح موجب/)
    // الفراغ = مقاعد بلا حدّ، لا خطأ
    expect(validateBootcampForm(form({ seats: '' }))).toBeNull()
    expect(validateBootcampForm(form({ seats: '40' }))).toBeNull()
  })

  it('يرفض نهاية بلا بداية — تبقى الحالة «غير مجدول» أبداً', () => {
    expect(validateBootcampForm(form({ endsAt: '2026-12-18T20:00' }))).toMatch(
      /البداية قبل تاريخ النهاية/,
    )
  })

  it('يرفض slug عربياً أو بحروف كبيرة', () => {
    expect(validateBootcampForm(form({ slug: 'معسكر' }))).toMatch(/slug/)
    expect(validateBootcampForm(form({ slug: 'AI-Bootcamp' }))).toMatch(/slug/)
  })

  it('المسجّل يتجاوز فحوص تاريخ البداية والنهاية — حقول مخفيّة لا تُرفض', () => {
    const recorded = form({
      deliveryMode: 'RECORDED',
      endsAt: '2026-12-18T20:00',
    })
    expect(validateBootcampForm(recorded)).toBeNull()
  })

  it('يرفض رابط ديسكورد غير صالح ويقبل https', () => {
    expect(validateBootcampForm(form({ discordUrl: 'discord.gg/etra' }))).toMatch(/ديسكورد/)
    expect(validateBootcampForm(form({ discordUrl: 'https://discord.gg/etra' }))).toBeNull()
  })

  it('يقبل معسكراً بلا تواريخ — «غير مجدول» حالة مشروعة', () => {
    expect(validateBootcampForm(form({ startsAt: '', endsAt: '' }))).toBeNull()
  })

  it('المميزات: سطر لكل ميزة والفارغ لا الميت يُحذف', () => {
    expect(
      parseFeatures('شهادة إتمام\n\n  تسجيلات الجلسات  \n\n'),
    ).toEqual(['شهادة إتمام', 'تسجيلات الجلسات'])
    expect(parseFeatures('')).toEqual([])
  })

  it('يرفض أكثر من ١٢ ميزة — قائمة لا صفحة', () => {
    const many = Array.from({ length: 13 }, (_, i) => `ميزة ${i}`).join('\n')
    expect(validateBootcampForm(form({ features: many }))).toMatch(/١٢/)
    expect(validateBootcampForm(form({ features: 'ميزة واحدة' }))).toBeNull()
  })

  it('يرفض ميزة أطول من ١٢٠ حرفاً — سطرٌ قصير لا جملة', () => {
    const long = 'م'.repeat(121)
    expect(validateBootcampForm(form({ features: long }))).toMatch(/١٢٠/)
  })
})

describe('جسم الطلب', () => {
  it('يمسح حقول المعسكر بـnull ويمسح النصّ الحرّ بنصّ فارغ', () => {
    // الفرق ليس اعتباطاً: `null` لحقل نصّي و`''` لحقل تاريخ كلاهما يرتدّ
    // بخطأ تحقّق من الخادم.
    const payload = bootcampPayload(form())

    expect(payload.compareAtPrice).toBeNull()
    expect(payload.seats).toBeNull()
    expect(payload.startsAt).toBeNull()
    expect(payload.mentorId).toBeNull()
    expect(payload.discordUrl).toBeNull()
    expect(payload.thumbnailUrl).toBeNull()
    expect(payload.shortDescription).toBe('')
    expect(payload.description).toBe('')
  })

  it('يعلن النوع معسكراً — بدونه يُنشأ دورة عادية', () => {
    expect(bootcampPayload(form()).kind).toBe('BOOTCAMP')
  })

  it('يشتقّ المجانية من السعر لا من خانة مستقلّة', () => {
    expect(bootcampPayload(form({ price: '330' })).isFree).toBe(false)
    expect(bootcampPayload(form({ price: '0' })).isFree).toBe(true)
  })

  it('يحوّل الأرقام والتواريخ لا يمرّرها نصّاً', () => {
    const payload = bootcampPayload(
      form({ compareAtPrice: '650', seats: '40', startsAt: '2026-12-08T20:00' }),
    )

    expect(payload.price).toBe(330)
    expect(payload.compareAtPrice).toBe(650)
    expect(payload.seats).toBe(40)
    expect(payload.startsAt).toBe('2026-12-08T17:00:00.000Z')
  })

  it('المسجّل يُصفَّر تاريخاه صراحةً — لا تبقى قيم مخفيّة تُحسب', () => {
    const payload = bootcampPayload(
      form({
        deliveryMode: 'RECORDED',
        startsAt: '2026-12-08T20:00',
        endsAt: '2026-12-18T20:00',
      }),
    )

    expect(payload.deliveryMode).toBe('RECORDED')
    expect(payload.startsAt).toBeNull()
    expect(payload.endsAt).toBeNull()
  })

  it('المميزات مصفوفة في الحمولة — والقائمة الفارغة تمسح القائمة القديمة', () => {
    expect(
      bootcampPayload(form({ features: 'شهادة إتمام\nتسجيلات الجلسات' }))
        .features,
    ).toEqual(['شهادة إتمام', 'تسجيلات الجلسات'])

    expect(bootcampPayload(form({ features: '  ' })).features).toEqual([])
  })

  it('يقرأ المميزات من معسكر قائم سطراً لكل ميزة، ويؤمّن الاستجابة القديمة', () => {
    const withFeatures = bootcampToForm({
      mentor: null,
      course: {
        title: 'ت',
        slug: 's',
        price: 0,
        features: ['شهادة إتمام', 'مجتمع خاص'],
      },
    })
    expect(withFeatures.features).toBe('شهادة إتمام\nمجتمع خاص')

    const old = bootcampToForm({
      mentor: null,
      course: { title: 'ت', slug: 's', price: 0 },
    })
    expect(old.features).toBe('')
  })

  it('يقرأ النوع من معسكر قائم ويؤمّن الاستجابات القديمة', () => {
    const old = bootcampToForm({
      mentor: null,
      course: { title: 'ت', slug: 's', price: 0 },
    })
    // استجابة بلا الحقلين = معسكر أُنشئ قبل وجودهما، وكلّها كانت مباشرة
    expect(old.deliveryMode).toBe('LIVE')
    expect(old.comingSoon).toBe(false)

    const recorded = bootcampToForm({
      mentor: null,
      course: {
        title: 'ت',
        slug: 's',
        price: 0,
        deliveryMode: 'RECORDED',
        comingSoon: true,
      },
    })
    expect(recorded.deliveryMode).toBe('RECORDED')
    expect(recorded.comingSoon).toBe(true)
  })

  it('يحفظ خيار الشهادة ولا يوقفها لاستجابة قديمة بلا الحقل', () => {
    // استجابة بلا الحقل = معسكر يُصدر شهادته؛ قراءتها «لا» توقفها بحفظ عنوان
    const old = bootcampToForm({
      mentor: null,
      course: { title: 'ت', slug: 's', price: 0 },
    })
    expect(old.hasCertificate).toBe(true)
    expect(EMPTY_BOOTCAMP_FORM.hasCertificate).toBe(true)

    const off = bootcampToForm({
      mentor: null,
      course: { title: 'ت', slug: 's', price: 0, hasCertificate: false },
    })
    expect(off.hasCertificate).toBe(false)
    expect(bootcampPayload(off).hasCertificate).toBe(false)
  })
})

describe('ملء النموذج للتعديل', () => {
  it('يعيد ما أُرسل كما هو — دورة كاملة بلا انزياح', () => {
    const filled = form({
      compareAtPrice: '650',
      seats: '40',
      startsAt: '2026-12-08T20:00',
      endsAt: '2026-12-18T23:00',
      enrollmentClosesAt: '2026-12-07T20:00',
      discordUrl: 'https://discord.gg/etra',
      thumbnailUrl: 'https://cdn.etra.sa/a.png',
      shortDescription: 'عشرة أيام',
      mentorId: '11111111-1111-1111-1111-111111111111',
      status: 'PUBLISHED',
    })
    const payload = bootcampPayload(filled)

    const roundTripped = bootcampToForm({
      mentor: null,
      course: {
        title: payload.title as string,
        slug: payload.slug as string,
        shortDescription: payload.shortDescription as string,
        description: payload.description as string,
        thumbnailUrl: payload.thumbnailUrl as string,
        // الخادم يعيد الأسعار نصّاً (Decimal) لا رقماً
        price: String(payload.price),
        compareAtPrice: String(payload.compareAtPrice),
        seats: payload.seats as number,
        startsAt: payload.startsAt as string,
        endsAt: payload.endsAt as string,
        enrollmentClosesAt: payload.enrollmentClosesAt as string,
        discordUrl: payload.discordUrl as string,
        mentorId: payload.mentorId as string,
        level: payload.level as string,
        status: payload.status as string,
      },
    })

    expect(roundTripped).toEqual(filled)
  })

  it('يقرأ المرشد من العلاقة حين لا يصل mentorId مسطّحاً', () => {
    const values = bootcampToForm({
      mentor: { id: 'm-1' },
      course: { title: 'ت', slug: 's', price: 0 },
    })

    expect(values.mentorId).toBe('m-1')
  })
})

describe('شركاء المعسكر في النموذج', () => {
  const P1 = '11111111-1111-4111-8111-111111111111'
  const P2 = '22222222-2222-4222-8222-222222222222'

  it('الحمولة ترسل الشركاء بترتيب الصفوف، والفارغة تفكّهم', () => {
    const payload = bootcampPayload(
      form({
        partners: [
          { partnerId: ` ${P2} `, type: 'SPONSORSHIP' },
          { partnerId: P1, type: 'PARTNERSHIP' },
        ],
      }),
    )
    expect(payload.partners).toEqual([
      { partnerId: P2, type: 'SPONSORSHIP' },
      { partnerId: P1, type: 'PARTNERSHIP' },
    ])
    expect(bootcampPayload(form()).partners).toEqual([])
    // التأكيد وقفة في الواجهة لا حقل في العقد.
    expect(bootcampPayload(form())).not.toHaveProperty('accreditationConfirmed')
  })

  it('يرفض صفّاً بلا جهة، وتكرار الجهة، وأكثر من ثلاثة', () => {
    expect(validateBootcampForm(form({ partners: [{ partnerId: '', type: 'PARTNERSHIP' }] }))).toContain('اختر الجهة')
    expect(
      validateBootcampForm(
        form({ partners: [P1, P1].map((partnerId) => ({ partnerId, type: 'PARTNERSHIP' as const })) }),
      ),
    ).toContain('مرتين')
    const four = ['a', 'b', 'c', 'd'].map((partnerId) => ({ partnerId, type: 'COLLABORATION' as const }))
    expect(validateBootcampForm(form({ partners: four }))).toContain('٣')
  })

  it('«معتمد من» لا يُحفظ بلا تأكيد صريح', () => {
    const partners = [{ partnerId: P1, type: 'ACCREDITATION' as const }]
    expect(validateBootcampForm(form({ partners }))).toContain('اعتماد')
    expect(validateBootcampForm(form({ partners, accreditationConfirmed: true }))).toBeNull()
  })

  it('يملأ الشركاء من معسكر قائم، والاعتماد المحفوظ لا يُطلب تأكيده مجدداً', () => {
    const values = bootcampToForm({
      partners: [
        { id: P1, type: 'ACCREDITATION' },
        { id: P2, type: 'PARTNERSHIP' },
      ],
      course: { title: 'معسكر', slug: 'camp', price: 0 },
    })
    expect(values.partners).toEqual([
      { partnerId: P1, type: 'ACCREDITATION' },
      { partnerId: P2, type: 'PARTNERSHIP' },
    ])
    expect(values.accreditationConfirmed).toBe(true)
    expect(bootcampToForm({ course: { title: 'x', slug: 'x', price: 0 } }).partners).toEqual([])
  })
})

it('يقبل إدخال جهة جديدة داخل المعسكر ويتحقق من الاسم والشعار', () => {
  const partner = { partnerId: '', name: 'جهة التدريب', logoUrl: 'https://cdn.etra.sa/logo.png', type: 'PARTNERSHIP' as const }
  expect(validateBootcampForm(form({ partners: [partner] }))).toBeNull()
  expect(validateBootcampForm(form({ partners: [{ ...partner, name: ' ' }] }))).toContain('اسم الجهة')
  expect(validateBootcampForm(form({ partners: [{ ...partner, logoUrl: null }] }))).toContain('شعار')
  expect(validateBootcampForm(form({ partners: [partner, { ...partner, name: 'جهة ثانية' }] }))).toBeNull()
})

it('يحمل اسم الجهة وشعارها عند تعديل المعسكر', () => {
  const partner = { id: 'partner-1', name: 'جهة التدريب', logoUrl: 'https://cdn.etra.sa/logo.png', type: 'PARTNERSHIP' as const }
  const values = bootcampToForm({ partners: [partner], course: { title: 'معسكر', slug: 'camp', price: 0 } })
  expect(values.partners[0]).toMatchObject({ partnerId: partner.id, name: partner.name, logoUrl: partner.logoUrl, originalName: partner.name, originalLogoUrl: partner.logoUrl })
  expect(bootcampPayload(values).partners).toEqual([{ partnerId: partner.id, type: partner.type }])
})

describe('الأسئلة الشائعة', () => {
  const faq = (question: string, answer: string) => ({ question, answer })

  it('الصفوف الفارغة تُهمل والباقي يُقصّ في الحمولة', () => {
    const payload = bootcampPayload(form({ faqs: [faq('  متى يبدأ؟ ', ' الأسبوع القادم '), faq('', '')] }))
    expect(payload.faqs).toEqual([faq('متى يبدأ؟', 'الأسبوع القادم')])
  })

  it('القائمة الفارغة تُرسل مصفوفة تمسح القديم', () => {
    expect(bootcampPayload(form()).faqs).toEqual([])
  })

  it('نصف الصفّ خطأ يُسمّى برقمه', () => {
    expect(validateBootcampForm(form({ faqs: [faq('متى يبدأ المعسكر؟', '')] }))).toMatch(/السؤال ١.*جوابه/)
    expect(validateBootcampForm(form({ faqs: [faq('', 'جواب بلا سؤال')] }))).toMatch(/نصّ السؤال/)
  })

  it('السقوف مرآة المُحقِّق', () => {
    const many = Array.from({ length: 16 }, (_, i) => faq(`سؤال ${i + 1}؟`, 'جواب'))
    expect(validateBootcampForm(form({ faqs: many }))).toMatch(/١٥/)
    expect(validateBootcampForm(form({ faqs: [faq('س'.repeat(201), 'جواب')] }))).toMatch(/٢٠٠/)
    expect(validateBootcampForm(form({ faqs: [faq('سؤال؟', 'ج'.repeat(1501))] }))).toMatch(/١٥٠٠/)
  })

  it('تُملأ من معسكر قائم، وغيابها بلا أسئلة', () => {
    const base = { course: { title: 'م', slug: 'abc', price: 0 } }
    expect(bootcampToForm(base).faqs).toEqual([])
    expect(
      bootcampToForm({ course: { ...base.course, faqs: [faq('س؟', 'ج')] } }).faqs,
    ).toEqual([faq('س؟', 'ج')])
  })
})
