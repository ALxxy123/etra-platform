import { describe, expect, it } from 'vitest'
import {
  resourceFailure,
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
