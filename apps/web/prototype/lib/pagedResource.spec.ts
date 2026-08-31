import { describe, expect, it } from 'vitest'
import { pageItems } from './pagedResource'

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
