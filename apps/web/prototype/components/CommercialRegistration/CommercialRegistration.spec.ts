import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { COMMERCIAL_REGISTRATION } from '@etra/constants'
import { describe, expect, it } from 'vitest'

/**
 * حارس بيان المنشأة النظامي.
 *
 * لا بيئة jsdom في هذا المستودع (`vitest.config.ts` على `environment: 'node'`)،
 * فالحراسة على مستوى المصدر — وهي الطريقة نفسها التي يحرس بها
 * `brand-consistency.spec.ts` هوية إترا.
 */

const COMPONENT = resolve(import.meta.dirname, 'CommercialRegistration.tsx')
const FOOTER = resolve(
  import.meta.dirname,
  '../../layouts/public/PublicFooter.tsx',
)
const APPS = resolve(import.meta.dirname, '../../../../')
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'out',
  '.next',
  '.turbo',
  'coverage',
])

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) sourceFiles(join(dir, entry.name), acc)
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(join(dir, entry.name))
    }
  }
  return acc
}

describe('السجل التجاري', () => {
  it('رقم من عشر خانات يُقتبس كما صدر', () => {
    // معرّف نظاميّ لا كمّية: خانة ناقصة أو أرقام معرَّبة تجعله رقماً آخر.
    expect(COMMERCIAL_REGISTRATION.number).toMatch(/^\d{10}$/)
  })

  it('الشارة تقرأ الرقم من وحدة الثوابت لا نصّاً', () => {
    const source = readFileSync(COMPONENT, 'utf8')
    expect(source).toContain('COMMERCIAL_REGISTRATION.number')
    expect(source).not.toContain(`'${COMMERCIAL_REGISTRATION.number}'`)
  })

  /**
   * فحصُ المكوّن وحده يمرّ حتى لو سقطت الشارة من التذييل — وهو الموضع الوحيد
   * الذي يراها فيه الزائر على كل صفحة عامة.
   */
  it('التذييل العام يعرض الشارة', () => {
    const footer = readFileSync(FOOTER, 'utf8')
    expect(footer).toContain('<CommercialRegistration />')
    expect(footer).toContain(
      "from '../../components/CommercialRegistration/CommercialRegistration'",
    )
  })

  /**
   * شعار جهة حكومية لا أصل من أصولنا: يُقتبس كما ورد. الحارس يمنع «تحسينه»
   * لاحقاً بإعادة تلوين أو إعادة رسم.
   */
  it('شعار وزارة التجارة محفوظ كما ورد', () => {
    const asset = readFileSync(
      resolve(import.meta.dirname, '../../../public/ministry-of-commerce.svg'),
      'utf8',
    )

    // لونا الأصل: الأخضر الرسمي، والأبيض الذي يحفر تفاصيل النخلة والسيفين.
    expect(asset).toContain('fill:#00524D')
    expect(asset).toContain('fill:#FFFFFF')
    // المربّع الأصلي 1000×1000 فراغٌ في معظمه؛ القصّ هو ما يُبقي الشعار مقروءاً.
    expect(asset).toContain('viewBox="122 359 758 282"')
  })

  /** مصدر واحد للرقم، كما للهاتف والبريد. */
  it('لا يُكتب الرقم نصّاً في أي ملف واجهة', () => {
    const hits = sourceFiles(resolve(APPS, 'web')).filter(
      (file) =>
        !file.endsWith('CommercialRegistration.spec.ts') &&
        readFileSync(file, 'utf8').includes(COMMERCIAL_REGISTRATION.number),
    )
    expect(hits, `رقم مكرّر في:\n${hits.join('\n')}`).toEqual([])
  })
})
