import { useId, useRef, useState } from 'react'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'

/** يطابق `createSuggestionSchema` في `@etra/validators` — الخادم هو الحكم. */
const MIN_LENGTH = 10
const MAX_LENGTH = 2000

type Phase = 'idle' | 'writing' | 'sending' | 'sent'

/**
 * نموذج الاقتراح داخل ودجت الدعم.
 *
 * يكتبه **أي زائر** بلا حساب: `POST /suggestions` عام، ويُمرَّر بـ`auth: false`
 * حتى لا يرمي العميل `missing_session` قبل أن يصل الطلب أصلاً — ومع ذلك يُرفق
 * رمز الجلسة تلقائياً لمن كان داخلاً، فيعرف الأدمن صاحب الاقتراح.
 */
export function SuggestionForm() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const messageId = useId()
  const emailId = useId()
  const messageRef = useRef<HTMLTextAreaElement | null>(null)

  const trimmed = message.trim()
  const tooShort = trimmed.length > 0 && trimmed.length < MIN_LENGTH
  const canSend = trimmed.length >= MIN_LENGTH && phase !== 'sending'

  function startWriting() {
    setPhase('writing')
    setError(null)
    // التركيز بعد التصيير — الحقل لم يوجد بعدُ في هذه اللحظة.
    requestAnimationFrame(() => messageRef.current?.focus())
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSend) return
    setPhase('sending')
    setError(null)
    try {
      await backendPost(
        '/suggestions',
        { message: trimmed, ...(email.trim() ? { email: email.trim() } : {}) },
        false,
      )
      setPhase('sent')
      setMessage('')
      setEmail('')
    } catch (err) {
      setPhase('writing')
      setError(backendErrorMessage(err, 'تعذّر إرسال اقتراحك — حاول مجدداً.'))
    }
  }

  if (phase === 'sent') {
    return (
      <div className="public-chat__card public-chat__suggest-done" role="status">
        <p className="public-chat__card-title">وصلنا اقتراحك — شكراً لك</p>
        <p className="public-chat__card-hint">
          يراجعه فريق إترا، ولو تركت بريدك نوافيك بالنتيجة.
        </p>
        <button
          type="button"
          className="public-chat__link-btn"
          onClick={() => setPhase('writing')}
        >
          إرسال اقتراح آخر
        </button>
      </div>
    )
  }

  if (phase === 'idle') {
    return (
      <div className="public-chat__card">
        <p className="public-chat__card-text">
          عندك اقتراح أو فكرة حاب نضيفها للمنصة؟
        </p>
        <button type="button" className="public-chat__cta" onClick={startWriting}>
          شاركنا اقتراحك
        </button>
      </div>
    )
  }

  return (
    <form className="public-chat__card public-chat__suggest" onSubmit={submit}>
      <label className="public-chat__field-label" htmlFor={messageId}>
        اقتراحك
      </label>
      <textarea
        id={messageId}
        ref={messageRef}
        className="public-chat__textarea"
        value={message}
        onChange={(e) => setMessage(e.target.value.slice(0, MAX_LENGTH))}
        rows={4}
        maxLength={MAX_LENGTH}
        placeholder="اكتب فكرتك… مثلاً: أتمنى إضافة معسكر للأمن السيبراني"
        aria-describedby={`${messageId}-hint`}
        required
      />
      <p id={`${messageId}-hint`} className="public-chat__field-hint">
        {tooShort
          ? `اكتب ${MIN_LENGTH} أحرف على الأقل`
          : `${message.length} / ${MAX_LENGTH}`}
      </p>

      <label className="public-chat__field-label" htmlFor={emailId}>
        بريدك <span className="public-chat__field-optional">(اختياري — للرد عليك)</span>
      </label>
      <input
        id={emailId}
        className="public-chat__input"
        type="email"
        dir="ltr"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        autoComplete="email"
      />

      {error ? (
        <p className="public-chat__error" role="alert">
          {error}
        </p>
      ) : null}

      <button type="submit" className="public-chat__cta" disabled={!canSend}>
        {phase === 'sending' ? 'جارٍ الإرسال…' : 'إرسال الاقتراح'}
      </button>
    </form>
  )
}
