import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  resendOtpInBackend,
  verifyOtpInBackend,
  type BackendSession,
  type TotpChallenge,
} from '../../lib/backendData'

/**
 * فترة التهدئة عند الخادم — نعكسها هنا فلا يضغط المستخدم زراً سيُرفض.
 * يجب أن تطابق `RESEND_COOLDOWN_MS` في `otp.service.ts`.
 */
const RESEND_COOLDOWN_SECONDS = 120

/** ٩٥ ثانية ⇒ «١:٣٥» — العدّ بالثواني وحدها يصير طويلاً ومزعجاً بعد الدقيقة. */
function formatCooldown(seconds: number): string {
  if (seconds < 60) return `${seconds} ثانية`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')} دقيقة`
}

export type OtpFormProps = {
  email: string
  purpose: 'REGISTER' | 'LOGIN'
  /** هل قبِل مزوّد البريد الرسالة؟ نصارح المستخدم إن لم تُرسل أصلاً. */
  emailSent: boolean
  /** جلسة، أو تحدّي تطبيق المصادقة إن كان مفعّلاً على الحساب. */
  onVerified: (result: BackendSession | TotpChallenge) => void
  onBack?: () => void
}

/**
 * شاشة رمز التحقق. الرمز ٦ أرقام يُلصق أو يُكتب، والتركيز يقع عليه تلقائياً
 * لأن المستخدم قادم للتوّ من بريده ولا يجب أن يبحث عن الحقل.
 */
export function OtpForm({
  email,
  purpose,
  emailSent,
  onVerified,
  onBack,
}: OtpFormProps) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(
    emailSent ? null : 'تعذّر إرسال الرمز — مزوّد البريد غير مهيّأ. تواصل مع الدعم.',
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (code.length !== 6) {
      setError('أدخل الرمز المكوّن من ٦ أرقام')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      onVerified(await verifyOtpInBackend({ email, code, purpose }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر التحقق من الرمز')
      setCode('')
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await resendOtpInBackend({ email, purpose })
      setNotice(
        result.emailSent
          ? 'أُرسل رمز جديد إلى بريدك.'
          : 'تعذّر الإرسال — تواصل مع الدعم.',
      )
      setCooldown(RESEND_COOLDOWN_SECONDS)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إرسال رمز جديد')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="login-page__form" onSubmit={submit}>
      <p className="login-page__role-switch" style={{ marginTop: 0 }}>
        {purpose === 'REGISTER'
          ? 'أرسلنا رمز تأكيد إلى'
          : 'أرسلنا رمز تسجيل الدخول إلى'}{' '}
        <strong dir="ltr">{email}</strong>
      </p>

      <label className="etra-field__label" htmlFor="otp-code">
        رمز التحقق
      </label>
      <input
        id="otp-code"
        ref={inputRef}
        className="etra-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => {
          // نقبل اللصق بمسافات أو شرطات ونُبقي الأرقام فقط
          setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
          if (error) setError(null)
        }}
        style={{
          textAlign: 'center',
          direction: 'ltr',
          fontSize: 26,
          letterSpacing: 12,
          fontWeight: 700,
        }}
      />

      {error ? <p className="register-page__error">{error}</p> : null}
      {notice ? (
        <p className="login-page__role-switch" role="status">
          {notice}
        </p>
      ) : null}

      <button type="submit" className="login-page__submit" disabled={busy || code.length !== 6}>
        {busy ? 'جارٍ التحقق...' : 'تأكيد'}
      </button>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          marginTop: 12,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          className="login-page__forgot"
          onClick={resend}
          disabled={busy || cooldown > 0}
          style={{ background: 'none', border: 0, cursor: cooldown > 0 ? 'default' : 'pointer' }}
        >
          {cooldown > 0
            ? `إعادة الإرسال بعد ${formatCooldown(cooldown)}`
            : 'إعادة إرسال الرمز'}
        </button>
        {onBack ? (
          <button
            type="button"
            className="login-page__forgot"
            onClick={onBack}
            style={{ background: 'none', border: 0, cursor: 'pointer' }}
          >
            رجوع
          </button>
        ) : null}
      </div>

      <p className="etra-xs" style={{ marginTop: 12, color: 'var(--text-muted)' }}>
        الرمز صالح ١٠ دقائق ولمرة واحدة. لا تشاركه مع أحد — فريق إترا لن يطلبه منك.
      </p>
    </form>
  )
}
