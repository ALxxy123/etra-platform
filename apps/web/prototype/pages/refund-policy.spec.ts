import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * حرّاس مصدر لسياسة الاسترجاع.
 *
 * الوثائق النظامية تتباعد بصمت: نصّ يُعدَّل في مكان ويبقى القديم في الآخر،
 * ولا اختبار يكشف ذلك لأن كليهما «يعمل». هذه الاختبارات تثبّت أن للسياسة
 * مصدراً واحداً وأنها موصولة فعلاً بكل مكان يجب أن تظهر فيه.
 *
 * تُقرأ الملفات نصّاً لأن `vitest` هنا يطابق `.ts` فقط دون `.tsx`، فلا سبيل
 * إلى تصيير المكوّن نفسه.
 */

const here = __dirname
const read = (path: string) => readFileSync(path, 'utf8')

const legal = read(join(here, 'legalScreens.tsx'))
const refund = read(join(here, 'refundScreens.tsx'))
const routes = read(join(here, '..', 'AppRoutes.tsx'))
const footer = read(join(here, '..', 'layouts', 'public', 'PublicFooter.tsx'))

describe('سياسة الاسترجاع', () => {
  it('الشروط تربط إلى الصفحة المستقلة بدل تكرار نصّها', () => {
    expect(legal).toContain('/refund-policy')
  })

  it('التفاصيل غير القابلة للاسترجاع تعيش في الصفحة وحدها لا في الشروط', () => {
    // «ما لا يُستردّ» عنوان قسم في السياسة. ظهوره في الشروط يعني أن النصّ
    // نُسخ مرة أخرى، وهو بالضبط ما تمنعه هذه السياسة.
    expect(refund).toContain('ما لا يُستردّ')
    expect(legal).not.toContain('ما لا يُستردّ')
  })

  it('الصفحة مسجَّلة في المسارات فيمكن الوصول إليها', () => {
    expect(routes).toContain('path="refund-policy"')
    expect(routes).toContain('RefundPolicyPage')
  })

  it('الروابط القانونية الثلاثة كلها ظاهرة في الفوتر', () => {
    // بند «التأكد من ظهور السياسات والروابط القانونية بشكل واضح» — رابط
    // موجود في الكود بلا مدخل في الفوتر لا يراه أحد.
    expect(footer).toContain('to="/terms"')
    expect(footer).toContain('to="/privacy"')
    expect(footer).toContain('to="/refund-policy"')
  })

  it('السياسة تبني على قشرة المستندات النظامية المشتركة', () => {
    // نسخ القشرة كان سينتج ثلاث صفحات تتباعد في الشكل مع كل تعديل.
    expect(refund).toContain('LegalPage')
    expect(legal).toContain('export function LegalPage')
  })

  it('آلية تقديم الطلب تشير إلى مسارات قائمة فعلاً', () => {
    // «ما لا يعرفه الخادم لا يُعرض»: وثيقة نظامية تَعِد بمسار غير موجود أسوأ
    // من وثيقة ناقصة. المساران مسجَّلان في AppRoutes تحت /student.
    expect(refund).toContain('/student/support')
    expect(refund).toContain('/student/invoices')
    expect(routes).toContain('path="support"')
    expect(routes).toContain('path="invoices"')
  })
})
