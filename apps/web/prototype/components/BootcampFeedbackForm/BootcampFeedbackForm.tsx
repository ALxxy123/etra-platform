import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { bootcampFeedbackSchema } from '@etra/validators'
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

const LIMITS = { issuesDetails: 1000, improvementSuggestions: 2000, etraSuggestions: 2000 } as const

type Draft = {
  rating: number
  hadIssues: boolean | null
  issuesDetails: string
  improvementSuggestions: string
  skillsImpact: SkillsImpact | null
  etraSuggestions: string
}

const EMPTY_DRAFT: Draft = { rating: 0, hadIssues: null, issuesDetails: '', improvementSuggestions: '', skillsImpact: null, etraSuggestions: '' }

/**
 * مسودّة الإجابات في `sessionStorage` لكل تسجيل.
 *
 * النافذة تُغلق بالنقر خارجها أو بـEsc، وخمس إجابات مكتوبة تضيع بنقرة طائشة.
 * المسودّة تعيدها عند الفتح من جديد، وتُمسح بعد الإرسال. والتخزين قد يكون
 * محجوباً (تصفّح خاص) فكل قراءة وكتابة في `try` — المسودّة راحةٌ لا شرط.
 */
export const draftKey = (enrollmentId: string) => `etra-bootcamp-feedback:${enrollmentId}`

export function readDraft(enrollmentId: string): Draft {
  try {
    const raw = sessionStorage.getItem(draftKey(enrollmentId))
    if (!raw) return EMPTY_DRAFT
    const value = JSON.parse(raw) as Partial<Draft>
    return {
      rating: typeof value.rating === 'number' && value.rating >= 1 && value.rating <= 5 ? Math.round(value.rating) : 0,
      hadIssues: typeof value.hadIssues === 'boolean' ? value.hadIssues : null,
      issuesDetails: typeof value.issuesDetails === 'string' ? value.issuesDetails : '',
      improvementSuggestions: typeof value.improvementSuggestions === 'string' ? value.improvementSuggestions : '',
      skillsImpact: SKILLS_OPTIONS.some((option) => option.value === value.skillsImpact) ? (value.skillsImpact as SkillsImpact) : null,
      etraSuggestions: typeof value.etraSuggestions === 'string' ? value.etraSuggestions : '',
    }
  } catch {
    return EMPTY_DRAFT
  }
}

function writeDraft(enrollmentId: string, draft: Draft) {
  try {
    const empty = !draft.rating && draft.hadIssues === null && !draft.skillsImpact && !draft.issuesDetails && !draft.improvementSuggestions && !draft.etraSuggestions
    if (empty) sessionStorage.removeItem(draftKey(enrollmentId))
    else sessionStorage.setItem(draftKey(enrollmentId), JSON.stringify(draft))
  } catch {
    // التخزين محجوب: النموذج يعمل بلا مسودّة.
  }
}

type Errors = Partial<Record<'overallRating' | 'hadIssues' | 'issuesDetails' | 'skillsImpact' | 'improvementSuggestions' | 'etraSuggestions' | 'form', string>>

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
  const [initial] = useState(() => readDraft(enrollmentId))
  const [rating, setRating] = useState(initial.rating)
  const [hovered, setHovered] = useState(0)
  const [hadIssues, setHadIssues] = useState<boolean | null>(initial.hadIssues)
  const [issuesDetails, setIssuesDetails] = useState(initial.issuesDetails)
  const [improvementSuggestions, setImprovementSuggestions] = useState(initial.improvementSuggestions)
  const [skillsImpact, setSkillsImpact] = useState<SkillsImpact | null>(initial.skillsImpact)
  const [etraSuggestions, setEtraSuggestions] = useState(initial.etraSuggestions)
  const restored = initial !== EMPTY_DRAFT
  const submitted = useRef(false)

  useEffect(() => {
    if (submitted.current) return
    writeDraft(enrollmentId, { rating, hadIssues, issuesDetails, improvementSuggestions, skillsImpact, etraSuggestions })
  }, [enrollmentId, rating, hadIssues, issuesDetails, improvementSuggestions, skillsImpact, etraSuggestions])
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
      submitted.current = true
      try { sessionStorage.removeItem(draftKey(enrollmentId)) } catch { /* التخزين محجوب */ }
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
        {restored ? <span className="bootcamp-feedback__restored" role="status">أعدنا إجاباتك السابقة — أكمل من حيث توقفت.</span> : null}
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

      {errors.form ? <p className="bootcamp-feedback__error bootcamp-feedback__error--form" role="alert">{errors.form}</p> : null}
      <div className="bootcamp-feedback__actions">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'إرسال والمتابعة لاستلام الشهادة'}</Button>
        <p className="bootcamp-feedback__privacy">إجاباتك تصل لفريق إترا لتحسين المعسكرات، ولا تؤثر على شهادتك.</p>
      </div>
    </form>
  )
}
