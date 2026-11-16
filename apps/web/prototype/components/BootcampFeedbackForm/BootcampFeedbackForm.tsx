import { useId, useRef, useState, type FormEvent } from 'react'
import { BOOTCAMP_REVIEW_MAX_LENGTH, bootcampFeedbackSchema } from '@etra/validators'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'
import { formatArNumber } from '../../lib/formatAr'
import { Button } from '../Button/Button'
import './BootcampFeedbackForm.css'

type SkillsImpact = 'FULLY' | 'PARTIALLY' | 'NOT_REALLY'

export const RATING_LABELS = ['', 'ضعيفة', 'مقبولة', 'جيدة', 'جيدة جداً', 'ممتازة'] as const

export const SKILLS_OPTIONS: { value: SkillsImpact; label: string }[] = [
  { value: 'FULLY', label: 'نعم، تماماً' },
  { value: 'PARTIALLY', label: 'إلى حدٍّ ما' },
  { value: 'NOT_REALLY', label: 'لا' },
]

const LIMITS = { issuesDetails: 1000, improvementSuggestions: 2000, etraSuggestions: 2000, publicReview: BOOTCAMP_REVIEW_MAX_LENGTH } as const

type Errors = Partial<Record<'overallRating' | 'hadIssues' | 'issuesDetails' | 'skillsImpact' | 'improvementSuggestions' | 'etraSuggestions' | 'publicReview' | 'publishConsent' | 'form', string>>

export type BootcampFeedbackFormProps = {
  enrollmentId: string
  courseTitle: string
  onSubmitted: () => void
  /** يُبلغ النافذة الحاوية أن الإرسال جارٍ، فلا تُغلق في منتصفه. */
  onBusyChange?: (busy: boolean) => void
}

/**
 * استبيان ختام المعسكر — الخطوة الأولى قبل تأكيد الاسم واستلام الشهادة.
 *
 * كل سؤال اختياري الشكل `fieldset` بأزرار راديو حقيقية: لوحة المفاتيح
 * والقارئ الصوتي يتعاملان معها بلا كود إضافي، والنجوم مجرّد مظهر لها.
 * التحقق نفسه مخطط الخادم (`bootcampFeedbackSchema`)، فلا تختلف رسالة
 * المتصفح عن رفض الخادم.
 */
