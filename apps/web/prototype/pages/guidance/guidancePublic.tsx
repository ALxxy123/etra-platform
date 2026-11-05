import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { GUIDANCE_BACKGROUNDS, GUIDANCE_BACKGROUND_LABELS, type GuidanceBackground } from '@etra/validators'
import { Button } from '../../components/Button/Button'
import { Container } from '../../components/Container/Container'
import { InputField, TextAreaField } from '../../components/InputField/InputField'
import {
  BackendError,
  backendErrorMessage,
  backendGet,
  backendPost,
  backendPut,
  ensureSessionRestored,
} from '../../lib/backendClient'
import { isEtraSessionAuthed, readEtraRole } from '../../lib/cartStorage'
import {
  CONFIDENCE_LABEL,
  EMPTY_INTAKE,
  WEEKLY_HOURS_OPTIONS,
  durationLabel,
  intakePayload,
  loginPath,
  progressPercent,
  skillStatusText,
  unansweredCount,
  unmeasuredIfCompleted,
  type AssessmentResultView,
  type AssessmentView,
  type IntakeForm,
  type PublishedTrackOutline,
} from '../../lib/guidanceAssessment'
import {
  cancellationNote,
  eligibilityText,
  groupSlotsByDay,
  riyadhDayLabel,
  riyadhTimeLabel,
  type IntroOverview,
} from '../../lib/guidanceIntro'
import { useBackendResource } from '../../lib/useBackendResource'
import './guidance-public.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * رحلة «إرشاد إترا» قبل الشراء (§05، §06): التعريف ← البداية ← التقييم ← التقرير
 * المجاني. الإرشاد منتج مستقل عن المعسكرات. حين يكون مطفأً يردّ الخادم 404
 * فتعرض الصفحات «غير متاح حالياً» ولا شيء غيره.
 */

export type SessionState = 'checking' | 'out' | 'not-student' | 'in'

/** الجلسة قد تكون حيّة في كعكة التحديث وإن مات التبويب — تُستعاد قبل الحكم. */
export function useStudentSession(): SessionState {
  const [state, setState] = useState<SessionState>(() =>
    isEtraSessionAuthed() ? (readEtraRole() === 'student' ? 'in' : 'not-student') : 'checking',
  )
  useEffect(() => {
    if (state !== 'checking') return
    let alive = true
    ensureSessionRestored().then((ok) => {
      if (!alive) return
      setState(!ok ? 'out' : readEtraRole() === 'student' ? 'in' : 'not-student')
    })
    return () => {
      alive = false
    }
  }, [state])
  return state
}

export function Unavailable() {
  return (
    <section className="guidance-hero" role="status">
      <p className="guidance-index">إرشاد إترا</p>
      <h1>غير متاح حالياً</h1>
      <p>نعمل على إطلاق «إرشاد إترا» قريباً. تابعنا لتعرف موعد الإطلاق.</p>
      <div className="guidance-hero__actions">
        <Button variant="secondary" to="/">العودة للرئيسية</Button>
      </div>
    </section>
  )
}

export function SessionGate({ state, next, children }: { state: SessionState; next: string; children: React.ReactNode }) {
  if (state === 'checking') return <p className="guidance-note" role="status">جارٍ التحقق من الجلسة…</p>
  if (state === 'out') {
    return (
      <section className="guidance-section">
        <h2>سجّل الدخول لتبدأ</h2>
        <p>التقييم يُحفظ في حسابك فتكمله متى شئت، والتقرير المجاني خاص بك وحدك.</p>
        <div className="guidance-hero__actions">
          <Button variant="primary" to={loginPath(next)}>تسجيل الدخول</Button>
          <Button variant="ghost" to={`/register?next=${encodeURIComponent(next)}`}>إنشاء حساب</Button>
        </div>
      </section>
    )
  }
  if (state === 'not-student') {
    return <p className="guidance-note" role="status">التقييم متاح لحسابات الطلاب. سجّل الدخول بحساب طالب لتجربته.</p>
  }
  return <>{children}</>
}

// ─────────────────────────────── التعريف ───────────────────────────────

