import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./useBackendResource.ts', import.meta.url),
  'utf8',
)

describe('useBackendResource stability', () => {
  it('stores render-time fallbacks and callbacks in refs', () => {
    expect(source).toContain('const initialRef = useRef(initial)')
    expect(source).toContain('const isEmptyRef = useRef(isEmpty)')
    expect(source).toContain('const errorMessageRef = useRef(errorMessage)')
  })

  it('does not restart the request when an inline object or callback is recreated', () => {
    expect(source).toContain('}, [auth, path, retryKey])')
    expect(source).not.toMatch(/\[[^\]]*initial[^\]]*\]/)
    expect(source).not.toMatch(/\[[^\]]*isEmpty[^\]]*\]/)
    expect(source).not.toMatch(/\[[^\]]*errorMessage[^\]]*\]/)
  })
})