export function BootcampFeedbackForm({ enrollmentId, courseTitle, onSubmitted, onBusyChange }: BootcampFeedbackFormProps) {
  const id = useId()
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [hadIssues, setHadIssues] = useState<boolean | null>(null)
  const [issuesDetails, setIssuesDetails] = useState('')
  const [improvementSuggestions, setImprovementSuggestions] = useState('')
  const [skillsImpact, setSkillsImpact] = useState<SkillsImpact | null>(null)
  const [etraSuggestions, setEtraSuggestions] = useState('')
  const [publicReview, setPublicReview] = useState('')
  const [publishConsent, setPublishConsent] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)

  const clear = (key: keyof Errors) => setErrors((current) => (current[key] || current.form ? { ...current, [key]: undefined, form: undefined } : current))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current) return
    const parsed = bootcampFeedbackSchema.safeParse({
      enrollmentId,
      overallRating: rating,
      hadIssues: hadIssues ?? undefined,
      issuesDetails,
      improvementSuggestions,
      skillsImpact: skillsImpact ?? undefined,
      etraSuggestions,
      publicReview,
      publishConsent,
    })
    if (!parsed.success) {
      const next: Errors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Errors
        if (key && !next[key]) next[key] = issue.message
      }
      if (!rating) next.overallRating = 'اختر تقييماً من ١ إلى ٥ نجوم'
      if (hadIssues === null) next.hadIssues = 'أجب عن سؤال الصعوبات'
      if (!skillsImpact) next.skillsImpact = 'اختر مدى إسهام المعسكر في مهاراتك'
      setErrors(next)
      // ينقل التركيز إلى أول سؤال ناقص: الرسالة وحدها قد تكون خارج الشاشة.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    lock.current = true
    setBusy(true)
    onBusyChange?.(true)
    setErrors({})
    try {
      await backendPost('/certificates/feedback', parsed.data)
      onSubmitted()
    } catch (error) {
      setErrors({ form: backendErrorMessage(error, 'تعذّر إرسال الاستبيان. تحقق من اتصالك وحاول مرة أخرى.') })
    } finally {
      lock.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  const shown = hovered || rating
  const counter = (value: string, max: number) => (
    <span className={`bootcamp-feedback__counter${value.length > max * 0.9 ? ' is-near' : ''}`} aria-hidden="true">
      {formatArNumber(value.length)} / {formatArNumber(max)}
    </span>
  )

  return (
    <form ref={formRef} className="bootcamp-feedback" onSubmit={submit} noValidate aria-busy={busy}>
      <header className="bootcamp-feedback__intro">
        <span className="bootcamp-feedback__step">الخطوة ١ من ٢</span>
        <p>
          مبروك إتمام <strong>{courseTitle}</strong>! رأيك يساعدنا نطوّر المعسكر للدفعات القادمة — دقيقة واحدة وتنتقل لاستلام شهادتك.
        </p>
      </header>

      <fieldset className="bootcamp-feedback__question" aria-describedby={errors.overallRating ? `${id}-rating-error` : undefined}>
        <legend><span className="bootcamp-feedback__number">١</span>بشكل عام، كيف تقيّم تجربتك التعليمية والعملية معنا في المعسكر؟</legend>
        <div className="bootcamp-feedback__stars" onMouseLeave={() => setHovered(0)}>
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className={`bootcamp-feedback__star${value <= shown ? ' is-on' : ''}`} onMouseEnter={() => setHovered(value)}>
              <input
                type="radio"
                name={`${id}-rating`}
                value={value}
                checked={rating === value}
                disabled={busy}
                aria-invalid={errors.overallRating && value === 1 ? true : undefined}
                onChange={() => { setRating(value); clear('overallRating') }}
              />
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z" />
              </svg>
              <span className="visually-hidden">{formatArNumber(value)} من ٥ — {RATING_LABELS[value]}</span>
            </label>
          ))}
          <span className="bootcamp-feedback__rating-label" aria-live="polite">{shown ? RATING_LABELS[shown] : 'اختر من ١ إلى ٥'}</span>
        </div>
        {errors.overallRating ? <p id={`${id}-rating-error`} className="bootcamp-feedback__error" role="alert">{errors.overallRating}</p> : null}
      </fieldset>

      <fieldset className="bootcamp-feedback__question" aria-describedby={errors.hadIssues ? `${id}-issues-error` : undefined}>
        <legend><span className="bootcamp-feedback__number">٢</span>هل واجهتك أي صعوبات أو مشاكل تقنية (في المنصة، أو المحتوى، أو التطبيق) أثناء فترة المعسكر؟</legend>
        <div className="bootcamp-feedback__choices bootcamp-feedback__choices--pair">
          {([[true, 'نعم'], [false, 'لا']] as const).map(([value, label], index) => (
            <label key={label} className={`bootcamp-feedback__choice${hadIssues === value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={`${id}-issues`}
                checked={hadIssues === value}
                disabled={busy}
                aria-invalid={errors.hadIssues && index === 0 ? true : undefined}
                onChange={() => { setHadIssues(value); clear('hadIssues'); clear('issuesDetails') }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {errors.hadIssues ? <p id={`${id}-issues-error`} className="bootcamp-feedback__error" role="alert">{errors.hadIssues}</p> : null}
        {hadIssues ? (
          <div className="bootcamp-feedback__field">
            <label htmlFor={`${id}-issues-details`}>نرجو توضيحها باختصار</label>
            <textarea
              id={`${id}-issues-details`}
              rows={3}
              maxLength={LIMITS.issuesDetails}
              value={issuesDetails}
              disabled={busy}
              placeholder="مثال: انقطع البث في الجلسة الثالثة، أو لم يعمل المختبر على الجوال"
              aria-invalid={errors.issuesDetails ? true : undefined}
              aria-describedby={errors.issuesDetails ? `${id}-details-error` : undefined}
              onChange={(event) => { setIssuesDetails(event.target.value); clear('issuesDetails') }}
            />
            {counter(issuesDetails, LIMITS.issuesDetails)}
            {errors.issuesDetails ? <p id={`${id}-details-error`} className="bootcamp-feedback__error" role="alert">{errors.issuesDetails}</p> : null}
          </div>
        ) : null}
      </fieldset>

      <div className="bootcamp-feedback__question">
        <label className="bootcamp-feedback__legend" htmlFor={`${id}-improve`}><span className="bootcamp-feedback__number">٣</span>ما هي أبرز اقتراحاتك لتطوير المعسكر وتحسين تجربة الدفعات القادمة؟ <span className="bootcamp-feedback__optional">(اختياري)</span></label>
        <textarea
          id={`${id}-improve`}
          rows={3}
          maxLength={LIMITS.improvementSuggestions}
          value={improvementSuggestions}
          disabled={busy}
          placeholder="اكتب اقتراحك هنا…"
          aria-invalid={errors.improvementSuggestions ? true : undefined}
          onChange={(event) => { setImprovementSuggestions(event.target.value); clear('improvementSuggestions') }}
        />
        {counter(improvementSuggestions, LIMITS.improvementSuggestions)}
        {errors.improvementSuggestions ? <p className="bootcamp-feedback__error" role="alert">{errors.improvementSuggestions}</p> : null}
      </div>

      <fieldset className="bootcamp-feedback__question" aria-describedby={errors.skillsImpact ? `${id}-skills-error` : undefined}>
        <legend><span className="bootcamp-feedback__number">٤</span>هل تشعر أن المعسكر ساهم في بناء مهاراتك العملية وتمكينك بشكل حقيقي؟</legend>
        <div className="bootcamp-feedback__choices">
          {SKILLS_OPTIONS.map((option, index) => (
            <label key={option.value} className={`bootcamp-feedback__choice${skillsImpact === option.value ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name={`${id}-skills`}
                value={option.value}
                checked={skillsImpact === option.value}
                disabled={busy}
                aria-invalid={errors.skillsImpact && index === 0 ? true : undefined}
                onChange={() => { setSkillsImpact(option.value); clear('skillsImpact') }}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {errors.skillsImpact ? <p id={`${id}-skills-error`} className="bootcamp-feedback__error" role="alert">{errors.skillsImpact}</p> : null}
      </fieldset>

      <div className="bootcamp-feedback__question">
        <label className="bootcamp-feedback__legend" htmlFor={`${id}-etra`}><span className="bootcamp-feedback__number">٥</span>هل عندك أي اقتراحات لإترا؟ <span className="bootcamp-feedback__optional">(اختياري)</span></label>
        <textarea
          id={`${id}-etra`}
          rows={3}
          maxLength={LIMITS.etraSuggestions}
          value={etraSuggestions}
          disabled={busy}
          placeholder="فكرة، ميزة تتمناها، أو ملاحظة عامة عن المنصة"
          aria-invalid={errors.etraSuggestions ? true : undefined}
          onChange={(event) => { setEtraSuggestions(event.target.value); clear('etraSuggestions') }}
        />
        {counter(etraSuggestions, LIMITS.etraSuggestions)}
        {errors.etraSuggestions ? <p className="bootcamp-feedback__error" role="alert">{errors.etraSuggestions}</p> : null}
      </div>

      {/*
        السؤال الوحيد الذي يُنشر: مفصول بصرياً عمّا قبله، وموافقته خانة صريحة
        لا تُعلَّم مسبقاً. تركه فارغاً لا يؤخّر الشهادة.
      */}
      <div className="bootcamp-feedback__question bootcamp-feedback__question--public">
        <label className="bootcamp-feedback__legend" htmlFor={`${id}-review`}><span className="bootcamp-feedback__number">٦</span>شارك تجربتك مع من يفكّر في الانضمام للمعسكر <span className="bootcamp-feedback__optional">(اختياري)</span></label>
        <p className="bootcamp-feedback__hint">بخلاف إجاباتك السابقة، هذا النص يُنشر في صفحة المعسكر مع اسمك الأول وتقييمك بالنجوم بعد مراجعة فريق إترا.</p>
        <textarea
          id={`${id}-review`}
          rows={4}
          maxLength={LIMITS.publicReview}
          value={publicReview}
          disabled={busy}
          placeholder="ما الذي تعلّمته؟ وما الذي تغيّر عندك بعد المعسكر؟"
          aria-invalid={errors.publicReview ? true : undefined}
          aria-describedby={errors.publicReview ? `${id}-review-error` : undefined}
          onChange={(event) => { setPublicReview(event.target.value); clear('publicReview') }}
        />
        {counter(publicReview, LIMITS.publicReview)}
        {errors.publicReview ? <p id={`${id}-review-error`} className="bootcamp-feedback__error" role="alert">{errors.publicReview}</p> : null}
        {publicReview.trim() ? (
          <label className="bootcamp-feedback__consent">
            <input
              type="checkbox"
              checked={publishConsent}
              disabled={busy}
              aria-invalid={errors.publishConsent ? true : undefined}
              aria-describedby={errors.publishConsent ? `${id}-consent-error` : undefined}
              onChange={(event) => { setPublishConsent(event.target.checked); clear('publishConsent') }}
            />
            <span>أوافق على نشر هذا الرأي في صفحة المعسكر باسمي الأول وتقييمي. أستطيع تعديله أو سحبه في أي وقت من صفحة شهاداتي.</span>
          </label>
        ) : null}
        {errors.publishConsent ? <p id={`${id}-consent-error`} className="bootcamp-feedback__error" role="alert">{errors.publishConsent}</p> : null}
      </div>

      {errors.form ? <p className="bootcamp-feedback__error bootcamp-feedback__error--form" role="alert">{errors.form}</p> : null}
      <div className="bootcamp-feedback__actions">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'إرسال والمتابعة لاستلام الشهادة'}</Button>
        <p className="bootcamp-feedback__privacy">إجاباتك عن الأسئلة ١–٥ تصل لفريق إترا وحده لتحسين المعسكرات، ولا تؤثر على شهادتك. متوسط التقييم يظهر في صفحة المعسكر رقماً مجمّعاً بلا أسماء، ولا يُنشر باسمك إلا ما كتبته في السؤال ٦ بموافقتك.</p>
      </div>
    </form>
  )
}
