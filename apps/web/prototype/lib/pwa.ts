type InstallPrompt = Event & {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let prompt: InstallPrompt | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

export const getInstallPrompt = () => prompt
export function subscribeInstallPrompt(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** يعمل كتطبيق مثبّت (من الشاشة الرئيسية) لا في تبويب متصفّح. */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true
}

/**
 * رابط عامل الخدمة مع رقم الإصدار. شبكة التوزيع (Bunny/Cloudflare) حفظت
 * `/sw.js` القديم ساعات بعد النشر، فبقيت الإشعارات بالنص العام ونقرها يفتح
 * صفحة الطالب. رابطٌ جديد لكل إصدار يتجاوز أي نسخة محفوظة، والتسجيل بالنطاق
 * نفسه (`/`) يحدّث العامل القائم فيبقى اشتراك الإشعارات كما هو.
 */
export function serviceWorkerUrl(version = process.env.NEXT_PUBLIC_APP_VERSION?.trim()): string {
  return version ? `/sw.js?v=${encodeURIComponent(version)}` : '/sw.js'
}

export function registerPwa() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return () => {}
  const receive = (event: Event) => {
    event.preventDefault()
    prompt = event as InstallPrompt
    notify()
  }
  const installed = () => { prompt = null; notify() }
  window.addEventListener('beforeinstallprompt', receive)
  window.addEventListener('appinstalled', installed)
  void navigator.serviceWorker.register(serviceWorkerUrl(), { updateViaCache: 'none' }).catch(() => undefined)
  return () => {
    window.removeEventListener('beforeinstallprompt', receive)
    window.removeEventListener('appinstalled', installed)
  }
}

export async function installFromPrompt() {
  if (!prompt) return false
  const saved = prompt
  prompt = null
  notify()
  return (await saved.prompt()).outcome === 'accepted'
}

export function pushSupported() {
  return typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window
}

export async function browserPushSubscription() {
  if (!pushSupported()) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  return registration?.pushManager.getSubscription() ?? null
}
