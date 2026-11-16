import { useEffect, useState, useSyncExternalStore } from 'react'
import { Bell, Download, Smartphone } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { backendErrorMessage, backendGet, backendPost, backendPut, useBackendUser } from '../lib/backendClient'
import { browserPushSubscription, getInstallPrompt, installFromPrompt, pushSupported, subscribeInstallPrompt } from '../lib/pwa'
import './install-app.css'

type PushSettings = { publicKey: string | null; active: boolean }
const API = '/notifications/browser-push'
const serverPrompt = () => null

function decodeKey(key: string): ArrayBuffer {
  const padded = (key + '='.repeat((4 - key.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), (value) => value.charCodeAt(0)).buffer
}

function BrowserAlerts({ student }: { student: boolean }) {
  const supported = pushSupported()
  const [settings, setSettings] = useState<PushSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!student || !supported) return
    let active = true
    void browserPushSubscription().then((subscription) => subscription
      ? backendPost<PushSettings>(`${API}/status`, { endpoint: subscription.endpoint })
      : backendGet<PushSettings>(API))
      .then((value) => { if (active) { setSettings(value); setLoadError(false) } })
      .catch(() => { if (active) setLoadError(true) })
    return () => { active = false }
  }, [retry, student, supported])

  async function enable() {
    if (!settings?.publicKey || busy) return
    const publicKey = settings.publicKey
    setBusy(true)
    setNotice(null)
    try {
      // Ask in the click handler; iOS requires a direct gesture from an installed app.
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setNotice({ text: 'لم يُمنح إذن الإشعارات. يمكنك تغييره من إعدادات المتصفح.', error: true })
        return
      }
      const registration = await navigator.serviceWorker.getRegistration('/')
      if (!registration?.active) throw new Error('Worker not ready')
      const old = await registration.pushManager.getSubscription()
      const subscription = old ?? await registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: decodeKey(publicKey),
      })
      const keys = subscription.toJSON().keys
      if (!keys?.p256dh || !keys.auth) throw new Error('Subscription keys missing')
      try {
        await backendPut(API, { endpoint: subscription.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } })
      } catch (error) {
        if (!old) await subscription.unsubscribe().catch(() => false)
        throw error
      }
      setSettings({ publicKey, active: true })
      setNotice({ text: 'تفعّلت التنبيهات على هذا المتصفح.' })
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر تفعيل الإشعارات. جرّب إعادة فتح الصفحة.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      const subscription = await browserPushSubscription()
      if (subscription) {
        await backendPost(`${API}/remove`, { endpoint: subscription.endpoint })
        await subscription.unsubscribe().catch(() => false)
      }
      setSettings((old) => old ? { ...old, active: false } : old)
      setNotice({ text: 'أُوقفت التنبيهات على هذا المتصفح.' })
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر إيقاف التنبيهات. حاول مجددًا.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="install-app__card">
      <Bell aria-hidden />
      <h2>إشعارات المتصفح</h2>
      <p>فعّل تنبيه فتح التسجيل وتذكيرات الجلسات. يظهر تنبيه عام على جهازك، والتفاصيل داخل حسابك.</p>
      {!student ? <Button to="/login?next=%2Finstall-app">سجّل الدخول بحساب طالب</Button>
        : !supported ? <p>هذا المتصفح لا يدعم الإشعارات هنا. على الآيفون، أضف إترا إلى الشاشة الرئيسية وافتحها منها.</p>
        : loadError ? <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>أعد تحميل الإعدادات</Button>
        : !settings ? <p role="status">جارٍ فحص الإعدادات…</p>
        : !settings.publicKey ? <p>إشعارات المتصفح غير مفعّلة على المنصة حاليًا.</p>
        : <Button variant={settings.active ? 'secondary' : 'primary'} disabled={busy} onClick={() => void (settings.active ? disable() : enable())}>
          {busy ? 'جارٍ التحديث…' : settings.active ? 'أوقف الإشعارات هنا' : 'فعّل الإشعارات هنا'}
        </Button>}
      {notice ? <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
    </section>
  )
}

export function InstallApp() {
  const user = useBackendUser()
  const prompt = useSyncExternalStore(subscribeInstallPrompt, getInstallPrompt, serverPrompt)
  const [installed, setInstalled] = useState(() => typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches)
  const [error, setError] = useState('')
  return (
    <Container className="install-app">
      <header>
        <p>منصة إترا على جهازك</p>
        <h1>ثبّت تطبيق إترا</h1>
        <p>افتح المنصة مباشرة من شاشتك الرئيسية، وتابع معسكراتك من متصفحك.</p>
      </header>
      <div className="install-app__grid">
        <section className="install-app__card">
          <Smartphone aria-hidden />
          <h2>أضف إترا إلى جهازك</h2>
          {installed ? <p role="status">إترا مثبتة على هذا الجهاز.</p> : prompt ? (
            <Button onClick={() => void installFromPrompt().then(setInstalled).catch(() => setError('تعذّر فتح خيار التثبيت. استخدم قائمة المتصفح.'))}>
              <Download size={16} aria-hidden /> ثبّت إترا الآن
            </Button>
          ) : (
            <ol>
              <li>على الآيفون: افتح إترا في Safari واختر «مشاركة» ثم «إضافة إلى الشاشة الرئيسية».</li>
              <li>على أندرويد والكمبيوتر: افتح قائمة المتصفح وابحث عن «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</li>
            </ol>
          )}
          {error ? <p role="alert">{error}</p> : null}
        </section>
        <BrowserAlerts key={user?.id ?? 'guest'} student={user?.role === 'STUDENT'} />
      </div>
    </Container>
  )
}
