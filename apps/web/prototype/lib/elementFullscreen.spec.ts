import { describe, expect, it, vi } from 'vitest'
import {
  enterNativeFullscreen,
  exitNativeFullscreen,
  nativeFullscreenElement,
} from './elementFullscreen'

type Listener = () => void
type FakeDocument = Document & {
  webkitFullscreenElement?: Element | null
  fire: (type: string) => void
  listenerCount: (type: string) => number
}

/** وثيقة مصغّرة بما تقرؤه الوحدة فقط، وأحداث تُطلق يدوياً. */
function fakeDocument(fields: Record<string, unknown> = {}): FakeDocument {
  const listeners = new Map<string, Set<Listener>>()
  const doc = {
    ...fields,
    addEventListener: (type: string, fn: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener: (type: string, fn: Listener) => listeners.get(type)?.delete(fn),
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  }
  return doc as unknown as FakeDocument
}

const element = (fields: Record<string, unknown> = {}) => fields as unknown as Element

describe('ملء الشاشة الأصلي لعنصر غير <video>', () => {
  it('يستعمل الواجهة القياسية حين تُتاح', async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve())
    const doc = fakeDocument({ fullscreenEnabled: true })
    await expect(enterNativeFullscreen(element({ requestFullscreen }), doc)).resolves.toBe(true)
    expect(requestFullscreen).toHaveBeenCalledOnce()
  })

  it('يُرجع false حين يرفض المتصفّح (سياسة أذونات مثلاً) ليحتاط المستدعي', async () => {
    const doc = fakeDocument({ fullscreenEnabled: true })
    const target = element({ requestFullscreen: () => Promise.reject(new TypeError('denied')) })
    await expect(enterNativeFullscreen(target, doc)).resolves.toBe(false)
  })

  /* آيفون والمتصفّحات المدمجة في التطبيقات: لا واجهة على غير <video>. */
  it('يُرجع false بلا محاولة حين لا تُتاح أيّ واجهة', async () => {
    const requestFullscreen = vi.fn()
    const doc = fakeDocument({ fullscreenEnabled: false })
    await expect(enterNativeFullscreen(element({ requestFullscreen }), doc)).resolves.toBe(false)
    expect(requestFullscreen).not.toHaveBeenCalled()
  })

  it('يستعمل واجهة webkit في iPadOS الأقدم ويحكم بالحدث لا بالقيمة المُعادة', async () => {
    const doc = fakeDocument({ webkitFullscreenEnabled: true, webkitFullscreenElement: null })
    const target = element({
      webkitRequestFullscreen: () => {
        doc.webkitFullscreenElement = target
        doc.fire('webkitfullscreenchange')
      },
    })
    await expect(enterNativeFullscreen(target, doc)).resolves.toBe(true)
    expect(doc.listenerCount('webkitfullscreenchange')).toBe(0)
  })

  it('يعدّ رفض webkit الصامت فشلاً بعد المهلة', async () => {
    vi.useFakeTimers()
    try {
      const doc = fakeDocument({ webkitFullscreenEnabled: true, webkitFullscreenElement: null })
      const result = enterNativeFullscreen(element({ webkitRequestFullscreen: () => undefined }), doc)
      vi.advanceTimersByTime(1000)
      await expect(result).resolves.toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('يقرأ العنصر المعروض ويخرج منه بأيّ الواجهتين', () => {
    const target = element()
    const webkitExitFullscreen = vi.fn()
    const doc = fakeDocument({ webkitFullscreenElement: target, webkitExitFullscreen })
    expect(nativeFullscreenElement(doc)).toBe(target)
    exitNativeFullscreen(doc)
    expect(webkitExitFullscreen).toHaveBeenCalledOnce()
    expect(nativeFullscreenElement(fakeDocument())).toBeNull()
  })
})
