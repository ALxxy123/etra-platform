/** Only local, non-auth routes may survive an authentication round trip. */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || value.length > 2048) return null
  let decoded = value
  try { decoded = decodeURIComponent(value) } catch { return null }
  if (!decoded.startsWith('/') || decoded.startsWith('//') || /[\\\u0000-\u0020]/.test(decoded)) return null
  const pathname = decoded.split(/[?#]/)[0] ?? ''
  if (/^\/(login|register|reset-password)(\/|$)/.test(pathname)) return null
  return value
}

export function authPath(page: '/login' | '/register' | '/reset-password', next: string | null): string {
  const safe = safeReturnPath(next)
  return safe ? `${page}?next=${encodeURIComponent(safe)}` : page
}

export function bootcampSlugFromReturnPath(path: string | null): string | null {
  const safe = safeReturnPath(path)
  if (!safe) return null
  const match = /^\/bootcamps\/([^/?#]+)(?:[?#].*)?$/.exec(safe)
  if (!match) return null
  try { return match[1] ? decodeURIComponent(match[1]) : null } catch { return null }
}

type IntentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const KEY = 'etra-auth-return'
const TTL = 30 * 60_000

function browserStorage(): IntentStorage | undefined {
  try { return typeof window === 'undefined' ? undefined : window.sessionStorage } catch { return undefined }
}

export function saveAuthIntent(path: string | null, storage = browserStorage(), now = Date.now()): void {
  try {
    const safe = safeReturnPath(path)
    if (safe) storage?.setItem(KEY, JSON.stringify({ path: safe, expiresAt: now + TTL }))
    else storage?.removeItem(KEY)
  } catch { /* Storage restrictions must never block authentication. */ }
}

export function readAuthIntent(storage = browserStorage(), now = Date.now()): string | null {
  try {
    const raw = storage?.getItem(KEY)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (typeof saved.expiresAt !== 'number' || saved.expiresAt <= now) {
      storage?.removeItem(KEY)
      return null
    }
    return typeof saved.path === 'string' ? safeReturnPath(saved.path) : null
  } catch { return null }
}

export function clearAuthIntent(): void { saveAuthIntent(null) }