export function GuidanceLandingPage() {
  const tracks = useBackendResource<PublishedTrackOutline[]>({
    path: '/guidance/tracks',
    auth: false,
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل المسارات.',
  })
  const unavailable = tracks.status === 'error' && tracks.errorStatus === 404

  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame">
        {unavailable ? (
          <Unavailable />
        ) : (
          <>
            <header className="guidance-hero">
              <p className="guidance-index">إرشاد إترا</p>
              <h1>من تشخيص مهاراتك إلى إنجاز عملي يمكن تقييمه وإثباته</h1>
              <p>
                نحدّد أين تقف الآن، وما الفجوة بينك وبين هدفك، وما العمل الذي تنجزه لتثبت تقدّمك — بخطة
                مبنية على مهاراتك ومرشد يراجع أعمالك.
              </p>
              <div className="guidance-hero__actions">
                <Button variant="primary" to="/guidance/start">ابدأ التقييم المجاني</Button>
                <Button variant="ghost" to="/guidance/plans">الباقات والأسعار</Button>
              </div>
            </header>

            <section className="guidance-section" aria-labelledby="how">
              <h2 id="how">كيف تعمل الرحلة</h2>
              <ol className="guidance-steps">
                <li><strong>تقييم ذكي</strong><span>هدفك ووقتك وأسئلة معرفة وسيناريوهات قرار. يُحفظ تقدّمك وتكمل متى شئت.</span></li>
                <li><strong>تقرير مجاني</strong><span>المسار والمستوى المقترحان، ونقاط قوتك وفجواتك، ونطاق المدة. ما لم يُقس يظهر «غير مقاس».</span></li>
                <li><strong>خطة ومرشد</strong><span>بعد الاشتراك يراجع مرشد التقرير في جلسة تشخيص ويعتمد خطتك.</span></li>
                <li><strong>إنجاز يُقيَّم</strong><span>مراحل وتحديات ومشروع تُراجَع بمعايير معلنة، وتقرير مهارات قبل وبعد.</span></li>
              </ol>
            </section>

            <section className="guidance-section" aria-labelledby="tracks">
              <h2 id="tracks">المسارات المتاحة</h2>
              {tracks.status === 'loading' ? <p className="guidance-note">جارٍ التحميل…</p> : null}
              {tracks.status === 'error' && !unavailable ? <p className="guidance-alert" role="alert">{tracks.error}</p> : null}
              <div className="guidance-tracks">
                {tracks.data.map((track) => (
                  <article className="guidance-track" key={track.slug}>
                    <h3>{track.title}</h3>
                    {track.summary ? <p>{track.summary}</p> : null}
                    <ul className="guidance-chips" aria-label="المهارات">
                      {track.skills.map((skill) => <li key={skill.slug}>{skill.name}</li>)}
                    </ul>
                    <p>المستويات: {track.levels.length.toLocaleString('ar-SA')} · المراحل العملية: {track.milestones.length.toLocaleString('ar-SA')}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="guidance-section">
              <p className="guidance-note">
                التقرير المجاني توصية مبدئية لا حكم نهائي: يراجعه المرشد في التشخيص بعد الاشتراك. ولا يتضمّن الإرشاد
                ضمان وظيفة أو ترقية أو إتقان مجال كامل خلال مدة ثابتة.
              </p>
            </section>
          </>
        )}
      </Container>
    </div>
  )
}

// ─────────────────────────────── البداية ───────────────────────────────

export function GuidanceStartPage() {
  const session = useStudentSession()
  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame guidance-page__frame--narrow">
        <header className="guidance-hero">
          <p className="guidance-index">إرشاد إترا · التقييم المجاني</p>
          <h1>لنعرف أين تقف</h1>
          <p>دقائق قليلة. كل إجابة تُحفظ فوراً، وتستطيع الخروج والعودة لتكمل من حيث توقّفت.</p>
        </header>
        <SessionGate state={session} next="/guidance/start">
          <StartForm />
        </SessionGate>
      </Container>
    </div>
  )
}

function StartForm() {
  const navigate = useNavigate()
  const [form, setForm] = useState<IntakeForm>(EMPTY_INTAKE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = useBackendResource<AssessmentView | null>({
    path: '/guidance/assessment-attempts/current',
    initial: null,
    isEmpty: () => false,
    errorMessage: 'تعذّر التحقق من تقييم جارٍ.',
  })
  const tracks = useBackendResource<PublishedTrackOutline[]>({
    path: '/guidance/tracks',
    auth: false,
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل المسارات.',
  })

  if (current.status === 'error' && current.errorStatus === 404) return <Unavailable />

  async function start() {
    const payload = intakePayload(form)
    if (!payload.ok) {
      setError(payload.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const attempt = await backendPost<AssessmentView>('/guidance/assessment-attempts', payload.body)
      navigate(`/guidance/assessment/${attempt.id}`)
    } catch (err) {
      if (err instanceof BackendError && err.status === 409) current.retry()
      setError(backendErrorMessage(err, 'تعذّر بدء التقييم.'))
    } finally {
      setBusy(false)
    }
  }

  const resume = current.data
  return (
    <div className="guidance-form">
      {resume ? (
        <section className="guidance-section" aria-labelledby="resume">
          <h2 id="resume">لديك تقييم لم يكتمل</h2>
          <p>
            أجبت عن {resume.progress.answered.toLocaleString('ar-SA')} من {resume.progress.total.toLocaleString('ar-SA')} في
            المرحلة الحالية{resume.track ? ` — مسار ${resume.track.title}` : ''}.
          </p>
          <div className="guidance-hero__actions">
            <Button variant="primary" to={`/guidance/assessment/${resume.id}`}>أكمل من حيث توقّفت</Button>
          </div>
        </section>
      ) : null}

      {!resume && current.status !== 'loading' ? (
        <>
          <TextAreaField
            id="guidance-goal"
            label="ما هدفك؟"
            hint="مثال: أريد أن أعمل مطوّر خوادم خلال سنة، أو أن أحلّل بيانات عملي بنفسي."
            value={form.goal}
            onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
          />
          <fieldset>
            <legend>ما الذي يصفك الآن؟</legend>
            <div className="guidance-choices">
              {GUIDANCE_BACKGROUNDS.map((value) => (
                <label className="guidance-choice" key={value}>
                  <input
                    type="radio"
                    name="background"
                    value={value}
                    checked={form.background === value}
                    onChange={() => setForm((f) => ({ ...f, background: value as GuidanceBackground }))}
                  />
                  {GUIDANCE_BACKGROUND_LABELS[value]}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>كم ساعة تستطيع تخصيصها أسبوعياً؟</legend>
            <div className="guidance-choices">
              {WEEKLY_HOURS_OPTIONS.map((option) => (
                <label className="guidance-choice" key={option.value}>
                  <input
                    type="radio"
                    name="weeklyHours"
                    checked={form.weeklyHours === option.value}
                    onChange={() => setForm((f) => ({ ...f, weeklyHours: option.value }))}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <InputField
            id="guidance-role"
            label="الدور الذي تستهدفه (اختياري)"
            value={form.targetRole}
            placeholder="مطوّر Backend، محلّل بيانات…"
            onChange={(e) => setForm((f) => ({ ...f, targetRole: e.target.value }))}
          />
          <fieldset>
            <legend>أي مسار يهمّك؟</legend>
            <div className="guidance-choices">
              {tracks.data.map((track) => (
                <label className="guidance-choice" key={track.slug}>
                  <input
                    type="radio"
                    name="track"
                    checked={form.trackSlug === track.slug}
                    onChange={() => setForm((f) => ({ ...f, trackSlug: track.slug }))}
                  />
                  <span>
                    {track.title}
                    {track.summary ? <small>{track.summary}</small> : null}
                  </span>
                </label>
              ))}
              <label className="guidance-choice">
                <input
                  type="radio"
                  name="track"
                  checked={form.trackSlug === ''}
                  onChange={() => setForm((f) => ({ ...f, trackSlug: '' }))}
                />
                <span>
                  لا أعرف بعد
                  <small>نبدأ بأسئلة قصيرة عن اهتماماتك ونقترح مساراً تستطيع تغييره.</small>
                </span>
              </label>
            </div>
          </fieldset>
          {error ? <p className="guidance-alert" role="alert">{error}</p> : null}
          <div className="guidance-hero__actions">
            <Button variant="primary" disabled={busy} onClick={start}>
              {busy ? 'جارٍ التجهيز…' : 'ابدأ التقييم'}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}

// ─────────────────────────────── التقييم ───────────────────────────────

export function GuidanceAssessmentPage() {
  const { attemptId = '' } = useParams()
  const session = useStudentSession()
  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame guidance-page__frame--narrow">
        <SessionGate state={session} next={`/guidance/assessment/${attemptId}`}>
          <AssessmentRunner attemptId={attemptId} />
        </SessionGate>
      </Container>
    </div>
  )
}

function AssessmentRunner({ attemptId }: { attemptId: string }) {
  const navigate = useNavigate()
  const [view, setView] = useState<AssessmentView | null>(null)
  const [index, setIndex] = useState(0)
  const [loadError, setLoadError] = useState<{ status: number | null; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function adopt(next: AssessmentView, keepIndex?: number) {
    setView(next)
    setIndex(keepIndex ?? Math.min(next.resumeIndex, next.questions.length))
  }

  useEffect(() => {
    let alive = true
    backendGet<AssessmentView>(`/guidance/assessment-attempts/${attemptId}`)
      .then((next) => {
        if (!alive) return
        if (next.status === 'COMPLETED') navigate(`/guidance/result/${attemptId}`, { replace: true })
        else adopt(next)
      })
      .catch((err) => {
        if (alive) setLoadError({ status: err instanceof BackendError ? err.status : null, message: backendErrorMessage(err, 'تعذّر تحميل التقييم.') })
      })
    return () => {
      alive = false
    }
  }, [attemptId, navigate])

  if (loadError) {
    return loadError.status === 404 ? (
      <section className="guidance-section" role="status">
        <h2>التقييم غير موجود</h2>
        <p>ربما انتهى أو أن الرابط غير صحيح.</p>
        <div><Button variant="primary" to="/guidance/start">ابدأ من جديد</Button></div>
      </section>
    ) : (
      <p className="guidance-alert" role="alert">{loadError.message}</p>
    )
  }
  if (!view) return <p className="guidance-note" role="status">جارٍ تحميل التقييم…</p>
  if (view.status !== 'IN_PROGRESS') {
    return (
      <section className="guidance-section" role="status">
        <h2>هذا التقييم لم يعد جارياً</h2>
        <div><Button variant="primary" to="/guidance/start">ابدأ تقييماً جديداً</Button></div>
      </section>
    )
  }

  const question = view.questions[index]
  const selected = question ? view.answers[question.id] : undefined

  /**
   * اختيار متفائل: يظهر فوراً ثم يُحفظ. الزرّ مربوط بإجابة الخادم، فبلا هذا
   * يرتدّ الاختيار لحظة الضغط حتى يصل الردّ — يرى الطالب اختياره يختفي ويعود.
   * فشل الحفظ يعيد الإجابة السابقة ويقول ذلك صراحة.
   */
  async function choose(optionKey: string) {
    if (!question || !view) return
    const previous = view.answers
    setView({ ...view, answers: { ...view.answers, [question.id]: optionKey } })
    setSaving(true)
    setError(null)
    try {
      const next = await backendPut<AssessmentView>(`/guidance/assessment-attempts/${view.id}/answers`, {
        questionId: question.id,
        optionKey,
      })
      adopt(next, index)
    } catch (err) {
      setView({ ...view, answers: previous })
      setError(backendErrorMessage(err, 'تعذّر حفظ الإجابة — حاول مجدداً.'))
    } finally {
      setSaving(false)
    }
  }

  async function chooseTrack(trackSlug: string) {
    if (!view) return
    setSaving(true)
    setError(null)
    try {
      adopt(await backendPost<AssessmentView>(`/guidance/assessment-attempts/${view.id}/choose-track`, { trackSlug }), 0)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر اختيار المسار.'))
    } finally {
      setSaving(false)
    }
  }

  async function complete() {
    if (!view) return
    setSaving(true)
    setError(null)
    try {
      await backendPost(`/guidance/assessment-attempts/${view.id}/complete`, {})
      navigate(`/guidance/result/${view.id}`)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إصدار التقرير.'))
      setSaving(false)
    }
  }

  const stageLabel = view.stage === 'EXPLORATION' ? 'استكشاف الاهتمامات' : `قياس المهارات${view.track ? ` — ${view.track.title}` : ''}`

  return (
    <div className="guidance-quiz">
      <div className="guidance-quiz__meta">
        <span>{stageLabel}</span>
        <span>
          أُجيب {view.progress.answered.toLocaleString('ar-SA')} من {view.progress.total.toLocaleString('ar-SA')}
        </span>
      </div>
      <div className="guidance-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent(view)} aria-label="التقدّم">
        <span style={{ width: `${progressPercent(view)}%` }} />
      </div>

      {question ? (
        <>
          <p className="guidance-quiz__skill">
            سؤال {(index + 1).toLocaleString('ar-SA')} من {view.questions.length.toLocaleString('ar-SA')}
            {question.skillName ? ` · ${question.skillName}` : ''}
          </p>
          {/* التعطيل أثناء الحفظ: نقرتان سريعتان قد يصل ردّاهما بترتيب معكوس. */}
          <fieldset className="guidance-form" disabled={saving}>
            <legend className="guidance-quiz__prompt">{question.prompt}</legend>
            <div className="guidance-quiz__options">
              {question.options.map((option) => (
                <label className="guidance-choice" key={option.key}>
                  <input
                    type="radio"
                    name={`q-${question.id}`}
                    checked={selected === option.key}
                    onChange={() => choose(option.key)}
                  />
                  {option.text}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="guidance-quiz__saving" aria-live="polite">{saving ? 'جارٍ الحفظ…' : selected ? 'حُفظت إجابتك.' : ''}</p>
          {error ? <p className="guidance-alert" role="alert">{error}</p> : null}
          <div className="guidance-quiz__nav">
            <Button variant="ghost" disabled={index === 0} onClick={() => setIndex(index - 1)}>السابق</Button>
            <Button variant="ghost" to="/guidance/start">احفظ وأكمل لاحقاً</Button>
            <Button variant="primary" onClick={() => setIndex(index + 1)}>
              {selected ? 'التالي' : 'تخطَّ'}
            </Button>
          </div>
        </>
      ) : view.stage === 'EXPLORATION' ? (
        <TrackChoice view={view} busy={saving} error={error} onBack={() => setIndex(Math.max(0, view.questions.length - 1))} onChoose={chooseTrack} />
      ) : (
        <section className="guidance-section" aria-labelledby="review">
          <h2 id="review">جاهز لإصدار تقريرك</h2>
          {unansweredCount(view) > 0 ? (
            <p className="guidance-note">
              تخطّيت {unansweredCount(view).toLocaleString('ar-SA')} سؤالاً.
              {unmeasuredIfCompleted(view).length > 0
                ? ` ستظهر هذه المهارات «غير مقاسة» في التقرير: ${unmeasuredIfCompleted(view).join('، ')}.`
                : ''}
            </p>
          ) : (
            <p>أجبت عن كل الأسئلة. التقرير توصية مبدئية يراجعها المرشد بعد الاشتراك.</p>
          )}
          {error ? <p className="guidance-alert" role="alert">{error}</p> : null}
          <div className="guidance-hero__actions">
            <Button variant="primary" disabled={saving} onClick={complete}>{saving ? 'جارٍ الإصدار…' : 'أصدر تقريري'}</Button>
            <Button variant="ghost" onClick={() => setIndex(Math.max(0, view.questions.findIndex((q) => !view.answers[q.id])))}>
              راجع الأسئلة
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}

function TrackChoice({
  view,
  busy,
  error,
  onBack,
  onChoose,
}: {
  view: AssessmentView
  busy: boolean
  error: string | null
  onBack: () => void
  onChoose: (slug: string) => void
}) {
  const tracks = useBackendResource<PublishedTrackOutline[]>({
    path: '/guidance/tracks',
    auth: false,
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل المسارات.',
  })
  const top = view.recommendation[0]?.slug
  const [picked, setPicked] = useState<string>(top ?? '')
  useEffect(() => {
    if (!picked && top) setPicked(top)
  }, [picked, top])

  return (
    <section className="guidance-section" aria-labelledby="choose">
      <h2 id="choose">{top ? 'نقترح عليك هذا المسار' : 'اختر المسار الأقرب لك'}</h2>
      <p>التوصية من إجاباتك وليست حكماً نهائياً — اختر غيرها إن رأيت ذلك.</p>
      <div className="guidance-choices">
        {tracks.data.map((track) => (
          <label className="guidance-choice" key={track.slug}>
            <input type="radio" name="choose-track" checked={picked === track.slug} onChange={() => setPicked(track.slug)} />
            <span>
              {track.title}
              {track.slug === top ? <small>الأقرب لإجاباتك</small> : track.summary ? <small>{track.summary}</small> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? <p className="guidance-alert" role="alert">{error}</p> : null}
      <div className="guidance-hero__actions">
        <Button variant="primary" disabled={busy || !picked} onClick={() => onChoose(picked)}>
          {busy ? 'جارٍ التجهيز…' : 'تابع لقياس مهارات المسار'}
        </Button>
        <Button variant="ghost" onClick={onBack}>راجع إجاباتي</Button>
      </div>
    </section>
  )
}

// ─────────────────────────────── الجلسة التعريفية ───────────────────────────────

export function GuidanceIntroPage() {
  const session = useStudentSession()
  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame guidance-page__frame--narrow">
        <header className="guidance-hero">
          <p className="guidance-index">إرشاد إترا · جلسة تعريفية مجانية</p>
          <h1>ربع ساعة مع مرشد قبل أن تقرّر</h1>
          <p>نناقش هدفك وتقريرك المجاني والباقة الأنسب لك. الجلسة مجانية ولا تُخصم من أي باقة.</p>
        </header>
        <SessionGate state={session} next="/guidance/intro">
          <IntroBooking />
        </SessionGate>
      </Container>
    </div>
  )
}

function IntroBooking() {
  const overview = useBackendResource<IntroOverview | null>({
    path: '/guidance/intro',
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل المواعيد.',
  })
  const [picked, setPicked] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (overview.status === 'error' && overview.errorStatus === 404) return <Unavailable />
  if (overview.status === 'loading' || !overview.data) {
    return overview.status === 'error' ? <p className="guidance-alert" role="alert">{overview.error}</p> : <p className="guidance-note">جارٍ تحميل المواعيد…</p>
  }
  const view = overview.data
  const open = view.bookings.find((b) => b.status === 'BOOKED')
  const blocked = eligibilityText(view.eligibility)

  async function book() {
    if (!picked) return setError('اختر موعداً')
    setBusy(true)
    setError(null)
    try {
      await backendPost('/guidance/intro/bookings', { slotId: picked, reason })
      setNotice('حُجزت جلستك. ستجد رابط الاجتماع هنا وفي إشعاراتك.')
      setPicked('')
      overview.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الحجز.'))
      overview.retry()
    } finally {
      setBusy(false)
    }
  }

  async function cancel(id: string) {
    if (!(await confirmDialog('إلغاء الجلسة؟'))) return
    setBusy(true)
    setError(null)
    try {
      const result = await backendPost<{ late: boolean }>(`/guidance/intro/bookings/${id}/cancel`, {})
      setNotice(result.late ? 'أُلغيت الجلسة إلغاءً متأخراً.' : 'أُلغيت الجلسة. يمكنك حجز موعد آخر.')
      overview.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الإلغاء.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="guidance-form">
      <p className="guidance-note">{view.scope}</p>
      {notice ? <p className="guidance-note" role="status">{notice}</p> : null}
      {error ? <p className="guidance-alert" role="alert">{error}</p> : null}

      {open ? (
        <section className="guidance-section" aria-labelledby="my-intro">
          <h2 id="my-intro">جلستك المحجوزة</h2>
          <dl className="guidance-summary">
            <div><dt>الموعد (توقيت الرياض)</dt><dd>{riyadhDayLabel(open.slot.startAt)} · {riyadhTimeLabel(open.slot.startAt)}</dd></div>
            <div><dt>المرشد</dt><dd>{open.slot.hostName}</dd></div>
            <div><dt>المدة</dt><dd>{view.durationMinutes.toLocaleString('ar-SA')} دقيقة</dd></div>
          </dl>
          {open.slot.meetingUrl ? (
            <p>رابط الاجتماع: <a href={open.slot.meetingUrl} target="_blank" rel="noreferrer noopener" dir="ltr">{open.slot.meetingUrl}</a></p>
          ) : null}
          <p className="guidance-note">{cancellationNote(open, view.cancelHours, view.cooldownDays)}</p>
          <div className="guidance-hero__actions">
            <Button variant="secondary" disabled={busy} onClick={() => cancel(open.id)}>إلغاء الجلسة</Button>
          </div>
        </section>
      ) : blocked ? (
        <p className="guidance-note" role="status">{blocked}</p>
      ) : view.slots.length === 0 ? (
        <p className="guidance-note" role="status">لا مواعيد متاحة حالياً. عُد لاحقاً — يفتح المرشدون مواعيد جديدة باستمرار.</p>
      ) : (
        <>
          {groupSlotsByDay(view.slots).map((group) => (
            <fieldset key={group.day}>
              <legend>{group.label}</legend>
              <div className="guidance-choices">
                {group.slots.map((slot) => (
                  <label className="guidance-choice" key={slot.id}>
                    <input type="radio" name="intro-slot" checked={picked === slot.id} onChange={() => setPicked(slot.id)} />
                    <span>
                      {riyadhTimeLabel(slot.startAt)}
                      <small>مع {slot.hostName}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <TextAreaField
            id="intro-reason"
            label="ما الذي تريد مناقشته؟"
            hint="يقرؤه المرشد قبل الجلسة مع تقريرك المجاني."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <p className="guidance-note">
            الإلغاء مجاني قبل الموعد بـ{view.cancelHours.toLocaleString('ar-SA')} ساعة. الغياب أو الإلغاء المتأخر يمنع الحجز المجاني{' '}
            {view.cooldownDays.toLocaleString('ar-SA')} يوماً.
          </p>
          <div className="guidance-hero__actions">
            <Button variant="primary" disabled={busy || !picked} onClick={book}>{busy ? 'جارٍ الحجز…' : 'احجز الجلسة'}</Button>
          </div>
        </>
      )}
    </div>
  )
}

// ─────────────────────────────── التقرير ───────────────────────────────

export function GuidanceResultPage() {
  const { attemptId = '' } = useParams()
  const session = useStudentSession()
  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame">
        <SessionGate state={session} next={`/guidance/result/${attemptId}`}>
          <Report attemptId={attemptId} />
        </SessionGate>
      </Container>
    </div>
  )
}

function Report({ attemptId }: { attemptId: string }) {
  const result = useBackendResource<AssessmentResultView | null>({
    path: `/guidance/assessment-attempts/${attemptId}/result`,
    initial: null,
    isEmpty: (r) => r === null,
    errorMessage: 'تعذّر تحميل التقرير.',
  })
  if (result.status === 'loading') return <p className="guidance-note" role="status">جارٍ تحميل التقرير…</p>
  if (result.status === 'error' || !result.data) {
    return (
      <section className="guidance-section" role="status">
        <h2>التقرير غير متاح</h2>
        <p>{result.error ?? 'لم يصدر تقرير لهذا التقييم بعد.'}</p>
        <div><Button variant="primary" to="/guidance/start">إلى التقييم</Button></div>
      </section>
    )
  }
  const { brief, skills } = result.data

  return (
    <div className="guidance-report">
      <header className="guidance-hero">
        <p className="guidance-index">تقريرك المجاني · Guidance Brief</p>
        <h1>{brief.track.title}</h1>
        <p>
          {brief.recommendedLevel ? `نقترح أن تبدأ من مستوى «${brief.recommendedLevel.title}». ` : ''}
          هذه قراءة مبدئية من إجاباتك، يراجعها المرشد في جلسة التشخيص بعد الاشتراك.
        </p>
      </header>

      <dl className="guidance-summary">
        <div><dt>المستوى المقترح</dt><dd>{brief.recommendedLevel?.title ?? '—'}</dd></div>
        <div><dt>ثقة القياس</dt><dd>{CONFIDENCE_LABEL[brief.overallConfidence]}</dd></div>
        <div><dt>المهارات المقاسة</dt><dd>{brief.measuredCount.toLocaleString('ar-SA')} من {brief.totalSkills.toLocaleString('ar-SA')}</dd></div>
        <div><dt>المدة التقديرية</dt><dd>{durationLabel(brief)}</dd></div>
      </dl>

      <section className="guidance-section" aria-labelledby="skills">
        <h2 id="skills">مهاراتك مقابل هدف المسار</h2>
        <p>الخط الداكن هو المستوى المستهدف في المسار (من ٥). المهارة التي لم تُقس لا تُعدّ ضعفاً.</p>
        <ul className="guidance-skills">
          {skills.map((skill) => (
            <li className={`guidance-skill ${skill.status === 'UNMEASURED' ? 'guidance-skill--unmeasured' : ''}`} key={skill.skillId}>
              <span className="guidance-skill__name">{skill.name}</span>
              <div className="guidance-skill__detail">
                <div className="guidance-skill__bar" aria-hidden>
                  {skill.estimatedLevel ? <span style={{ width: `${(skill.estimatedLevel / 5) * 100}%` }} /> : null}
                  <i style={{ insetInlineStart: `calc(${(skill.targetLevel / 5) * 100}% - 1px)` }} />
                </div>
                <span className="guidance-skill__text">
                  {skillStatusText(skill)}
                  {skill.confidence ? ` · ثقة ${CONFIDENCE_LABEL[skill.confidence]}` : ''}
                  {` · المستهدف ${skill.targetLevel.toLocaleString('ar-SA')}`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="guidance-section" aria-labelledby="strengths">
        <h2 id="strengths">نقاط القوة والفجوات</h2>
        {brief.strengths.length > 0 ? (
          <p><strong>قوتك: </strong>{brief.strengths.join('، ')}.</p>
        ) : null}
        {brief.gaps.length > 0 ? (
          <ul className="guidance-list">
            {brief.gaps.map((gap) => (
              <li key={gap.name}>{gap.name}: الآن {gap.estimatedLevel.toLocaleString('ar-SA')} والمستهدف {gap.targetLevel.toLocaleString('ar-SA')}</li>
            ))}
          </ul>
        ) : null}
        {brief.unmeasured.length > 0 ? (
          <p className="guidance-note">غير مقاس بعد: {brief.unmeasured.join('، ')} — يُقاس في التشخيص والتحدي الأساسي.</p>
        ) : null}
      </section>

      <section className="guidance-section" aria-labelledby="commitment">
        <h2 id="commitment">الالتزام والمخرجات</h2>
        <p>
          بوقتك المتاح ({brief.duration.weeklyHours.toLocaleString('ar-SA')} ساعات أسبوعياً) تحتاج المراحل الإلزامية من مستواك نحو{' '}
          {durationLabel(brief)}. المدة تقديرية وتتغيّر بحسب الأدلة التي تقدّمها.
        </p>
        {brief.sampleOutputs.length > 0 ? (
          <>
            <p><strong>أمثلة لما ستنجزه:</strong></p>
            <ul className="guidance-list">{brief.sampleOutputs.map((o) => <li key={o}>{o}</li>)}</ul>
          </>
        ) : null}
        {brief.requirements.length > 0 ? (
          <>
            <p><strong>ما تحتاجه للبدء:</strong></p>
            <ul className="guidance-list">{brief.requirements.map((r) => <li key={r}>{r}</li>)}</ul>
          </>
        ) : null}
      </section>

      <section className="guidance-section">
        <p className="guidance-note">
          التقرير توصية مبنية على إجاباتك وقواعد تصحيح معلنة، لا شهادة ولا حكم على قدراتك. لا يتضمّن الإرشاد ضمان وظيفة
          أو ترقية.
        </p>
        <div className="guidance-hero__actions">
          <Button variant="primary" to="/guidance/intro">احجز جلسة تعريفية مجانية (١٥ دقيقة)</Button>
          <Button variant="secondary" to="/guidance/plans">الباقات والأسعار</Button>
          <Link to="/guidance">عن إرشاد إترا</Link>
        </div>
      </section>
    </div>
  )
}
