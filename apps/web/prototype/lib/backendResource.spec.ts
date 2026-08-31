import { describe, expect, it } from 'vitest'
import { pageItems } from './pagedResource'
import {
  resourceFailure,
  resourceFromRaw,
  resourceLoading,
  resourceSuccess,
} from './backendResource'

describe('backend resource state', () => {
  it('distinguishes a real empty result from loading', () => {
    expect(resourceLoading<unknown[]>([]).status).toBe('loading')
    expect(
      resourceSuccess<unknown[]>([], (rows) => rows.length === 0).status,
    ).toBe('empty')
  })

  it('keeps an error distinct from an empty result', () => {
    expect(resourceFailure<unknown[]>([], 'تعذر تحميل المعسكرات')).toEqual({
      status: 'error',
      data: [],
      error: 'تعذر تحميل المعسكرات',
      errorStatus: null,
    })
  })

  it('preserves a backend 404 so detail screens can render not-found without retry', () => {
    expect(resourceFailure(null, 'هذا المعسكر غير موجود', 404)).toEqual({
      status: 'error',
      data: null,
      error: 'هذا المعسكر غير موجود',
      errorStatus: 404,
    })
  })

  it('maps authentication and authorization failures to explicit non-empty states', () => {
    expect(resourceFailure([], 'انتهت الجلسة', 401)).toEqual({
      status: 'unauthorized',
      data: [],
      error: 'انتهت الجلسة',
      errorStatus: 401,
    })
    expect(resourceFailure([], 'لا تملك صلاحية', 403)).toEqual({
      status: 'forbidden',
      data: [],
      error: 'لا تملك صلاحية',
      errorStatus: 403,
    })
  })

  it('marks populated data as success', () => {
    expect(resourceSuccess([1], (rows) => rows.length === 0)).toEqual({
      status: 'success',
      data: [1],
      error: null,
      errorStatus: null,
    })
  })
})

/*
 * الخادم يُرقّم قوائمه الطويلة فيُعيد `{ items, … }`، والشاشة تتعامل مع
 * مصفوفة. التحويل يجري هنا — في دالّة نقيّة — لا داخل الخطّاف، فيُختبر بلا
 * تركيب React ولا بيئة متصفّح.
 */
describe('resourceFromRaw', () => {
  const isEmpty = (rows: unknown[]) => rows.length === 0

  it('يطبّق التحويل على الجسم الوارد قبل بناء الحالة', () => {
    const raw = { items: [{ id: 'n1' }], total: 1, page: 1, pageSize: 20, totalPages: 1 }
    expect(
      resourceFromRaw<{ id: string }[]>(raw, isEmpty, (value) =>
        pageItems<{ id: string }>(value),
      ),
    ).toEqual({
      status: 'success',
      data: [{ id: 'n1' }],
      error: null,
      errorStatus: null,
    })
  })

  it('يُميّز صفحة بلا عناصر كحالة فارغة لا كنجاح', () => {
    const raw = { items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }
    expect(
      resourceFromRaw<unknown[]>(raw, isEmpty, (value) => pageItems(value)).status,
    ).toBe('empty')
  })

  it('يمرّر الجسم كما هو حين لا تحويل — سلوك المسارات غير المُرقَّمة', () => {
    expect(resourceFromRaw<number[]>([1, 2], isEmpty)).toEqual({
      status: 'success',
      data: [1, 2],
      error: null,
      errorStatus: null,
    })
  })
})
