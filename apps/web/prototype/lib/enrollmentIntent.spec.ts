import { describe, expect, it } from 'vitest'
import { authPath, bootcampSlugFromReturnPath, safeReturnPath, readAuthIntent, saveAuthIntent } from './enrollmentIntent'

describe('enrolment return destination', () => {
  it('keeps internal programme destinations across login and registration', () => {
    const path = '/bootcamps/network?ref=partner'
    expect(authPath('/register', path)).toBe('/register?next=%2Fbootcamps%2Fnetwork%3Fref%3Dpartner')
    expect(bootcampSlugFromReturnPath(path)).toBe('network')
    expect(bootcampSlugFromReturnPath('/student/verification')).toBeNull()
  })
  it.each(['https://evil.test', '//evil.test', '/\\evil.test', '/%2f%2fevil.test', '/login?next=/login', '/register', '/\nevil'])('rejects unsafe or looping destination %s', (path) => {
    expect(safeReturnPath(path)).toBeNull()
  })
  it('expires an OAuth return destination and ignores corrupt storage', () => {
    let stored: string | null = null
    const storage = { getItem: () => stored, setItem: (_: string, value: string) => { stored = value }, removeItem: () => { stored = null } }
    saveAuthIntent('/bootcamps/network', storage, 1000)
    expect(readAuthIntent(storage, 2000)).toBe('/bootcamps/network')
    expect(readAuthIntent(storage, 1000 + 31 * 60_000)).toBeNull()
    stored = '{broken'
    expect(readAuthIntent(storage)).toBeNull()
    saveAuthIntent('//evil.test', storage)
    expect(readAuthIntent(storage)).toBeNull()
  })
})
