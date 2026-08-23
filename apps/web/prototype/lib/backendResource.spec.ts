import { describe, expect, it } from 'vitest'
import {
  resourceFailure,
  resourceLoading,
  resourceSuccess,
} from './backendResource'

describe('backend resource state', () => {
  it('distinguishes a real empty result from loading', () => {
    expect(resourceLoading<unknown[]>([]).status).toBe('loading')
    expect(resourceSuccess<unknown[]>([], (rows) => rows.length === 0).status).toBe('empty')
  })

  it('keeps an error distinct from an empty result', () => {
    expect(resourceFailure<unknown[]>([], 'تعذر تحميل المعسكرات')).toEqual({
      status: 'error',
      data: [],
      error: 'تعذر تحميل المعسكرات',
    })
  })

  it('marks populated data as success', () => {
    expect(resourceSuccess([1], (rows) => rows.length === 0)).toEqual({
      status: 'success',
      data: [1],
      error: null,
    })
  })
})
