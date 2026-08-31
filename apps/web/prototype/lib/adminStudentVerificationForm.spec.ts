import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PROOF_STATUS_LABEL,
  parseDomains,
  proofStatusTone,
  universityPayload,
  validateUniversityForm,
  type UniversityForm,
} from './adminStudentVerificationForm'

function form(overrides: Partial<UniversityForm> = {}): UniversityForm {
  return {
    name: 'جامعة الملك سعود',
    slug: 'ksu',
    domains: 'ksu.edu.sa',
    active: true,
    ...overrides,
  }
}

describe('parseDomains', () => {
  it('يفصل بالفاصلة الإنجليزية', () => {
    expect(parseDomains('a.edu.sa, b.edu.sa')).toEqual(['a.edu.sa', 'b.edu.sa'])
  })

  it('يفصل بالفاصلة العربية — الأدمن يكتب بلوحة عربية', () => {
    // قصره على `,` كان سينتج نطاقاً واحداً طويلاً لا يقبل شيئاً.
    expect(parseDomains('a.edu.sa، b.edu.sa')).toEqual(['a.edu.sa', 'b.edu.sa'])
  })

  it('يفصل بالأسطر', () => {
    expect(parseDomains('a.edu.sa\nb.edu.sa')).toEqual(['a.edu.sa', 'b.edu.sa'])
  })

  it('يُزيل @ ويُصغّر ويقصّ', () => {
    expect(parseDomains(' @KSU.Edu.SA ')).toEqual(['ksu.edu.sa'])
  })

  it('يُسقط الفراغات بين الفواصل', () => {
    expect(parseDomains('a.edu.sa,, , b.edu.sa')).toEqual([
      'a.edu.sa',
      'b.edu.sa',
    ])
  })

  it('نصّ فارغ يعطي قائمة فارغة', () => {
    expect(parseDomains('')).toEqual([])
    expect(parseDomains('  ،  \n ')).toEqual([])
  })
})

describe('validateUniversityForm', () => {
  it('يقبل نموذجاً سليماً', () => {
    expect(validateUniversityForm(form())).toBeNull()
  })

  it('يرفض جامعة بلا نطاق — تُحفظ ثم لا يتوثّق بها أحد', () => {
    expect(validateUniversityForm(form({ domains: '' }))).toContain(
      'نطاقاً واحداً',
    )
  })

  it('يرفض نطاقاً بلا نقطة', () => {
    expect(validateUniversityForm(form({ domains: 'localhost' }))).toContain(
      'غير صالح',
    )
  })

  it('يرفض نطاقاً يحوي @ أو مسافة', () => {
    expect(validateUniversityForm(form({ domains: 'a@ksu.edu.sa' }))).toContain(
      'غير صالح',
    )
    expect(validateUniversityForm(form({ domains: 'ksu edu sa' }))).toContain(
      'غير صالح',
    )
  })

  it('يرفض اسماً قصيراً أو معرّفاً عربياً', () => {
    expect(validateUniversityForm(form({ name: 'أ' }))).toContain('اسم')
    expect(validateUniversityForm(form({ slug: 'جامعة' }))).toContain('المعرّف')
  })

  it('يقبل نطاقات متعدّدة صالحة', () => {
    expect(
      validateUniversityForm(
        form({ domains: 'ksu.edu.sa، students.ksu.edu.sa' }),
      ),
    ).toBeNull()
  })
})

describe('universityPayload', () => {
  it('يبني الحمولة بنطاقات مفكوكة', () => {
    const body = universityPayload(form({ domains: '@KSU.edu.sa، a.edu.sa' }))
    expect(body.acceptedDomains).toEqual(['ksu.edu.sa', 'a.edu.sa'])
    expect(body.slug).toBe('ksu')
  })
})

describe('proofStatusTone', () => {
  it('لكل حالة درجتها', () => {
    expect(proofStatusTone('PENDING')).toBe('warning')
    expect(proofStatusTone('APPROVED')).toBe('success')
    expect(proofStatusTone('REJECTED')).toBe('error')
  })

  it('حالة مجهولة رمادية لا انهيار', () => {
    expect(proofStatusTone('WHATEVER')).toBe('gray')
  })

  it('لكل حالة معروفة تسمية عربية', () => {
    for (const key of ['PENDING', 'APPROVED', 'REJECTED'] as const) {
      expect(PROOF_STATUS_LABEL[key].length).toBeGreaterThan(0)
    }
  })
})

describe('حارس: شاشات التوثيق لا تستعمل useBackendData', () => {
  it('adminStudentVerification و studentVerification تستعملان useBackendResource', () => {
    for (const file of [
      'adminStudentVerification.tsx',
      'studentVerification.tsx',
    ]) {
      const source = readFileSync(join(__dirname, '..', 'pages', file), 'utf8')
      expect(source).not.toContain('useBackendData(')
      expect(source).toContain('useBackendResource')
    }
  })

  it('شاشة الطالب لا تحسب الخصم محلياً', () => {
    // النسبة تُعرض كما جاءت؛ المبلغ كلّه من /payments/quote.
    const source = readFileSync(
      join(__dirname, '..', 'pages', 'studentVerification.tsx'),
      'utf8',
    )
    expect(/discountPct\s*[/*]/.test(source)).toBe(false)
  })
})
