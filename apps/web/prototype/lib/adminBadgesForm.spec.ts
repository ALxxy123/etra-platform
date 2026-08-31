import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  badgePayload,
  conditionHint,
  isTextCondition,
  rulePayload,
  slugify,
  validateBadgeForm,
  validateRuleForm,
  type BadgeForm,
  type RuleForm,
} from './adminBadgesForm'

function badgeForm(overrides: Partial<BadgeForm> = {}): BadgeForm {
  return {
    name: 'مستكشف الدورات',
    slug: 'course-explorer',
    description: '',
    icon: '',
    category: '',
    rarity: 'COMMON',
    active: true,
    ...overrides,
  }
}

function ruleForm(overrides: Partial<RuleForm> = {}): RuleForm {
  return {
    eventType: 'COURSE_COMPLETED',
    conditionType: 'COMPLETED_COURSES_COUNT',
    operator: 'GTE',
    conditionValue: '5',
    active: true,
    ...overrides,
  }
}

describe('slugify', () => {
  it('يشتقّ معرّفاً لاتينياً صالحاً', () => {
    expect(slugify('Course Explorer')).toBe('course-explorer')
    expect(slugify('  First   Purchase  ')).toBe('first-purchase')
  })

  it('الاسم العربي وحده يعطي معرّفاً فارغاً فيلزم كتابته يدوياً', () => {
    // مقصود: المخطط يشترط `^[a-z0-9-]+$`، والاشتقاق الصامت لمعرّف مكسور
    // كان سينتج خطأ خادم غير مفهوم بدل حقل يطلب التعبئة.
    expect(slugify('مستكشف الدورات')).toBe('')
  })
})

describe('validateBadgeForm', () => {
  it('يقبل نموذجاً سليماً', () => {
    expect(validateBadgeForm(badgeForm())).toBeNull()
  })

  it('يرفض اسماً قصيراً', () => {
    expect(validateBadgeForm(badgeForm({ name: 'أ' }))).toContain('اسم الوسام')
  })

  it('يرفض معرّفاً عربياً أو بمسافات', () => {
    expect(validateBadgeForm(badgeForm({ slug: 'وسام' }))).toContain('المعرّف')
    expect(validateBadgeForm(badgeForm({ slug: 'two words' }))).toContain(
      'المعرّف',
    )
  })

  it('يرفض رابط أيقونة بلا بروتوكول', () => {
    expect(validateBadgeForm(badgeForm({ icon: 'files.etra.sa/a.png' }))).toContain(
      'http',
    )
  })

  it('الأيقونة اختيارية فالفراغ يمرّ', () => {
    expect(validateBadgeForm(badgeForm({ icon: '   ' }))).toBeNull()
  })
})

describe('badgePayload', () => {
  it('يحوّل الحقول الفارغة إلى undefined لا نصّاً فارغاً', () => {
    // الخادم يرفض '' كرابط غير صالح، فإرساله يُفشل الحفظ برسالة مربكة.
    const body = badgePayload(badgeForm({ icon: '  ', description: '  ' }))
    expect(body.icon).toBeUndefined()
    expect(body.description).toBeUndefined()
  })

  it('يقصّ الفراغات من النصوص المرسلة', () => {
    const body = badgePayload(badgeForm({ name: '  وسام  ', slug: '  a-b  ' }))
    expect(body.name).toBe('وسام')
    expect(body.slug).toBe('a-b')
  })
})

describe('validateRuleForm — المقاييس العددية', () => {
  it('يقبل رقماً', () => {
    expect(validateRuleForm(ruleForm())).toBeNull()
  })

  it('يرفض قيمة غير رقمية — وإلا لم يُمنح الوسام أبداً بلا رسالة', () => {
    // هذا هو العطب الصامت الذي يبرّر وجود هذا التحقّق: القاعدة تُحفظ بنجاح،
    // ثم يسقط الشرط في كل تقييم ولا يشتكي أحد.
    expect(validateRuleForm(ruleForm({ conditionValue: 'خمسة' }))).toContain(
      'عددي',
    )
  })

  it('يرفض القيمة الفارغة', () => {
    expect(validateRuleForm(ruleForm({ conditionValue: '   ' }))).toContain(
      'مطلوبة',
    )
  })

  it('يرفض القيمة السالبة', () => {
    expect(validateRuleForm(ruleForm({ conditionValue: '-3' }))).toContain(
      'سالبة',
    )
  })

  it('يقبل الصفر', () => {
    expect(validateRuleForm(ruleForm({ conditionValue: '0' }))).toBeNull()
  })
})

describe('validateRuleForm — المقاييس النصّية', () => {
  it('يقبل «يساوي» على مقياس نصّي', () => {
    expect(
      validateRuleForm(
        ruleForm({
          conditionType: 'EVENT_COURSE_KIND',
          operator: 'EQ',
          conditionValue: 'BOOTCAMP',
        }),
      ),
    ).toBeNull()
  })

  it('يرفض «أكبر من» على مقياس نصّي', () => {
    expect(
      validateRuleForm(
        ruleForm({
          conditionType: 'EVENT_COURSE_KIND',
          operator: 'GTE',
          conditionValue: 'BOOTCAMP',
        }),
      ),
    ).toContain('نصّي')
  })

  it('يقبل «ضمن القائمة» بقيم مفصولة بفواصل', () => {
    expect(
      validateRuleForm(
        ruleForm({
          conditionType: 'EVENT_COURSE_KIND',
          operator: 'IN',
          conditionValue: 'COURSE, BOOTCAMP',
        }),
      ),
    ).toBeNull()
  })

  it('يرفض «ضمن القائمة» بفواصل بلا قيم', () => {
    expect(
      validateRuleForm(ruleForm({ operator: 'IN', conditionValue: ' , , ' })),
    ).toContain('قيمة واحدة')
  })
})

describe('isTextCondition / conditionHint', () => {
  it('يميّز المقياس النصّي', () => {
    expect(isTextCondition('EVENT_COURSE_KIND')).toBe(true)
    expect(isTextCondition('COMPLETED_COURSES_COUNT')).toBe(false)
  })

  it('لكل مقياس تلميح غير فارغ', () => {
    for (const type of [
      'ALWAYS',
      'EVENT_COURSE_KIND',
      'REGISTRATION_ORDER',
      'TOTAL_SPEND_SAR',
      'COMPLETED_COURSES_COUNT',
    ]) {
      expect(conditionHint(type).length).toBeGreaterThan(0)
    }
  })
})

describe('rulePayload', () => {
  it('يقصّ قيمة الشرط', () => {
    expect(rulePayload(ruleForm({ conditionValue: '  5  ' })).conditionValue).toBe(
      '5',
    )
  })
})

describe('حارس: شاشة الإدارة لا تستعمل useBackendData', () => {
  it('adminBadges تستعمل useBackendResource وحدها', () => {
    // `useBackendData` تفقد حالات ٤٠١/٤٠٣/الفراغ، فتظهر شاشة إدارة فارغة
    // بلا سبب. يحرسها اختبار قائم لبقيّة شاشات الإدارة، وهذا يمدّه للجديدة.
    const source = readFileSync(
      join(__dirname, '..', 'pages', 'adminBadges.tsx'),
      'utf8',
    )
    expect(source).not.toContain('useBackendData(')
    expect(source).toContain('useBackendResource')
  })
})
