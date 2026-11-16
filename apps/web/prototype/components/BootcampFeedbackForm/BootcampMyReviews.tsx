import { useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BOOTCAMP_REVIEW_MAX_LENGTH, bootcampReviewSchema } from '@etra/validators'
import { backendDelete, backendErrorMessage, backendPut } from '../../lib/backendClient'
import { formatArNumber } from '../../lib/formatAr'
import { useBackendResource } from '../../lib/useBackendResource'
import { Button } from '../Button/Button'
import { Modal } from '../Modal/Modal'
import './BootcampFeedbackForm.css'

type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export type MyBootcampReview = {
  enrollmentId: string
  courseTitle: string
  courseSlug: string
  overallRating: number
  text: string | null
  status: ReviewStatus | null
}

const STATUS: Record<ReviewStatus, { label: string; tone: string; note: string }> = {
  PENDING: { label: 'بانتظار المراجعة', tone: 'pending', note: 'يراجعه فريق إترا قبل نشره في صفحة المعسكر.' },
  APPROVED: { label: 'منشور', tone: 'approved', note: 'يظهر في صفحة المعسكر باسمك الأول. تعديله يعيده للمراجعة.' },
  REJECTED: { label: 'لم يُنشر', tone: 'rejected', note: 'لم يُعتمد هذا النص للنشر. تستطيع تعديله وإرساله من جديد.' },
}

/**
 * آراء الطالب المعدّة للنشر — في صفحة الشهادات.
 *
 * من أجاب عن الاستبيان قبل وجود سؤال النشر يكتب رأيه من هنا، ومن كتبه يرى
 * حالته ويعدّله أو يسحبه. القسم لا يظهر لمن لم يُتمّ معسكراً.
 */
