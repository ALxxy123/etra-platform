import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BackendError } from './backendClient'
import {
  eligibilityFromError,
  isSaudiMobile,
  NO_TABBY,
  tabbyAdvertisable,
  tabbyConfigOf,
  tabbyOptionView,
  TABBY_AMOUNT_NOT_ELIGIBLE,
  TABBY_CANCEL_MESSAGE,
  TABBY_METHOD_NAME,
  TABBY_UNVERIFIED,
  type EligibilityState,
  type PaymentMethods,
} from './tabby'

const root = resolve(import.meta.dirname, '..')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(tsx?|css)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : []
  })
}

describe('نصوص تابي المعتمدة', () => {
  it('حرفياً كما في توثيقهم', () => {
    expect(TABBY_METHOD_NAME).toBe('ادفع لاحقًا مع تابي')
    expect(TABBY_CANCEL_MESSAGE).toBe(
      'لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.',
    )
  })
})

describe('tabbyConfigOf', () => {
  it('لا إعداد ما لم يكن تابي مفعّلاً بمفتاحه ورمزه', () => {
    expect(tabbyConfigOf(null)).toBeNull()
    expect(tabbyConfigOf(NO_TABBY)).toBeNull()
    expect(
      tabbyConfigOf({ tabby: { enabled: true, publicKey: null, merchantCode: 'ETRA' } }),
    ).toBeNull()
    expect(
      tabbyConfigOf({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA' } }),
    ).toEqual({ publicKey: 'pk', merchantCode: 'ETRA' })
  })
})

describe('isSaudiMobile', () => {
  it.each(['0501234567', '+966501234567', '966501234567', '050 123 4567'])('يقبل %s', (v) =>
    expect(isSaudiMobile(v)).toBe(true),
  )
  it.each(['', '0123', '+971501234567', '05012345'])('يرفض %s', (v) =>
    expect(isSaudiMobile(v)).toBe(false),
  )
})

describe('حدود الثقة في الواجهة', () => {
  const files = sourceFiles(root)

  it('لا مفتاح سرّي لتابي في أي ملف واجهة', () => {
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/sk_(test|live)_/)
    }
  })

  /*
   * فحص تابي (QA round 1): أرقامنا خالفت أرقامهم (١٠٠ ﷼ ⇒ ٢٥٫٣٧ عندنا و٢٥٫٢٩
   * عندهم). فالرسائل من ودجاتهم وحدها — لا معادلة أقساط ولا نصّ مدد في الواجهة.
   */
  it('لا حساب أقساط ولا نصّ مدد مكتوب في الواجهة', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/1\.015/)
      expect(source, file).not.toMatch(/حتى 12 شهر|4 دفعات بقيمة/)
      expect(source, file).not.toContain('checkout.tabby.sa/promos')
    }
  })

  it('سكربتا الودجات الرسميّان من أصل تابي وحده، ومن ملف واحد', () => {
    const loaders = files.filter((file) => /tabby-(promo|card)\.js/.test(readFileSync(file, 'utf8')))
    expect(loaders.map((file) => file.replace(/\\/g, '/').replace(/.*\/prototype\//, ''))).toEqual([
      'lib/tabbyWidgets.ts',
    ])
    const source = readFileSync(join(root, 'lib', 'tabbyWidgets.ts'), 'utf8')
    expect(source).toContain("'https://checkout.tabby.ai/tabby-promo.js'")
    expect(source).toContain("'https://checkout.tabby.ai/tabby-card.js'")
  })
})

const ENABLED: PaymentMethods = {
  tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA', minAmountMinor: 10_100 },
}

describe('إعلان التقسيط يتبع حدّ المنصة المعلن من الخادم', () => {
  it.each([
    [0, false],
    [50, false],
    [99.99, false],
    [100, false],
    [100.99, false],
    [101, true],
    [150, true],
    [1000, true],
  ])('%s ريال ⇒ إعلان: %s', (amount, shown) => {
    expect(tabbyAdvertisable(ENABLED, amount)).toBe(shown)
  })

  it('الحدّ من الخادم لا من الواجهة: ٥٠ ريالاً حدّاً ⇒ ٩٠ يُعلَن', () => {
    expect(tabbyAdvertisable({ tabby: { ...ENABLED.tabby, minAmountMinor: 5_000 } }, 90)).toBe(true)
  })

  it('يفشل مغلقاً: تابي مطفأ، أو بلا حدّ معلن ⇒ لا إعلان', () => {
    expect(tabbyAdvertisable(null, 500)).toBe(false)
    expect(tabbyAdvertisable(NO_TABBY, 500)).toBe(false)
    expect(tabbyAdvertisable({ tabby: { ...ENABLED.tabby, minAmountMinor: null } }, 500)).toBe(false)
    expect(tabbyAdvertisable({ tabby: { enabled: true, publicKey: 'pk', merchantCode: 'ETRA' } }, 500)).toBe(false)
  })
})

