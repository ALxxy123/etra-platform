import { describe, expect, it } from 'vitest'
import {
  catalogueInteractionReducer,
  isInteractiveCatalogueTarget,
  newestPublishedId,
  reconcileCatalogueState,
} from './productCatalogue'

describe('newestPublishedId', () => {
  const rows = [
    { id: 'older', createdAt: '2026-08-29T08:00:00.000Z' },
    { id: 'newer', createdAt: '2026-08-31T08:00:00.000Z' },
  ]

  it('يختار أحدث تاريخ صالح من المجموعة الأصلية', () => {
    expect(newestPublishedId(rows)).toBe('newer')
  })

  it('يكسر تعادل التاريخ بالمعرّف لضمان نتيجة ثابتة', () => {
    expect(
      newestPublishedId([
        { id: 'a', createdAt: '2026-08-31T08:00:00.000Z' },
        { id: 'b', createdAt: '2026-08-31T08:00:00.000Z' },
      ]),
    ).toBe('b')
  })

  it('يتجاهل التواريخ غير الصالحة ولا يخترع شارة', () => {
    expect(
      newestPublishedId([{ id: 'a' }, { id: 'b', createdAt: 'bad' }]),
    ).toBeNull()
  })
})

describe('catalogue interaction state', () => {
  const empty = { pinnedId: null, previewId: null, source: null }

  it('يعاين مؤقتاً ثم يثبت البطاقة', () => {
    expect(
      catalogueInteractionReducer(empty, { type: 'preview', id: 'a' }),
    ).toMatchObject({ pinnedId: null, previewId: 'a' })
    expect(
      catalogueInteractionReducer(empty, { type: 'pin', id: 'a' }),
    ).toMatchObject({ pinnedId: 'a', previewId: null })
  })

  it('ينقل التثبيت إلى بطاقة أخرى ويزيله عند اختيار البطاقة نفسها', () => {
    expect(
      catalogueInteractionReducer(
        { ...empty, pinnedId: 'a' },
        { type: 'pin', id: 'b' },
      ),
    ).toMatchObject({ pinnedId: 'b', previewId: null })
    expect(
      catalogueInteractionReducer(
        { ...empty, pinnedId: 'a' },
        { type: 'pin', id: 'a' },
      ),
    ).toEqual(empty)
  })

  it('يمسح المعاينة وحدها أو يمسح الحالتين بالكامل', () => {
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: 'b', source: 'pointer' },
        { type: 'preview', id: null },
      ),
    ).toMatchObject({ pinnedId: 'a', previewId: null })
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: 'b', source: 'pointer' },
        { type: 'clear' },
      ),
    ).toEqual(empty)
  })

  it('يلغي حالة منتج اختفى بسبب التصفية', () => {
    expect(
      reconcileCatalogueState(
        { pinnedId: 'a', previewId: 'b', source: 'pointer' },
        new Set(['b']),
      ),
    ).toMatchObject({ pinnedId: null, previewId: 'b' })
  })

  /**
   * المصالحة حدثٌ واحد لا ثلاثة.
   *
   * كان الخطّاف يرسل `clear` ثم `pin` ثم `preview` ليُعيد بناء الحالة —
   * ثلاث دورات تصيير، وحالتان وسيطتان يرى فيهما المستخدم انهياراً ثم عودة.
   */
  describe('المصالحة حدثاً', () => {
    it('تُبقي ما زال معروضاً ولا تمسح الحالة كلّها', () => {
      expect(
        catalogueInteractionReducer(
          { pinnedId: 'a', previewId: 'b', source: 'pointer' },
          { type: 'reconcile', visibleIds: new Set(['b']) },
        ),
      ).toMatchObject({ pinnedId: null, previewId: 'b' })
    })

    it('قائمة لم يتغيّر فيها شيء تعيد الحالة نفسها مرجعاً', () => {
      const state = {
        pinnedId: 'a',
        previewId: null,
        source: 'keyboard',
      } as const
      expect(
        catalogueInteractionReducer(state, {
          type: 'reconcile',
          visibleIds: new Set(['a', 'b']),
        }),
      ).toBe(state)
    })

    it('ذهاب كل ما كان مفعَّلاً يُفرغ المصدر معه', () => {
      expect(
        catalogueInteractionReducer(
          { pinnedId: 'a', previewId: null, source: 'keyboard' },
          { type: 'reconcile', visibleIds: new Set(['z']) },
        ),
      ).toEqual(empty)
    })
  })

  /**
   * مصدر التفعيل يفصل ما يستحقّ تمرير الشريط عمّا لا يستحقّه.
   *
   * التمرير التلقائي عند مرور المؤشّر يسحب البطاقة من تحته فيُفعّل جارتها
   * فيمرّر ثانيةً — تذبذبٌ لا يقف، وهو أظهر ما كان يُحسّ «تقطيعاً».
   */
  describe('مصدر التفعيل', () => {
    it('المؤشّر لا يستحقّ تمريراً تلقائياً، ولوحة المفاتيح تستحقّه', () => {
      expect(
        catalogueInteractionReducer(empty, {
          type: 'preview',
          id: 'a',
          source: 'pointer',
        }).source,
      ).toBe('pointer')
      expect(
        catalogueInteractionReducer(empty, {
          type: 'preview',
          id: 'a',
          source: 'keyboard',
        }).source,
      ).toBe('keyboard')
    })

    it('التثبيت قرارٌ صريح فيُحضِر البطاقة إلى المشهد', () => {
      expect(
        catalogueInteractionReducer(empty, { type: 'pin', id: 'a' }).source,
      ).toBe('keyboard')
    })

    it('إفراغ المعاينة يُفرغ المصدر معها', () => {
      expect(
        catalogueInteractionReducer(
          { pinnedId: null, previewId: 'a', source: 'pointer' },
          { type: 'preview', id: null },
        ).source,
      ).toBeNull()
    })

    /**
     * `pointerenter` يقع مراراً على أبناء البطاقة الواحدة. وإعادة الحالة
     * نفسها مرجعاً جديداً تُعيد تصيير الشريط بلا تغيّر — عملٌ في الخيط
     * الرئيسي أثناء متحرّكة العرض تحديداً.
     */
    it('تكرار نفس المعاينة يعيد الحالة نفسها مرجعاً — لا إعادة تصيير', () => {
      const state = { pinnedId: null, previewId: 'a', source: 'pointer' } as const
      expect(
        catalogueInteractionReducer(state, {
          type: 'preview',
          id: 'a',
          source: 'pointer',
        }),
      ).toBe(state)
    })

    it('انتقال التركيز من المؤشّر إلى لوحة المفاتيح على البطاقة نفسها يُحدِّث المصدر', () => {
      const state = { pinnedId: null, previewId: 'a', source: 'pointer' } as const
      expect(
        catalogueInteractionReducer(state, {
          type: 'preview',
          id: 'a',
          source: 'keyboard',
        }).source,
      ).toBe('keyboard')
    })
  })
})

it('يميّز العناصر التفاعلية من مساحة البطاقة', () => {
  const interactive = { closest: () => ({}) } as unknown as EventTarget
  const plain = { closest: () => null } as unknown as EventTarget

  expect(isInteractiveCatalogueTarget(interactive)).toBe(true)
  expect(isInteractiveCatalogueTarget(plain)).toBe(false)
  expect(isInteractiveCatalogueTarget(null)).toBe(false)
})
