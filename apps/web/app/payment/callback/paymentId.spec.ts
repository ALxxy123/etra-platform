import { describe, expect, it } from 'vitest'
import { readPaymentId } from './paymentId'

describe('payment callback ID', () => {
  it('accepts database UUIDs', () => {
    const id = 'a87421dd-24d7-4af9-8439-76453c221999'
    expect(readPaymentId(id)).toBe(id)
    expect(readPaymentId(id.toUpperCase())).toBe(id.toUpperCase())
  })

  it.each([null, '', 'payment-test', '../../partners/a87421dd-24d7-4af9-8439-76453c221999/archive?ignore=', '%2e%2e%2fpartners', 'a87421dd-24d7-4af9-8439-76453c221999/sync', 'a87421dd-24d7-4af9-8439-76453c221999?x=1', 'a87421dd-24d7-4af9-8439-76453c221999#x'])('rejects invalid ID %s before it becomes a request', (id) => {
    expect(readPaymentId(id)).toBeNull()
  })
})