describe('خيار تابي في صفحة الدفع — يُعرض بجواب الخادم وحده', () => {
  const checking: EligibilityState = { status: 'checking', result: null }
  const idle: EligibilityState = { status: 'idle', result: null }
  const ready = (result: EligibilityState['result']): EligibilityState => ({ status: 'ready', result })
  const available = ready({ available: true, needsPhone: false })
  const belowMinimum = ready({
    available: false,
    needsPhone: false,
    reason: TABBY_AMOUNT_NOT_ELIGIBLE,
    message: 'التقسيط مع تابي متاح للطلبات بقيمة 101 ريال أو أكثر. اختر وسيلة دفع أخرى.',
  })
  const view = (eligibility: EligibilityState, extra: Partial<Parameters<typeof tabbyOptionView>[0]> = {}) =>
    tabbyOptionView({ configured: true, eligibility, declinedMessage: null, selected: false, phone: '', ...extra })

  it('أثناء الفحص: لا خيار يظهر (لا وميض)، ولا إرسال بتابي', () => {
    expect(view(checking)).toMatchObject({ visible: false, pending: true, ready: false })
  })

  it('الفحص الجاري لا يُلغي اختيار تابي — كوبونٌ يُبقي المبلغ مؤهَّلاً لا يُسقطه', () => {
    expect(view(checking, { selected: true }).deselect).toBe(false)
  })

  it('المبلغ مؤهَّل ⇒ ظاهر وجاهز', () => {
    expect(view(available)).toMatchObject({ visible: true, pending: false, rejection: null, ready: true, deselect: false })
  })

  it('المبلغ دون الحدّ ⇒ مخفيّ (لا معطّل)، ويُلغى اختياره إن كان مختاراً', () => {
    expect(view(belowMinimum)).toMatchObject({ visible: false, rejection: null, ready: false })
    expect(view(belowMinimum, { selected: true }).deselect).toBe(true)
  })

  it('١٥٠ ⇒ كوبون ⇒ ٩٠ ⇒ إزالته ⇒ ١٥٠: ظاهر، فحص، مخفيّ ومُلغى، فحص، ظاهر', () => {
    const steps = [available, checking, belowMinimum, checking, available].map((e) => view(e, { selected: true }))
    expect(steps.map((s) => s.visible)).toEqual([true, false, false, false, true])
    expect(steps.map((s) => s.deselect)).toEqual([false, false, true, false, false])
  })

  it('تعذّر التحقق (شبكة/٥xx) ⇒ مخفيّ — لا يُعرض ما لم يؤكّده الخادم', () => {
    const unverified = ready({ available: false, needsPhone: false, reason: TABBY_UNVERIFIED, message: '' })
    expect(view(unverified)).toMatchObject({ visible: false, ready: false })
  })

  it('رفض تابي نفسها (الفحص المسبق) ⇒ ظاهر معطّل برسالتها المعتمدة', () => {
    const rejected = ready({ available: false, needsPhone: false, reason: 'not_available', message: 'رسالة تابي' })
    expect(view(rejected, { selected: true })).toMatchObject({ visible: true, rejection: 'رسالة تابي', ready: false, deselect: true })
  })

  it('رفض عند الإنشاء (٤٢٢) يعطّل الخيار الظاهر برسالته', () => {
    expect(view(available, { declinedMessage: 'رُفض' })).toMatchObject({ visible: true, rejection: 'رُفض', ready: false })
  })

  it('الجوال مطلوب ⇒ ظاهر، وجاهز حين يصحّ الرقم فقط', () => {
    const phone = ready({ available: false, needsPhone: true })
    expect(view(phone)).toMatchObject({ visible: true, needsPhone: true, ready: false })
    expect(view(phone, { phone: '0501234567' })).toMatchObject({ ready: true })
  })

  it('تابي مطفأ أو مبلغ صفر (لا فحص) ⇒ لا خيار، ويُلغى اختياره', () => {
    expect(view(available, { configured: false })).toMatchObject({ visible: false, pending: false })
    expect(view(idle, { selected: true })).toMatchObject({ visible: false, deselect: true })
  })
})

describe('تصنيف فشل فحص الأهلية بالرمز الثابت لا برقم الحالة', () => {
  it('TABBY_PHONE_REQUIRED وحده يطلب الجوال', () => {
    expect(eligibilityFromError(new BackendError('أدخل رقم جوال', 400, [], undefined, 'TABBY_PHONE_REQUIRED'))).toEqual({
      available: false,
      needsPhone: true,
    })
  })

  it.each([
    ['٤٠٠ كوبون مرفوض بلا رمز', new BackendError('انتهت صلاحية الكوبون', 400)],
    ['٤٠٠ تابي غير متاح', new BackendError('غير متاح', 400, [], undefined, 'TABBY_UNAVAILABLE')],
    ['٤٢٩', new BackendError('محاولات كثيرة', 429)],
    ['٥٠٠', new BackendError('تعذّر', 500)],
    ['شبكة', new TypeError('Failed to fetch')],
  ])('%s ⇒ لا يُعرض تابي (fail closed) ولا يُطلب جوال', (_label, error) => {
    expect(eligibilityFromError(error)).toMatchObject({ available: false, needsPhone: false, reason: TABBY_UNVERIFIED })
  })
})
