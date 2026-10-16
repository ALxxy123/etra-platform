import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logoutEtraSession, readBackendAccessToken, readBackendUser, saveBackendSession } from './cartStorage'
import { tryRefreshSession } from './backendClient'

function storage() {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) }
}
const user = { id: 'user-a', email: 'a@example.test', fullName: 'A', role: 'STUDENT' }
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', storage())
  vi.stubGlobal('sessionStorage', storage())
  saveBackendSession({ accessToken: 'old', user })
})
afterEach(() => vi.unstubAllGlobals())

describe('session refresh identity race', () => {
  it.each(['logout', 'account switch'])('does not overwrite %s with a late refresh response', async (action) => {
    let respond!: (value: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { respond = resolve }))
    const refreshing = tryRefreshSession()
    if (action === 'logout') logoutEtraSession()
    else saveBackendSession({ accessToken: 'switched', user: { ...user, id: 'user-b' } })
    respond(Response.json({ success: true, data: { accessToken: 'refreshed-old-account', user } }))
    await refreshing
    expect(readBackendAccessToken()).toBe(action === 'logout' ? null : 'switched')
    expect(readBackendUser()?.id ?? null).toBe(action === 'logout' ? null : 'user-b')
  })

  it('shares one refresh and persists its token while the account is unchanged', async () => {
    const fetch = vi.fn(async () => Response.json({ success: true, data: { accessToken: 'fresh', user } }))
    vi.stubGlobal('fetch', fetch)
    await Promise.all([tryRefreshSession(), tryRefreshSession()])
    expect(fetch).toHaveBeenCalledOnce()
    expect(readBackendAccessToken()).toBe('fresh')
  })

  it('does not restore an account when logout occurs during initial session restore', async () => {
    logoutEtraSession()
    let respond!: (value: Response) => void
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { respond = resolve }))
    const refreshing = tryRefreshSession()
    logoutEtraSession()
    respond(Response.json({ success: true, data: { accessToken: 'late-restored', user } }))
    await expect(refreshing).resolves.toBe(false)
    expect(readBackendAccessToken()).toBeNull()
  })
})
