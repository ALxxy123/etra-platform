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
  const empty = { pinnedId: null, previewId: null }

  it('يعاين مؤقتاً ثم يثبت البطاقة', () => {
    expect(
      catalogueInteractionReducer(empty, { type: 'preview', id: 'a' }),
    ).toEqual({ pinnedId: null, previewId: 'a' })
    expect(
      catalogueInteractionReducer(empty, { type: 'pin', id: 'a' }),
    ).toEqual({ pinnedId: 'a', previewId: null })
  })

  it('ينقل التثبيت إلى بطاقة أخرى ويزيله عند اختيار البطاقة نفسها', () => {
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: null },
        { type: 'pin', id: 'b' },
      ),
    ).toEqual({ pinnedId: 'b', previewId: null })
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: null },
        { type: 'pin', id: 'a' },
      ),
    ).toEqual(empty)
  })

  it('يمسح المعاينة وحدها أو يمسح الحالتين بالكامل', () => {
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: 'b' },
        { type: 'preview', id: null },
      ),
    ).toEqual({ pinnedId: 'a', previewId: null })
    expect(
      catalogueInteractionReducer(
        { pinnedId: 'a', previewId: 'b' },
        { type: 'clear' },
      ),
    ).toEqual(empty)
  })

  it('يلغي حالة منتج اختفى بسبب التصفية', () => {
    expect(
      reconcileCatalogueState(
        { pinnedId: 'a', previewId: 'b' },
        new Set(['b']),
      ),
    ).toEqual({ pinnedId: null, previewId: 'b' })
  })
})

it('يميّز العناصر التفاعلية من مساحة البطاقة', () => {
  const interactive = { closest: () => ({}) } as unknown as EventTarget
  const plain = { closest: () => null } as unknown as EventTarget

  expect(isInteractiveCatalogueTarget(interactive)).toBe(true)
  expect(isInteractiveCatalogueTarget(plain)).toBe(false)
  expect(isInteractiveCatalogueTarget(null)).toBe(false)
})
