import { describe, expect, it } from 'vitest'
import {
  pageItems,
  pageOf,
  shouldStepBackAfterEmptyPage,
} from './pagedResource'

describe('pageItems', () => {
  it('يفكّ استجابة الخادم المُرقَّمة إلى مصفوفة عناصرها', () => {
    const raw = {
      items: [{ id: 'a' }, { id: 'b' }],
      total: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }
    expect(pageItems<{ id: string }>(raw)).toEqual([{ id: 'a' }, { id: 'b' }])
  })

  it('يمرّر المصفوفة المجرّدة كما هي', () => {
    expect(pageItems([{ id: 'a' }])).toEqual([{ id: 'a' }])
  })

  /*
   * الشبكة تُعيد ما لا نتوقّعه: خطأ مُغلَّف، أو `null` من استجابة ٢٠٤.
   * القائمة الفارغة تُقرأ «لا عناصر»، أما الانهيار فيُسقط الصفحة كلّها —
   * وهو بالضبط العطل الذي جاءت هذه الدالة لإصلاحه.
   */
  it('يُعيد قائمة فارغة لأي شكل آخر بدل أن ينهار', () => {
    expect(pageItems(null)).toEqual([])
    expect(pageItems(undefined)).toEqual([])
    expect(pageItems({ message: 'خطأ' })).toEqual([])
    expect(pageItems({ items: 'ليست مصفوفة' })).toEqual([])
  })
})

describe('pageOf', () => {
  it('يمرّر صفحة الخادم بمرافقاتها كما هي', () => {
    const raw = {
      items: [{ id: 'a' }],
      total: 41,
      page: 3,
      pageSize: 20,
      totalPages: 3,
    }
    expect(pageOf<{ id: string }>(raw)).toEqual(raw)
  })

  /*
   * أثناء النشر قد تصل استجابة من نسخة خادم أقدم لم تُرقَّم بعد. وصفُها
   * صفحةً واحدة يُبقي الشاشة تعمل بدل أن تُظهر «صفحة ١ من ٠» أو تنهار.
   */
  it('يصف المصفوفة المجرّدة صفحةً واحدة', () => {
    expect(pageOf<{ id: string }>([{ id: 'a' }, { id: 'b' }])).toEqual({
      items: [{ id: 'a' }, { id: 'b' }],
      total: 2,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    })
  })

  it('يحسب totalPages حين يغيب عن الاستجابة', () => {
    const page = pageOf<{ id: string }>({ items: [{ id: 'a' }], total: 41 }, 20)
    expect(page.totalPages).toBe(3)
  })

  it('لا ينهار على استجابة غير متوقّعة', () => {
    expect(pageOf(null)).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    })
    expect(pageOf({ message: 'خطأ' }).items).toEqual([])
  })

  /** `pageSize = 0` من خادم معطوب لا يجوز أن يُنتج قسمةً على صفر. */
  it('يتجاهل حجم صفحة غير صالح', () => {
    const page = pageOf<{ id: string }>({ items: [], total: 10, pageSize: 0 }, 20)
    expect(page.pageSize).toBe(20)
    expect(Number.isFinite(page.totalPages)).toBe(true)
  })
})

describe('shouldStepBackAfterEmptyPage', () => {
  it('يتراجع حين تُفرَّغ صفحة ليست الأولى', () => {
    expect(
      shouldStepBackAfterEmptyPage({ status: 'success', page: 3, itemCount: 0 }),
    ).toBe(true)
  })

  /** الصفحة الأولى منتهى التراجع — وهذا ما يمنع الحلقة اللانهائية. */
  it('لا يتراجع من الصفحة الأولى مهما كانت فارغة', () => {
    expect(
      shouldStepBackAfterEmptyPage({ status: 'success', page: 1, itemCount: 0 }),
    ).toBe(false)
  })

  it('لا يتراجع وفي الصفحة عنصر واحد باقٍ', () => {
    expect(
      shouldStepBackAfterEmptyPage({ status: 'success', page: 3, itemCount: 1 }),
    ).toBe(false)
  })

  /*
   * أثناء التحميل تكون البيانات هي `initial` الفارغ. تراجعٌ هنا يعني القفز
   * من صفحة ٣ إلى ١ عند كل جلب — قبل أن يُعرف ما فيها أصلاً.
   */
  it('لا يتراجع أثناء التحميل', () => {
    expect(
      shouldStepBackAfterEmptyPage({ status: 'loading', page: 3, itemCount: 0 }),
    ).toBe(false)
  })

  /** خطأ الشبكة لا يعني صفحةً فارغة — الصفحة قد تكون عامرة والنداء فشل. */
  it('لا يتراجع عند خطأ أو انتهاء جلسة', () => {
    for (const status of ['error', 'unauthorized', 'forbidden', 'empty']) {
      expect(
        shouldStepBackAfterEmptyPage({ status, page: 3, itemCount: 0 }),
      ).toBe(false)
    }
  })

  /** تراجعٌ متكرّر ينتهي عند الأولى ولا يدور — محاكاة الحلقة. */
  it('يتوقّف عند الصفحة الأولى ولو تتالت الصفحات الفارغة', () => {
    let page = 4
    let steps = 0
    while (
      shouldStepBackAfterEmptyPage({ status: 'success', page, itemCount: 0 })
    ) {
      page -= 1
      steps += 1
      if (steps > 10) throw new Error('حلقة لا تنتهي')
    }
    expect(page).toBe(1)
    expect(steps).toBe(3)
  })
})
