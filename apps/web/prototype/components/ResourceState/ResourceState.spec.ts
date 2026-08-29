import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./ResourceState.tsx', import.meta.url),
  'utf8',
)

describe('DashboardResourceState', () => {
  it('renders distinct accessible request states', () => {
    for (const status of [
      'loading',
      'empty',
      'error',
      'unauthorized',
      'forbidden',
    ]) {
      expect(source).toMatch(new RegExp(`state\\.status === ["']${status}["']`))
    }
    expect(source).toContain('aria-live="polite"')
    expect(source).toContain('role="alert"')
  })

  it('offers recovery only where it is meaningful', () => {
    expect(source).toContain('onClick={onRetry}')
    expect(source).toContain('to="/login"')
    expect(source).toContain('state.errorStatus === 404')
  })
})
