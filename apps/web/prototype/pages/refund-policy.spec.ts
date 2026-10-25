import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REFUND_WINDOW_DAYS } from '@etra/constants'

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
  it('يوضح الاسترجاع إلى محفظة إترا بموافقة الطالب ويحفظ حقوقه النظامية', () => {
    expect(refund).toContain('عند اعتماد الاسترجاع إلى المحفظة وموافقتك عليه')
    expect(refund).toContain('إلى محفظتك داخل منصة إترا')
    expect(refund).toContain('لا يخل ذلك بحقوقك النظامية')
    expect(refund).not.toContain('إلى وسيلة الدفع نفسها')
    expect(refund).not.toContain('أربعة عشر يوم عمل إضافية')
  })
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

  /*
   * حارس التباعد الأهمّ: المدة تُنفَّذ في الخادم (`refund-window.ts`) وتُعلن في
   * وثيقتين. رقمٌ يُعدَّل في موضع ويبقى القديم في الآخر يعني سياسةً تَعِد بمدة
   * ويرفض الخادم بأخرى — والاثنان «يعملان» فلا اختبار يكشفه.
   */
  describe('مدة الطلب توافق ما يفرضه الخادم', () => {
    const ARABIC_WORDS: Record<number, string> = { 3: 'ثلاثة', 7: 'سبعة' }
    const expected = ARABIC_WORDS[REFUND_WINDOW_DAYS]

    it('الثابت المشترك له نصّ عربي معلوم', () => {
      expect(expected).toBeDefined()
    })

    it('صفحة السياسة تعلن المدة التي يفرضها الخادم', () => {
      expect(refund).toContain(`${expected} أيام من تاريخ الشراء`)
    })

    it('ملخّص الشروط يعلن المدة نفسها', () => {
      expect(legal).toContain(`خلال ${expected} أيام من الشراء`)
    })

    it('لا أثر للمدة القديمة في أيّ منهما', () => {
      for (const [days, word] of Object.entries(ARABIC_WORDS)) {
        if (Number(days) === REFUND_WINDOW_DAYS) continue
        expect(refund).not.toContain(`${word} أيام من تاريخ الشراء`)
        expect(legal).not.toContain(`خلال ${word} أيام من الشراء`)
      }
    })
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
