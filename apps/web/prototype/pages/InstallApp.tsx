import { useEffect, useState, useSyncExternalStore } from 'react'
import { Bell, Download, Send, Smartphone } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { backendErrorMessage, backendGet, backendPost, backendPut, useBackendUser } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { browserPushSubscription, getInstallPrompt, installFromPrompt, isStandaloneApp, pushSupported, subscribeInstallPrompt } from '../lib/pwa'
import './install-app.css'

type PushSettings = { publicKey: string | null; active: boolean; devices?: number }
type TestResult = { devices: number; delivered: number; removed: number; failed: number }
type Notice = { text: string; error?: boolean }
const API = '/notifications/browser-push'
const serverPrompt = () => null

function decodeKey(key: string): ArrayBuffer {
  const padded = (key + '='.repeat((4 - key.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), (value) => value.charCodeAt(0)).buffer
}

function isAppleMobile() {
  if (typeof navigator === 'undefined') return false
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function testSummary(result: TestResult): Notice {
  if (result.devices === 0) return { text: 'لا يوجد جهاز مفعّل على حسابك. فعّل الإشعارات هنا أولاً.', error: true }
  if (result.delivered === 0) {
    return {
      text: result.removed
        ? 'انتهى اشتراك هذا الجهاز عند مزوّد الإشعارات فأُزيل. اضغط «فعّل الإشعارات هنا» من جديد ثم أعد التجربة.'
        : 'لم يقبل مزوّد الإشعارات الرسالة. أعد المحاولة بعد قليل، أو أوقف الإشعارات وفعّلها من جديد.',
      error: true,
    }
  }
  const where = result.delivered === 1 ? 'جهاز واحد' : `${result.delivered} أجهزة`
  return {
    text: `أُرسل الإشعار التجريبي إلى ${where}، ويُفترض أن يظهر خلال ثوانٍ. ` +
      'إن لم يظهر فتأكد من السماح بإشعارات إترا في إعدادات الجوال، وأن وضع «عدم الإزعاج» أو «التركيز» مطفأ.',
  }
}

function BrowserAlerts({ signedIn }: { signedIn: boolean }) {
  const supported = pushSupported()
  const [settings, setSettings] = useState<PushSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const denied = supported && Notification.permission === 'denied'
  const iosBrowser = isAppleMobile() && !isStandaloneApp()

  useEffect(() => {
    if (!signedIn || !supported) return
    let active = true
    void browserPushSubscription().then((subscription) => subscription
      ? backendPost<PushSettings>(`${API}/status`, { endpoint: subscription.endpoint })
      : backendGet<PushSettings>(API))
      .then((value) => { if (active) { setSettings(value); setLoadError(false) } })
      .catch(() => { if (active) setLoadError(true) })
    return () => { active = false }
  }, [retry, signedIn, supported])

  async function enable() {
    if (!settings?.publicKey || busy) return
    const publicKey = settings.publicKey
    setBusy(true)
    setNotice(null)
    try {
      // Ask in the click handler; iOS requires a direct gesture from an installed app.
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setNotice({ text: 'لم يُمنح إذن الإشعارات. افتح إعدادات الجوال ← الإشعارات ← إترا واسمح بها، ثم أعد المحاولة.', error: true })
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
      setSettings((current) => ({ ...(current ?? { devices: 0 }), publicKey, active: true }))
      setNotice({ text: 'تفعّلت الإشعارات على هذا الجهاز. جرّبها الآن بزر «أرسل إشعاراً تجريبياً».' })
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
      setNotice({ text: 'أُوقفت الإشعارات على هذا الجهاز.' })
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر إيقاف الإشعارات. حاول مجددًا.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function sendTest() {
    if (testing) return
    setTesting(true)
    setNotice(null)
    try {
      const subscription = await browserPushSubscription()
      const result = await backendPost<TestResult>(`${API}/test`, subscription ? { endpoint: subscription.endpoint } : {})
      setNotice(testSummary(result))
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر إرسال الإشعار التجريبي. حاول بعد دقيقة.'), error: true })
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="install-app__card" aria-labelledby="push-alerts-title">
      <Bell aria-hidden />
      <h2 id="push-alerts-title">إشعارات الجوال</h2>
      <p>تصلك إشعارات إترا على شاشة جوالك مثل أي تطبيق: الإعلانات والرسائل وتذكيرات الجلسات وكل ما يخص حسابك.</p>
      {!signedIn ? <Button to="/login?next=%2Finstall-app">سجّل الدخول لتفعيل الإشعارات</Button>
        : !supported ? <p>{iosBrowser
          ? 'على الآيفون تعمل الإشعارات من التطبيق المثبّت فقط: أضف إترا إلى الشاشة الرئيسية بالخطوات المجاورة، ثم افتحها من أيقونتها وارجع إلى هذه الصفحة.'
          : 'هذا المتصفح لا يدعم الإشعارات. جرّب Chrome أو Edge أو Safari الحديث، أو ثبّت إترا على جهازك.'}</p>
        : denied ? <p role="alert">الإشعارات محجوبة لإترا على هذا الجهاز. افتح إعدادات الجوال أو المتصفح ← الإشعارات ← إترا واسمح بها، ثم أعد فتح الصفحة.</p>
        : loadError ? <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>أعد تحميل الإعدادات</Button>
        : !settings ? <p role="status">جارٍ فحص الإعدادات…</p>
        : !settings.publicKey ? <p>إشعارات الجوال غير مفعّلة على المنصة حاليًا.</p>
        : (
          <div className="install-app__actions">
            <Button variant={settings.active ? 'secondary' : 'primary'} disabled={busy} onClick={() => void (settings.active ? disable() : enable())}>
              {busy ? 'جارٍ التحديث…' : settings.active ? 'أوقف الإشعارات هنا' : 'فعّل الإشعارات هنا'}
            </Button>
            {settings.active ? (
              <Button variant="primary" disabled={testing} onClick={() => void sendTest()}>
                <Send size={16} aria-hidden /> {testing ? 'جارٍ الإرسال…' : 'أرسل إشعاراً تجريبياً'}
              </Button>
            ) : null}
          </div>
        )}
      {settings?.active && !denied ? (
        <p className="install-app__hint">
          مفعّلة على هذا الجهاز{settings.devices && settings.devices > 1 ? ` · ${formatArNumber(settings.devices)} أجهزة على حسابك` : ''}.
        </p>
      ) : null}
      {notice ? (
        <p className={notice.error ? 'install-app__notice install-app__notice--error' : 'install-app__notice'} role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </p>
      ) : null}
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
        <p>افتح المنصة مباشرة من شاشتك الرئيسية، وفعّل الإشعارات لتصلك على جوالك مثل أي تطبيق.</p>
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
        <BrowserAlerts key={user?.id ?? 'guest'} signedIn={Boolean(user)} />
      </div>
    </Container>
  )
}
