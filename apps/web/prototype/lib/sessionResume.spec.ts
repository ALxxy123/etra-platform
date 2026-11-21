import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * «أطلع من التطبيق وأرجع فيطلب الدخول»: التطبيق المثبّت يُقلع بـ`sessionStorage`
 * فارغ في كل مرة، والجلسة الحقيقية في كعكة التجديد (أسبوع). هنا القرار وحده:
 * متى تُستعاد الجلسة بلا كلمة مرور، وإلى أين يذهب المستخدم.
 */

const MENTOR = { id: 'm-1', email: 'm@example.test', fullName: 'مرشد', role: 'MENTOR' }

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  }
}

let refreshCalls: number
let refreshOk: boolean

beforeEach(() => {
  vi.resetModules()
  refreshCalls = 0
  refreshOk = true
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { pathname: '/', search: '' } }))
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) {
        refreshCalls += 1
        return refreshOk
          ? new Response(JSON.stringify({ success: true, data: { accessToken: 'e30.e30.sig', user: MENTOR } }), { status: 200 })
          : new Response('{}', { status: 401 })
      }
      return new Response('{}', { status: 404 })
    }),
  )
})

describe('العودة إلى التطبيق المثبّت بعد إغلاقه', () => {
  it('كعكة حيّة ⇒ الجلسة تُستعاد ويذهب إلى لوحته بلا كلمة مرور', async () => {
    localStorage.setItem('etra-role', 'mentor')
    const { resumableSessionPath } = await import('./backendClient')

    expect(await resumableSessionPath()).toBe('/mentor')
    expect(sessionStorage.getItem('etra-auth')).toBe('1')
    expect(refreshCalls).toBe(1)
  })

  it('الوجهة المطلوبة (`next`) تتقدّم على اللوحة', async () => {
    localStorage.setItem('etra-role', 'student')
    const { resumableSessionPath } = await import('./backendClient')

    expect(await resumableSessionPath('/bootcamps/web')).toBe('/bootcamps/web')
  })

  it('كعكة منتهية ⇒ يبقى على صفحة الدخول', async () => {
    localStorage.setItem('etra-role', 'student')
    refreshOk = false
    const { resumableSessionPath } = await import('./backendClient')

    expect(await resumableSessionPath()).toBeNull()
    expect(sessionStorage.getItem('etra-auth')).toBeNull()
  })

  it('زائر لم يدخل قط (أو خرج) ⇒ لا نداء تجديد أصلاً', async () => {
    const { resumableSessionPath } = await import('./backendClient')

    expect(await resumableSessionPath()).toBeNull()
    expect(refreshCalls).toBe(0)
  })
})
