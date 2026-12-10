import { describe, expect, it } from 'vitest'
import type { Bootcamp } from './bootcamps'
import { dropIndex, moveItem, orderChanged, quickSort } from './catalogOrder'

describe('moveItem', () => {
  it('moves forward and backward without mutating the input', () => {
    const items = ['a', 'b', 'c', 'd']
    expect(moveItem(items, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(items, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(items).toEqual(['a', 'b', 'c', 'd'])
  })

  it('clamps an out-of-range target and ignores an invalid source', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a'])
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b'])
    expect(moveItem(['a', 'b'], 7, 0)).toEqual(['a', 'b'])
  })
})

describe('orderChanged', () => {
  it('detects any difference in order or length', () => {
    expect(orderChanged(['a', 'b'], ['a', 'b'])).toBe(false)
    expect(orderChanged(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(orderChanged(['a'], ['a', 'b'])).toBe(true)
  })
})

describe('dropIndex', () => {
  // أربعة صفوف بارتفاع ٥٠: منتصفاتها ٢٥ و٧٥ و١٢٥ و١٧٥.
  const mids = [25, 75, 125, 175]

  it('stays in place until the dragged centre passes a neighbour midpoint', () => {
    expect(dropIndex(mids, 1, 80)).toBe(1)
    expect(dropIndex(mids, 1, 130)).toBe(2)
    expect(dropIndex(mids, 1, 10)).toBe(0)
    expect(dropIndex(mids, 0, 400)).toBe(3)
  })
})

function camp(
  id: string,
  over: Partial<Bootcamp['course']> = {},
  seatsTaken = 0,
): Bootcamp {
  return {
    seatsTaken,
    course: {
      id,
      title: id,
      price: 100,
      compareAtPrice: null,
      startsAt: null,
      createdAt: undefined,
      ...over,
    },
  } as unknown as Bootcamp
}

describe('quickSort', () => {
  const list = [
    camp('late', { startsAt: '2027-03-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', compareAtPrice: 200 }, 3),
    camp('unscheduled', { createdAt: '2026-06-01T00:00:00Z' }, 9),
    camp('soon', { startsAt: '2027-01-01T00:00:00Z', createdAt: '2026-03-01T00:00:00Z', compareAtPrice: 120 }, 3),
  ]
  const ids = (rows: Bootcamp[]) => rows.map((b) => b.course.id)

  it('puts the soonest start first and the unscheduled last', () => {
    expect(ids(quickSort(list, 'startsSoonest'))).toEqual(['soon', 'late', 'unscheduled'])
  })

  it('orders by newest creation', () => {
    expect(ids(quickSort(list, 'newest'))).toEqual(['unscheduled', 'soon', 'late'])
  })

  it('orders by seats sold and keeps ties in their current order', () => {
    expect(ids(quickSort(list, 'bestSelling'))).toEqual(['unscheduled', 'late', 'soon'])
  })

  it('orders by discount ratio', () => {
    expect(ids(quickSort(list, 'discount'))).toEqual(['late', 'soon', 'unscheduled'])
  })
})
