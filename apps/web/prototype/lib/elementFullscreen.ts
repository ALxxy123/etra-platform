/**
 * ملء الشاشة لعنصرٍ غير `<video>` عبر المتصفّحات.
 *
 * ثلاث حالات على الأرض:
 * - المتصفّحات الحديثة (ومنها سفاري iPadOS 16.4+): `requestFullscreen` بوعد.
 * - سفاري iPadOS الأقدم: `webkitRequestFullscreen` بلا وعد، ونجاحه يُعرف من
 *   حدث `webkitfullscreenchange` لا من القيمة المُعادة.
 * - آيفون والمتصفّحات المدمجة في التطبيقات (تيليجرام، سناب…): لا يُسمح إلا
 *   لـ`<video>` الأصلي، فتُجيب هذه الوحدة «لا» ويتولّى المشغّل ملء نافذة
 *   المتصفّح بنفسه.
 *
 * الوثيقة تُمرَّر معاملاً لتُختبر الوحدة بلا متصفّح.
 */

type FullscreenDocument = Pick<Document, 'addEventListener' | 'removeEventListener'> & {
  fullscreenEnabled?: boolean
  fullscreenElement?: Element | null
  exitFullscreen?: () => Promise<void>
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => void
}

type FullscreenTarget = Element & {
  requestFullscreen?: () => Promise<void>
  webkitRequestFullscreen?: () => void
}

/** الأحداث التي تُطلق عند الدخول إلى ملء الشاشة الأصلي أو الخروج منه. */
export const FULLSCREEN_CHANGE_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'] as const

/** مهلة انتظار تأكيد الواجهة المسبوقة `webkit` قبل اعتبارها رفضاً صامتاً. */
const WEBKIT_CONFIRM_MS = 1000

const asDoc = (doc: Document | FullscreenDocument) => doc as FullscreenDocument

/** العنصر المعروض بملء الشاشة الأصلي الآن، بأيّ الواجهتين. */
export function nativeFullscreenElement(doc: Document | FullscreenDocument = document): Element | null {
  const d = asDoc(doc)
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null
}

/**
 * يطلب ملء الشاشة الأصلي للعنصر.
 *
 * يُستدعى **متزامناً** داخل معالج النقرة: المتصفّح يشترط إيماءة المستخدم،
 * وأيّ `await` قبل الطلب يُسقطها.
 *
 * @returns هل صار العنصر بملء الشاشة فعلاً. `false` تعني أن على المستدعي
 *   الاحتياط بملء نافذة المتصفّح.
 */
export function enterNativeFullscreen(
  element: Element,
  doc: Document | FullscreenDocument = document,
): Promise<boolean> {
  const d = asDoc(doc)
  const target = element as FullscreenTarget

  if (d.fullscreenEnabled && typeof target.requestFullscreen === 'function') {
    try {
      return target.requestFullscreen().then(
        () => true,
        () => false,
      )
    } catch {
      return Promise.resolve(false)
    }
  }

  if (d.webkitFullscreenEnabled && typeof target.webkitRequestFullscreen === 'function') {
    return new Promise<boolean>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        d.removeEventListener('webkitfullscreenchange', finish)
        d.removeEventListener('webkitfullscreenerror', finish)
        resolve(d.webkitFullscreenElement === element)
      }
      const timer = setTimeout(finish, WEBKIT_CONFIRM_MS)
      d.addEventListener('webkitfullscreenchange', finish)
      d.addEventListener('webkitfullscreenerror', finish)
      try {
        target.webkitRequestFullscreen?.()
      } catch {
        finish()
      }
    })
  }

  return Promise.resolve(false)
}

/** يخرج من ملء الشاشة الأصلي بأيّ الواجهتين كان. */
export function exitNativeFullscreen(doc: Document | FullscreenDocument = document): void {
  const d = asDoc(doc)
  if (d.fullscreenElement && typeof d.exitFullscreen === 'function') {
    void d.exitFullscreen().catch(() => undefined)
  } else if (d.webkitFullscreenElement && typeof d.webkitExitFullscreen === 'function') {
    d.webkitExitFullscreen()
  }
}

type LockableOrientation = { lock?: (orientation: string) => Promise<void>; unlock?: () => void }

/**
 * على الجوال يُدار الفيديو أفقياً عند ملء الشاشة، كما يفعل YouTube نفسه.
 * يعمل على أندرويد فقط (سفاري لا يدعم القفل)، والرفض متوقّع فيُبتلع.
 */
export function lockLandscapeOnTouch(): void {
  if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return
  const orientation = screen.orientation as unknown as LockableOrientation | undefined
  void orientation?.lock?.('landscape').catch(() => undefined)
}

export function unlockOrientation(): void {
  if (typeof screen === 'undefined') return
  const orientation = screen.orientation as unknown as LockableOrientation | undefined
  try {
    orientation?.unlock?.()
  } catch {
    // لم يكن مقفلاً — لا شيء نفكّه
  }
}
