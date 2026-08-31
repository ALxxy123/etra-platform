import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * متجر إترا — **يقرأ الخادم لا لقطة الإقلاع**.
 *
 * كان `StoreProductsPage` يعرض `sampleCourses`: مصفوفة تُملأ مرّةً واحدة عند
 * إقلاع التطبيق من `/courses?pageSize=24`. فثلاث علل مجتمعة:
 *
 * ١. `/courses` كان يفلتر `kind: 'COURSE'`، فلا معسكر يصل المتجر أبداً —
 *    ومرشّح «معسكرات» في الشريط الجانبي لا يطابق شيئاً، ومتجرٌ منتجاته
 *    معسكرات يظهر فارغاً تماماً لصاحبه.
 * ٢. لا ترقيم: المنتج الخامس والعشرون لا يُبلَغ مهما صُفّي أو رُتّب.
 * ٣. التصفية والترتيب في المتصفّح على تلك الـ٢٤: «الأرخص أولاً» تعني أرخص
 *    ما في اللقطة لا أرخص ما في المتجر.
 */

const source = readFileSync(
  resolve(import.meta.dirname, 'storePublicPages.tsx'),
  'utf8',
)
const backendData = readFileSync(
  resolve(import.meta.dirname, '../lib/backendData.ts'),
  'utf8',
)
const cart = readFileSync(
  resolve(import.meta.dirname, '../lib/cartStorage.ts'),
  'utf8',
)

describe('مصدر بيانات المتجر', () => {
  it('يجلب الكتالوج من الخادم ولا يقرأ لقطة الإقلاع', () => {
    expect(source).toContain('fetchStoreCatalogue')
    // الذكر الوحيد المسموح هو شرح ما كان — لا استيراد ولا قراءة.
    expect(source).not.toMatch(/import[^\n]*sampleCourses/)
    expect(source).not.toContain('sampleCourses.')
  })

  it('يطلب كل ما يُباع لا الدورات وحدها', () => {
    expect(backendData).toMatch(/kind:[\s\S]{0,200}?: 'all',/)
  })

  it('يمرّر التصفية والترتيب إلى الخادم لا إلى المتصفّح', () => {
    for (const param of ['priceBand', 'durationBand', 'sort']) {
      expect(source).toContain(`${param}:`)
    }
    expect(source).toContain('categoryId,')
    expect(backendData).toContain("query.set('price'")
    expect(backendData).toContain("query.set('duration'")
    expect(backendData).toContain("query.set('sort'")
  })

  it('لا فرز ولا تصفية محلية بقيت في الصفحة', () => {
    expect(source).not.toContain('matchesPrice')
    expect(source).not.toContain('matchesDuration')
    expect(source).not.toContain('list.sort(')
  })
})

describe('ترقيم المتجر', () => {
  it('يقرأ رقم الصفحة من الرابط فتكون النتيجة قابلة للمشاركة', () => {
    expect(source).toContain('searchParams.get("page")')
  })

  it('يعرض شريط تنقّل بين الصفحات', () => {
    expect(source).toContain('store-page__pager')
    expect(source).toContain('aria-label="صفحات المتجر"')
  })

  it('تغيير أي مرشّح يعيد للصفحة الأولى', () => {
    expect(source).toContain('if (key !== "page") next.delete("page")')
  })

  it('العدّاد يعرض الإجمالي من الخادم لا طول الصفحة', () => {
    expect(source).toContain('formatArNumber(catalogueState.total)')
    expect(source).not.toContain('formatArNumber(filtered.length)')
  })
})

describe('المعسكر في المتجر', () => {
  it('يُفتح بصفحته لا بنافذة دورة ولا بالسلة', () => {
    expect(source).toContain('navigate(`/bootcamps/${c.slug}`)')
    expect(source).toContain('"اكتشف المعسكر"')
  })

  it('التسجيل المجاني في معسكر يسوق لمعسكرات الطالب', () => {
    expect(source).toContain('"/student/bootcamps"')
  })
})

describe('حالات المتجر', () => {
  it('يفرّق بين فشل الجلب وبين «لا منتجات»', () => {
    expect(source).toContain('catalogueState.status === "error"')
    expect(source).toContain('لم تُنشر أي منتجات في المتجر بعد')
    expect(source).toContain('إعادة المحاولة')
  })

  it('قائمة المجالات من جدول التصنيفات لا من الصفحة المعروضة', () => {
    expect(source).toContain('backendGet<StoreCategory[]>("/categories"')
  })
})

describe('السلة', () => {
  it('تبني العنصر من البطاقة لا بالبحث في لقطة الإقلاع', () => {
    expect(cart).toContain('export function productToCartItem')
    expect(source).toContain('productToCartItem(course)')
    expect(source).not.toContain('courseToCartItem')
  })
})
