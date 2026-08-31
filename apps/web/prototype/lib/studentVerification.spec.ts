import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  RESEND_COOLDOWN_SECONDS,
  formatCooldown,
  formatVerifiedUntil,
  methodLabel,
  stageOf,
  validateCode,
  validateUniversityEmail,
  type StudentStatus,
} from './studentVerification'

function status(overrides: Partial<StudentStatus> = {}): StudentStatus {
  return {
    verified: false,
    studentEmail: null,
    verifiedAt: null,
    verifiedUntil: null,
    method: null,
    university: null,
    discountPct: 0,
    pendingProof: null,
    ...overrides,
  }
}

const NO_LOCAL = { codeRequested: false, unsupported: false }

describe('stageOf', () => {
  it('الموثَّق يرى شاشة التوثيق مهما كانت الحالة المحلية', () => {
    // حالة محلية عالقة كانت ستُظهر للموثَّق نموذج إدخال بريد بعد إعادة تحميل.
    expect(
      stageOf(status({ verified: true }), {
        codeRequested: true,
        unsupported: true,
      }),
    ).toBe('verified')
  })

  it('الطلب المعلّق يسبق كل شيء عدا التوثيق', () => {
    expect(
      stageOf(
        status({
          pendingProof: { id: 'r', createdAt: '2026-01-01', universityNameRaw: null },
        }),
        { codeRequested: true, unsupported: false },
      ),
    ).toBe('pending-proof')
  })

  it('النطاق غير المدعوم يفتح مسار الإثبات', () => {
    expect(stageOf(status(), { codeRequested: false, unsupported: true })).toBe(
      'unsupported',
    )
  })

  it('بعد طلب الرمز ينتظر إدخاله', () => {
    expect(stageOf(status(), { codeRequested: true, unsupported: false })).toBe(
      'awaiting-code',
    )
  })

  it('البداية: إدخال البريد', () => {
    expect(stageOf(status(), NO_LOCAL)).toBe('idle')
    expect(stageOf(null, NO_LOCAL)).toBe('idle')
  })
})

describe('validateUniversityEmail', () => {
  it('يقبل بريداً جامعياً', () => {
    expect(validateUniversityEmail('ahmed@ksu.edu.sa')).toBeNull()
    expect(validateUniversityEmail('  A@Students.KSU.edu.sa ')).toBeNull()
  })

  it('يقبل ما فيه + — عنوان مشروع في بعض الجامعات', () => {
    expect(validateUniversityEmail('a+2026@ksu.edu.sa')).toBeNull()
  })

  it('يرفض الفراغ والصيغ المكسورة', () => {
    expect(validateUniversityEmail('')).toContain('اكتب')
    expect(validateUniversityEmail('   ')).toContain('اكتب')
    expect(validateUniversityEmail('ahmed')).toContain('صيغة')
    expect(validateUniversityEmail('ahmed@')).toContain('صيغة')
    expect(validateUniversityEmail('ahmed@ksu')).toContain('صيغة')
    expect(validateUniversityEmail('a b@ksu.edu.sa')).toContain('صيغة')
  })
})

describe('validateCode', () => {
  it('يقبل ستّ خانات', () => {
    expect(validateCode('123456')).toBeNull()
    expect(validateCode('  123456 ')).toBeNull()
  })

  it('يرفض ما ليس ستّ خانات رقمية', () => {
    expect(validateCode('12345')).toContain('ستّة')
    expect(validateCode('1234567')).toContain('ستّة')
    expect(validateCode('abcdef')).toContain('ستّة')
    expect(validateCode('')).toContain('ستّة')
  })
})

describe('formatCooldown', () => {
  it('يصوغ الدقائق والثواني', () => {
    expect(formatCooldown(120)).toBe('2:00')
    expect(formatCooldown(65)).toBe('1:05')
    expect(formatCooldown(45)).toBe('45')
  })

  it('الصفر وما دونه فراغ', () => {
    expect(formatCooldown(0)).toBe('')
    expect(formatCooldown(-5)).toBe('')
  })
})

describe('formatVerifiedUntil', () => {
  it('يصوغ التاريخ بالعربية', () => {
    const text = formatVerifiedUntil('2027-08-31T00:00:00.000Z')
    expect(text.length).toBeGreaterThan(0)
    expect(/[٠-٩]/.test(text)).toBe(true)
  })

  it('الغائب أو الفاسد يُرجع فراغاً لا «Invalid Date»', () => {
    expect(formatVerifiedUntil(null)).toBe('')
    expect(formatVerifiedUntil('ليس تاريخاً')).toBe('')
  })
})

describe('methodLabel', () => {
  it('يسمّي طريقة التوثيق', () => {
    expect(methodLabel('UNIVERSITY_EMAIL')).toContain('البريد')
    expect(methodLabel('MANUAL_PROOF')).toContain('إثبات')
    expect(methodLabel(null)).toBe('')
  })
})

describe('حارس: التهدئة متطابقة بين الواجهة والخادم', () => {
  it('١٢٠ ثانية هنا و RESEND_COOLDOWN_MS هناك', () => {
    // اختلافهما يُظهر زرّاً يبدو متاحاً ثم يُرفض نداؤه بـ429 — أو زرّاً
    // معطّلاً بعد أن صار الطلب مسموحاً.
    const service = readFileSync(
      join(
        __dirname,
        '..',
        '..',
        '..',
        'api',
        'src',
        'modules',
        'student-verification',
        'student-verification.service.ts',
      ),
      'utf8',
    )
    const match = /RESEND_COOLDOWN_MS = (\d+) \* 60 \* 1000/.exec(service)
    expect(match).not.toBeNull()
    expect(Number(match![1]) * 60).toBe(RESEND_COOLDOWN_SECONDS)
  })
})

describe('صفحة التوثيق لا تكتب رقم الخصم', () => {
  const screen = readFileSync(
    new URL('../pages/studentVerification.tsx', import.meta.url),
    'utf8',
  )

  /*
   * مقدار الخصم إعدادٌ في الخادم (`finance.studentDiscountPct`) يغيّره الأدمن
   * من لوحته. كتابة «٢٠٪» في الواجهة تجعلها تكذب على الطالب يوم يتغيّر —
   * والرقم يُعرض من `status.discountPct` بعد التوثيق لا من نصّ مكتوب.
   */
  it('لا يحوي نسبة مكتوبة يدوياً', () => {
    /*
     * التعليقات تُنزع أولاً: الحارس على ما يُعرض للمستخدم لا على ما يشرح
     * الكود. وتعليقٌ يذكر «٠٪» لتفسير سبب إخفائها كان يُفشل الاختبار.
     */
    const code = screen
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
    const literals = code.match(/[٠-٩0-9]{1,3}\s*[٪%]/g) ?? []
    expect(literals).toEqual([])
  })

  it('يعرض النسبة من الخادم عبر المنسّق لا كنصّ', () => {
    expect(screen).toContain('formatArPercent(status.discountPct)')
  })
})
