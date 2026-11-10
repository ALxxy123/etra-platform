import { type FormEvent, useEffect, useRef, useState } from 'react'
import { verifyTotpInBackend, type BackendSession } from '../../lib/backendData'

export type TotpFormProps = {
  onVerified: (session: BackendSession) => void
  onBack?: () => void
}

/**
 * الخطوة الثانية عند الدخول: رمز تطبيق المصادقة، أو رمز استرداد لمن فقد جواله.
 *
 * الحقل لا يحمل بريداً ولا معرّفاً: إثبات الخطوة الأولى في كوكي `httpOnly`
 * وضعها الخادم، فلا يستطيع السكربت أن يطلب الخطوة الثانية لحساب غير الذي
 * اجتاز الأولى.
 */
export function TotpForm({ onVerified, onBack }: TotpFormProps) {
  const [useRecovery, setUseRecovery] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [useRecovery])

  const ready = useRecovery
    ? code.replace(/[^A-Za-z0-9]/g, '').length >= 10
    : code.length === 6

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    try {
      onVerified(await verifyTotpInBackend(code))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر التحقق من الرمز')
      setCode('')
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="login-page__form" onSubmit={submit}>
      <p className="login-page__role-switch" style={{ marginTop: 0 }}>
        {useRecovery
          ? 'أدخل أحد رموز الاسترداد التي حفظتها عند تفعيل التحقق بخطوتين. كل رمز يُستعمل مرة واحدة.'
          : 'افتح تطبيق المصادقة على جوالك وأدخل الرمز المكوّن من ٦ أرقام.'}
      </p>

      <label className="etra-field__label" htmlFor="totp-code">
        {useRecovery ? 'رمز الاسترداد' : 'رمز التطبيق'}
      </label>
      <input
        id="totp-code"
        ref={inputRef}
        className="etra-input"
        inputMode={useRecovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={useRecovery ? 16 : 6}
        value={code}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'totp-code-error' : undefined}
        onChange={(e) => {
          setCode(
            useRecovery
              ? e.target.value.toUpperCase().slice(0, 16)
              : e.target.value.replace(/\D/g, '').slice(0, 6),
          )
          if (error) setError(null)
        }}
        style={{
          textAlign: 'center',
          direction: 'ltr',
          fontSize: useRecovery ? 20 : 26,
          letterSpacing: useRecovery ? 3 : 12,
          fontWeight: 700,
        }}
      />

      {error ? (
        <p id="totp-code-error" className="register-page__error" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        className="login-page__submit"
        disabled={busy || !ready}
      >
        {busy ? 'جارٍ التحقق...' : 'تأكيد الدخول'}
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
          onClick={() => {
            setUseRecovery((value) => !value)
            setCode('')
            setError(null)
          }}
          style={{ background: 'none', border: 0, cursor: 'pointer' }}
        >
          {useRecovery ? 'استخدام رمز التطبيق' : 'فقدت جوالك؟ استخدم رمز استرداد'}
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
        لديك ٥ دقائق لإدخال الرمز. إن فقدت الجوال ورموز الاسترداد معاً فتواصل مع
        أدمن آخر ليعيد ضبط التحقق لحسابك.
      </p>
    </form>
  )
}