export function BootcampMyReviews() {
  const id = useId()
  const reviews = useBackendResource<MyBootcampReview[]>({
    path: '/certificates/reviews/mine',
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل آرائك.',
  })
  const [local, setLocal] = useState<Record<string, Pick<MyBootcampReview, 'text' | 'status'>>>({})
  const [editing, setEditing] = useState<MyBootcampReview | null>(null)
  const [text, setText] = useState('')
  const [consent, setConsent] = useState(false)
  const [errors, setErrors] = useState<{ text?: string; consent?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const [withdrawError, setWithdrawError] = useState<{ enrollmentId: string; message: string } | null>(null)
  const lock = useRef(false)

  // الفشل لا يُعرض خطأً في صفحة الشهادات: القسم إضافة، وغيابه لا يحجب شهادة.
  if (reviews.status !== 'success') return null
  const rows = reviews.data.map((row) => ({ ...row, ...local[row.enrollmentId] }))

  function open(row: MyBootcampReview) {
    setEditing(row)
    setText(row.text ?? '')
    setConsent(false)
    setErrors({})
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!editing || lock.current) return
    const parsed = bootcampReviewSchema.safeParse({ text, consent })
    if (!parsed.success) {
      const next: typeof errors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as 'text' | 'consent'
        if (key && !next[key]) next[key] = issue.message
      }
      setErrors(next)
      return
    }
    lock.current = true
    setBusy(true)
    setErrors({})
    try {
      const saved = await backendPut<Pick<MyBootcampReview, 'text' | 'status'>>(`/certificates/reviews/${editing.enrollmentId}`, parsed.data)
      setLocal((current) => ({ ...current, [editing.enrollmentId]: saved }))
      setEditing(null)
    } catch (error) {
      setErrors({ form: backendErrorMessage(error, 'تعذّر حفظ رأيك. تحقق من اتصالك وحاول مرة أخرى.') })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function withdraw(row: MyBootcampReview) {
    if (lock.current) return
    if (!window.confirm('سحب رأيك يحذفه من صفحة المعسكر. هل تريد المتابعة؟')) return
    lock.current = true
    setBusy(true)
    setWithdrawError(null)
    try {
      await backendDelete(`/certificates/reviews/${row.enrollmentId}`)
      setLocal((current) => ({ ...current, [row.enrollmentId]: { text: null, status: null } }))
    } catch (error) {
      setWithdrawError({ enrollmentId: row.enrollmentId, message: backendErrorMessage(error, 'تعذّر سحب الرأي. حاول مرة أخرى.') })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <section className="bootcamp-my-reviews-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="etra-h4">رأيك في المعسكرات</h2>
      <p className="bootcamp-my-reviews__note">شارك تجربتك مع من يفكّر في الانضمام. يُنشر رأيك في صفحة المعسكر باسمك الأول وتقييمك بعد مراجعة الفريق، وتستطيع سحبه متى شئت.</p>
      <ul className="bootcamp-my-reviews">
        {rows.map((row) => {
          const status = row.text && row.status ? STATUS[row.status] : null
          return (
            <li key={row.enrollmentId} className="bootcamp-my-reviews__item">
              <div className="bootcamp-my-reviews__head">
                <strong>{row.courseTitle}</strong>
                {status ? <span className={`bootcamp-my-reviews__status bootcamp-my-reviews__status--${status.tone}`}>{status.label}</span> : null}
              </div>
              {row.text ? <p className="bootcamp-my-reviews__text">{row.text}</p> : null}
              <p className="bootcamp-my-reviews__note">
                {status ? status.note : `قيّمت هذا المعسكر بـ${formatArNumber(row.overallRating)} من ٥ ولم تكتب رأياً للنشر بعد.`}
                {row.status === 'APPROVED' && row.text ? <> <Link to={`/bootcamps/${row.courseSlug}#bootcamp-reviews-title`}>شاهده في الصفحة</Link></> : null}
              </p>
              <div className="bootcamp-my-reviews__actions">
                <Button variant={row.text ? 'secondary' : 'primary'} size="sm" disabled={busy} onClick={() => open(row)}>{row.text ? 'تعديل الرأي' : 'اكتب رأيك'}</Button>
                {row.text ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void withdraw(row)}>سحب الرأي</Button> : null}
              </div>
              {withdrawError?.enrollmentId === row.enrollmentId ? <p className="bootcamp-feedback__error" role="alert">{withdrawError.message}</p> : null}
            </li>
          )
        })}
      </ul>

      <Modal open={editing !== null} title={editing?.text ? 'تعديل رأيك' : 'اكتب رأيك في المعسكر'} onClose={() => { if (!lock.current) setEditing(null) }}>
        {editing ? (
          <form className="bootcamp-feedback" onSubmit={save} noValidate aria-busy={busy}>
            <div className="bootcamp-feedback__question bootcamp-feedback__question--public">
              <label className="bootcamp-feedback__legend" htmlFor={`${id}-text`}>تجربتك في {editing.courseTitle}</label>
              <p className="bootcamp-feedback__hint">يُنشر هذا النص في صفحة المعسكر مع اسمك الأول وتقييمك ({formatArNumber(editing.overallRating)} من ٥) بعد مراجعة فريق إترا.</p>
              <textarea
                id={`${id}-text`}
                rows={5}
                maxLength={BOOTCAMP_REVIEW_MAX_LENGTH}
                value={text}
                disabled={busy}
                placeholder="ما الذي تعلّمته؟ وما الذي تغيّر عندك بعد المعسكر؟"
                aria-invalid={errors.text ? true : undefined}
                aria-describedby={errors.text ? `${id}-text-error` : undefined}
                onChange={(event) => { setText(event.target.value); setErrors((current) => ({ ...current, text: undefined, form: undefined })) }}
              />
              <span className={`bootcamp-feedback__counter${text.length > BOOTCAMP_REVIEW_MAX_LENGTH * 0.9 ? ' is-near' : ''}`} aria-hidden="true">{formatArNumber(text.length)} / {formatArNumber(BOOTCAMP_REVIEW_MAX_LENGTH)}</span>
              {errors.text ? <p id={`${id}-text-error`} className="bootcamp-feedback__error" role="alert">{errors.text}</p> : null}
              <label className="bootcamp-feedback__consent">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? `${id}-consent-error` : undefined}
                  onChange={(event) => { setConsent(event.target.checked); setErrors((current) => ({ ...current, consent: undefined, form: undefined })) }}
                />
                <span>أوافق على نشر هذا الرأي في صفحة المعسكر باسمي الأول وتقييمي. أستطيع تعديله أو سحبه في أي وقت.</span>
              </label>
              {errors.consent ? <p id={`${id}-consent-error`} className="bootcamp-feedback__error" role="alert">{errors.consent}</p> : null}
            </div>
            {errors.form ? <p className="bootcamp-feedback__error bootcamp-feedback__error--form" role="alert">{errors.form}</p> : null}
            <div className="bootcamp-feedback__actions">
              <Button type="submit" variant="primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'إرسال للمراجعة'}</Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </section>
  )
}
