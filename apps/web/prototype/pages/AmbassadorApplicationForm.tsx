import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, PencilLine, Send } from 'lucide-react'
import {
  AMBASSADOR_AUDIENCES,
  AMBASSADOR_ETRA_RELATIONS,
  AMBASSADOR_FOLLOWER_RANGES,
  AMBASSADOR_MONTHLY_GOALS,
  AMBASSADOR_OCCUPATIONS,
  AMBASSADOR_PLATFORMS,
  AMBASSADOR_TOPICS,
  AMBASSADOR_WEEKLY_HOURS,
  ambassadorApplicationSchema,
  ambassadorOptionLabel,
  publicAmbassadorApplicationSchema,
} from '@etra/validators'
import { Button } from '../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import { AnalyticsEvent, track } from '../../lib/analytics'
import './ambassador-application.css'

/**
 * نموذج الانضمام لبرنامج السفراء — أربع خطوات، وكل خطوة تُتحقَّق قبل
 * الانتقال، ثم صفحة مراجعة قبل الإرسال.
 *
 * - `public`: زائر بلا حساب يكتب بريده، ويُرسل إلى `/ambassador-program/applications`.
 * - `account`: من لوحة حسابه — البريد من الحساب، ويُرسل إلى `/ambassadors/applications`.
 *
 * الأسئلة وخياراتها وتحقّقها من `@etra/validators` نفسه الذي يتحقّق به الخادم،
 * فلا يقبل النموذج ما يرفضه الخادم ولا العكس. والمسودّة تُحفظ في هذا المتصفّح
 * فلا تضيع إجابات طويلة بإغلاق الصفحة.
 */

type Mode = 'public' | 'account'

type Draft = {
  fullName: string
  email: string
  phone: string
  city: string
  occupation: string
  isAdult: boolean
  platforms: string[]
  primaryLink: string
  otherLinks: string
  followersRange: string
  audienceTypes: string[]
  topics: string[]
  etraRelation: string
  hasPriorExperience: '' | 'yes' | 'no'
  priorExperience: string
  promotionPlan: string
  monthlyGoal: string
  weeklyHours: string
  motivation: string
  agreedTerms: boolean
  agreedHonesty: boolean
}

const EMPTY: Draft = {
  fullName: '',
  email: '',
  phone: '',
  city: '',
  occupation: '',
  isAdult: false,
  platforms: [],
  primaryLink: '',
  otherLinks: '',
  followersRange: '',
  audienceTypes: [],
  topics: [],
  etraRelation: '',
  hasPriorExperience: '',
  priorExperience: '',
  promotionPlan: '',
  monthlyGoal: '',
  weeklyHours: '',
  motivation: '',
  agreedTerms: false,
  agreedHonesty: false,
}

const STEPS = [
  { title: 'بياناتك', hint: 'من أنت وكيف نتواصل معك', fields: ['fullName', 'email', 'phone', 'city', 'occupation', 'isAdult'] },
  { title: 'جمهورك وقنواتك', hint: 'أين تنشر ومن يتابعك', fields: ['platforms', 'primaryLink', 'otherLinks', 'followersRange', 'audienceTypes', 'topics'] },
  { title: 'خبرتك وخطتك', hint: 'كيف ستعرّف الناس بإترا', fields: ['etraRelation', 'hasPriorExperience', 'priorExperience', 'promotionPlan', 'monthlyGoal', 'weeklyHours', 'motivation'] },
  { title: 'المراجعة والتعهد', hint: 'راجع إجاباتك وأرسل', fields: ['agreedTerms', 'agreedHonesty'] },
] as const

const DRAFT_KEY = 'etra-ambassador-application-draft'

function readDraft(): Partial<Draft> {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw ? (JSON.parse(raw) as Partial<Draft>) : {}
  } catch {
    return {}
  }
}

function toPayload(draft: Draft, mode: Mode) {
  return {
    fullName: draft.fullName,
    ...(mode === 'public' ? { email: draft.email } : {}),
    phone: draft.phone,
    city: draft.city,
    occupation: draft.occupation,
    isAdult: draft.isAdult,
    platforms: draft.platforms,
    primaryLink: draft.primaryLink,
    otherLinks: draft.otherLinks,
    followersRange: draft.followersRange,
    audienceTypes: draft.audienceTypes,
    topics: draft.topics,
    etraRelation: draft.etraRelation,
    hasPriorExperience: draft.hasPriorExperience === 'yes',
    priorExperience: draft.priorExperience,
    promotionPlan: draft.promotionPlan,
    monthlyGoal: draft.monthlyGoal,
    weeklyHours: draft.weeklyHours,
    motivation: draft.motivation,
    agreedTerms: draft.agreedTerms,
    agreedHonesty: draft.agreedHonesty,
  }
}

/** أخطاء التحقق لكل حقل — أول رسالة فقط، كي لا يُثقل الحقل بقائمة. */
function fieldErrors(draft: Draft, mode: Mode): Record<string, string> {
  const schema = mode === 'public' ? publicAmbassadorApplicationSchema : ambassadorApplicationSchema
  const result = schema.safeParse(toPayload(draft, mode))
  const errors: Record<string, string> = {}
  if (draft.hasPriorExperience === '') errors.hasPriorExperience = 'اختر نعم أو لا'
  if (result.success) return errors
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '')
    if (key && !errors[key]) errors[key] = issue.message
  }
  return errors
}

export function AmbassadorApplicationForm({
  mode,
  defaults,
  onSubmitted,
}: {
  mode: Mode
  defaults?: { fullName?: string | null; email?: string | null }
  onSubmitted?: (id: string) => void
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    ...EMPTY,
    ...readDraft(),
    ...(defaults?.fullName ? { fullName: defaults.fullName } : {}),
    ...(mode === 'account' && defaults?.email ? { email: defaults.email } : {}),
    agreedTerms: false,
    agreedHonesty: false,
  }))
  const [step, setStep] = useState(0)
  const [touched, setTouched] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const stepHeading = useRef<HTMLLegendElement>(null)
  const focusInvalid = useRef(false)
  const errors = useMemo(() => fieldErrors(draft, mode), [draft, mode])

  useEffect(() => {
    stepHeading.current?.focus({ preventScroll: true })
  }, [step])

  useEffect(() => {
    if (focusInvalid.current) {
      top.current?.querySelector<HTMLElement>('[aria-invalid="true"], .has-error input')?.focus()
      focusInvalid.current = false
    }
  }, [error, step, touched])

  useEffect(() => {
    try {
      const { agreedTerms: _a, agreedHonesty: _b, ...rest } = draft
      localStorage.setItem(DRAFT_KEY, JSON.stringify(rest))
    } catch {
      /* تخزين محجوب — المسودّة راحةٌ لا شرط */
    }
  }, [draft])

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const toggle = (key: 'platforms' | 'audienceTypes' | 'topics', value: string) =>
    setDraft((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((v) => v !== value)
        : [...current[key], value],
    }))

  const stepErrors = (index: number) =>
    STEPS[index]!.fields.filter((field) => {
      if (field === 'email' && mode === 'account') return false
      if (field === 'priorExperience' && draft.hasPriorExperience !== 'yes') return false
      return Boolean(errors[field])
    })
  const show = (field: string, index: number) => (touched.has(index) ? errors[field] : undefined)

  function goTo(index: number) {
    setStep(index)
    setError('')
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function next() {
    setTouched((current) => new Set(current).add(step))
    if (stepErrors(step).length) {
      focusInvalid.current = true
      setError('أكمل الحقول المعلّمة في هذه الخطوة للمتابعة.')
      return
    }
    goTo(step + 1)
  }

  async function submit() {
    if (busy) return
    setTouched(new Set([0, 1, 2, 3]))
    const firstInvalid = STEPS.findIndex((_, i) => stepErrors(i).length)
    if (firstInvalid !== -1) {
      focusInvalid.current = true
      if (firstInvalid !== step) goTo(firstInvalid)
      setError('بعض الإجابات تحتاج إكمالاً قبل الإرسال.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await backendPost<{ id: string }>(
        mode === 'public' ? '/ambassador-program/applications' : '/ambassadors/applications',
        toPayload(draft, mode),
        mode === 'account',
      )
      try {
        localStorage.removeItem(DRAFT_KEY)
      } catch {
        /* لا شيء */
      }
      setReceipt(result.id)
      track(AnalyticsEvent.AMBASSADOR_APPLICATION_SUBMITTED, { mode })
      onSubmitted?.(result.id)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إرسال الطلب. بقيت إجاباتك محفوظة؛ حاول مجدداً.'))
    } finally {
      setBusy(false)
    }
  }

  if (receipt) {
    return (
      <div className="aaf aaf-done" role="status">
        <span className="aaf-done__icon"><CheckCircle2 size={36} aria-hidden /></span>
        <h3>وصلنا طلبك — شكراً لاهتمامك</h3>
        <p>
          يراجع فريق إترا كل طلب بعناية خلال أيام عمل قليلة، ويصلك القرار على بريدك
          {mode === 'account' ? ' وفي إشعارات حسابك' : ''}.
        </p>
        <ol className="aaf-done__next">
          <li>نراجع قنواتك وخطتك.</li>
          <li>عند القبول يصلك بريد الترحيب{mode === 'public' ? ' ورابط تعيين كلمة المرور إن لم يكن لك حساب' : ''}.</li>
          <li>تجد رابطك الخاص في لوحة السفير وتبدأ المشاركة.</li>
        </ol>
        <p className="aaf-done__ref">
          رقم الطلب: <code dir="ltr">{receipt.slice(0, 8).toUpperCase()}</code>
        </p>
      </div>
    )
  }

  return (
    <div className="aaf" ref={top}>
      <header className="aaf-intro">
        <h3>عرّفنا بك وبجمهورك</h3>
        <p>شاركنا قنواتك وخطتك للتعريف بإترا. أكمل الخطوات الأربع، ثم راجع طلبك قبل الإرسال.</p>
        <span>الحقول المعلّمة بنجمة (*) مطلوبة.</span>
      </header>
      <ol className="aaf-steps" aria-label="خطوات الطلب">
        {STEPS.map((s, i) => (
          <li
            key={s.title}
            className={i === step ? 'is-current' : i < step ? 'is-done' : undefined}
            aria-current={i === step ? 'step' : undefined}
          >
            <button type="button" className="aaf-step-button" disabled={busy || i > step} onClick={() => goTo(i)} aria-current={i === step ? 'step' : undefined}>
              <span className="aaf-steps__dot" aria-hidden>
                {i < step ? <Check size={14} /> : (i + 1).toLocaleString('ar-SA')}
              </span>
              <span className="aaf-steps__text">
                <strong>{s.title}</strong>
                <small>{s.hint}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="aaf-progress" role="progressbar" aria-label="تقدّم خطوات الطلب" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-valuetext={STEPS[step]!.title}>
        <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
      </div>

      <form
        className="aaf-body"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (step < STEPS.length - 1) next()
          else void submit()
        }}
        aria-busy={busy}
      >
        <fieldset disabled={busy}>
          <legend className="aaf-legend" ref={stepHeading} tabIndex={-1}>
            الخطوة {(step + 1).toLocaleString('ar-SA')} من {STEPS.length.toLocaleString('ar-SA')}: {STEPS[step]!.title}
          </legend>
          <p className="aaf-step-hint">{STEPS[step]!.hint}</p>

          {step === 0 ? (
            <div className="aaf-grid">
              <InputField label="الاسم الكامل *" autoComplete="name" value={draft.fullName} onChange={(e) => set('fullName', e.target.value)} error={show('fullName', 0)} />
              {mode === 'public' ? (
                <InputField label="البريد الإلكتروني *" type="email" dir="ltr" autoComplete="email" value={draft.email} onChange={(e) => set('email', e.target.value)} error={show('email', 0)} hint="يصلك عليه القرار، وإن لم يكن لك حساب نُنشئه به عند القبول." />
              ) : (
                <InputField label="البريد الإلكتروني" dir="ltr" value={draft.email} readOnly hint="من حسابك — يصلك عليه القرار." />
              )}
              <InputField label="رقم الجوال *" type="tel" dir="ltr" autoComplete="tel" placeholder="05XXXXXXXX" value={draft.phone} onChange={(e) => set('phone', e.target.value)} error={show('phone', 0)} />
              <InputField label="المدينة *" autoComplete="address-level2" value={draft.city} onChange={(e) => set('city', e.target.value)} error={show('city', 0)} />
              <SelectField label="وضعك الحالي *" value={draft.occupation} onChange={(e) => set('occupation', e.target.value)} error={show('occupation', 0)}>
                <option value="" disabled>اختر</option>
                {AMBASSADOR_OCCUPATIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </SelectField>
              <label className={`aaf-check aaf-grid__full ${show('isAdult', 0) ? 'has-error' : ''}`.trim()}>
                <input type="checkbox" checked={draft.isAdult} onChange={(e) => set('isAdult', e.target.checked)} />
                <span>أؤكد أن عمري ١٨ عاماً أو أكثر *</span>
              </label>
              {show('isAdult', 0) ? <p className="aaf-error aaf-grid__full" role="alert">{errors.isAdult}</p> : null}
            </div>
          ) : null}

          {step === 1 ? (
            <div className="aaf-stack">
              <ChipGroup label="أين ستشارك رابطك؟ *" hint="اختر كل ما ينطبق." options={AMBASSADOR_PLATFORMS} selected={draft.platforms} onToggle={(v) => toggle('platforms', v)} error={show('platforms', 1)} />
              <div className="aaf-grid">
                <InputField label="رابط حسابك أو قناتك الرئيسية *" dir="ltr" type="url" placeholder="https://" value={draft.primaryLink} onChange={(e) => set('primaryLink', e.target.value)} error={show('primaryLink', 1)} hint="نراجعه قبل القبول — تأكد أنه عام." />
                <TextAreaField label="روابط أخرى (اختياري)" dir="ltr" rows={2} placeholder="رابط في كل سطر" value={draft.otherLinks} onChange={(e) => set('otherLinks', e.target.value)} error={show('otherLinks', 1)} />
              </div>
              <RadioCards label="كم عدد من تصل إليهم تقريباً (مجموع القنوات)؟ *" options={AMBASSADOR_FOLLOWER_RANGES} value={draft.followersRange} onChange={(v) => set('followersRange', v)} error={show('followersRange', 1)} />
              <ChipGroup label="من هم جمهورك غالباً؟ *" options={AMBASSADOR_AUDIENCES} selected={draft.audienceTypes} onToggle={(v) => toggle('audienceTypes', v)} error={show('audienceTypes', 1)} />
              <ChipGroup label="عن ماذا يتحدّث محتواك؟ *" options={AMBASSADOR_TOPICS} selected={draft.topics} onToggle={(v) => toggle('topics', v)} error={show('topics', 1)} />
            </div>
          ) : null}

          {step === 2 ? (
            <div className="aaf-stack">
              <RadioCards label="ما علاقتك بإترا؟ *" options={AMBASSADOR_ETRA_RELATIONS} value={draft.etraRelation} onChange={(v) => set('etraRelation', v)} error={show('etraRelation', 2)} />
              <RadioCards
                label="هل سبق لك العمل سفيراً أو مسوّقاً بالعمولة لجهة أخرى؟ *"
                options={[{ value: 'yes', label: 'نعم' }, { value: 'no', label: 'لا' }]}
                value={draft.hasPriorExperience}
                onChange={(v) => set('hasPriorExperience', v as Draft['hasPriorExperience'])}
                error={show('hasPriorExperience', 2)}
              />
              {draft.hasPriorExperience === 'yes' ? (
                <TextAreaField label="صف تجربتك باختصار *" rows={2} placeholder="الجهة، المدة، وما حققته" value={draft.priorExperience} onChange={(e) => set('priorExperience', e.target.value)} error={show('priorExperience', 2)} />
              ) : null}
              <TextAreaField
                label="كيف ستعرّف جمهورك بإترا؟ *"
                rows={4}
                placeholder="مثال: سلسلة أسبوعية على X عن تعلّم البرمجة مع رابط المعسكر المناسب، ومشاركة في قروب الجامعة قبل كل دفعة…"
                value={draft.promotionPlan}
                onChange={(e) => set('promotionPlan', e.target.value)}
                error={show('promotionPlan', 2)}
                hint={`${draft.promotionPlan.trim().length.toLocaleString('ar-SA')} حرفاً — ٤٠ على الأقل. الخطة الواضحة أهم ما نقرؤه.`}
              />
              <div className="aaf-grid">
                <SelectField label="هدفك الشهري التقريبي *" value={draft.monthlyGoal} onChange={(e) => set('monthlyGoal', e.target.value)} error={show('monthlyGoal', 2)}>
                  <option value="" disabled>اختر</option>
                  {AMBASSADOR_MONTHLY_GOALS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </SelectField>
                <SelectField label="الوقت المتاح أسبوعياً *" value={draft.weeklyHours} onChange={(e) => set('weeklyHours', e.target.value)} error={show('weeklyHours', 2)}>
                  <option value="" disabled>اختر</option>
                  {AMBASSADOR_WEEKLY_HOURS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </SelectField>
              </div>
              <TextAreaField
                label="لماذا تريد أن تكون سفيراً لإترا؟ *"
                rows={3}
                value={draft.motivation}
                onChange={(e) => set('motivation', e.target.value)}
                error={show('motivation', 2)}
                hint="٣٠ حرفاً على الأقل."
              />
            </div>
          ) : null}

          {step === 3 ? (
            <div className="aaf-stack">
              <Review draft={draft} mode={mode} onEdit={goTo} />
              <div className="aaf-pledge">
                <label className={`aaf-check ${show('agreedTerms', 3) ? 'has-error' : ''}`.trim()}>
                  <input type="checkbox" checked={draft.agreedTerms} onChange={(e) => set('agreedTerms', e.target.checked)} />
                  <span>
                    قرأت <Link to="/ambassador-join#tiers" target="_blank">شروط البرنامج وشرائح العمولة</Link> وأوافق عليها،
                    وأعلم أن العمولة تُحتسب على الشراء المدفوع فعلاً بعد مهلة الاسترداد. *
                  </span>
                </label>
                <label className={`aaf-check ${show('agreedHonesty', 3) ? 'has-error' : ''}`.trim()}>
                  <input type="checkbox" checked={draft.agreedHonesty} onChange={(e) => set('agreedHonesty', e.target.checked)} />
                  <span>
                    أتعهد بالترويج الصادق: لا رسائل مزعجة، ولا وعود بخصومات أو مزايا غير معلنة، ولا
                    انتحال صفة رسمية عن إترا. *
                  </span>
                </label>
              </div>
            </div>
          ) : null}
        </fieldset>

        {error ? <p className="aaf-alert" role="alert">{error}</p> : null}

        <div className="aaf-nav">
          {step > 0 ? (
            <Button type="button" variant="secondary" onClick={() => goTo(step - 1)} disabled={busy}>
              <ArrowRight size={16} aria-hidden /> السابق
            </Button>
          ) : (
            <span />
          )}
          {step < STEPS.length - 1 ? (
            <Button type="submit" disabled={busy}>
              التالي <ArrowLeft size={16} aria-hidden />
            </Button>
          ) : (
            <Button type="submit" disabled={busy}>
              <Send size={16} aria-hidden /> {busy ? 'جارٍ الإرسال…' : 'أرسل طلب الانضمام'}
            </Button>
          )}
        </div>
        <p className="aaf-saved">تُحفظ إجاباتك في هذا المتصفّح حتى ترسل الطلب.</p>
      </form>
    </div>
  )
}

function ChipGroup({
  label,
  hint,
  options,
  selected,
  onToggle,
  error,
}: {
  label: string
  hint?: string
  options: ReadonlyArray<{ value: string; label: string }>
  selected: string[]
  onToggle: (value: string) => void
  error?: string
}) {
  return (
    <fieldset className={`aaf-group ${error ? 'has-error' : ''}`.trim()}>
      <legend>{label}</legend>
      {hint ? <p className="aaf-hint">{hint}</p> : null}
      <div className="aaf-chips">
        {options.map((o) => {
          const on = selected.includes(o.value)
          return (
            <label key={o.value} className={on ? 'is-on' : undefined}>
              <input type="checkbox" checked={on} onChange={() => onToggle(o.value)} />
              {on ? <Check size={14} aria-hidden /> : null}
              {o.label}
            </label>
          )
        })}
      </div>
      {error ? <p className="aaf-error" role="alert">{error}</p> : null}
    </fieldset>
  )
}

function RadioCards({
  label,
  options,
  value,
  onChange,
  error,
}: {
  label: string
  options: ReadonlyArray<{ value: string; label: string }>
  value: string
  onChange: (value: string) => void
  error?: string
}) {
  return (
    <fieldset className={`aaf-group ${error ? 'has-error' : ''}`.trim()}>
      <legend>{label}</legend>
      <div className="aaf-radios">
        {options.map((o) => (
          <label key={o.value} className={value === o.value ? 'is-on' : undefined}>
            <input type="radio" name={label} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
      {error ? <p className="aaf-error" role="alert">{error}</p> : null}
    </fieldset>
  )
}

function Review({ draft, mode, onEdit }: { draft: Draft; mode: Mode; onEdit: (step: number) => void }) {
  const list = (values: string[], options: ReadonlyArray<{ value: string; label: string }>) =>
    values.map((v) => ambassadorOptionLabel(options, v)).join('، ') || '—'
  const sections: Array<{ step: number; title: string; rows: Array<[string, string]> }> = [
    {
      step: 0,
      title: 'بياناتك',
      rows: [
        ['الاسم', draft.fullName],
        ...(mode === 'public' || draft.email ? [['البريد', draft.email] as [string, string]] : []),
        ['الجوال', draft.phone],
        ['المدينة', draft.city],
        ['الوضع الحالي', ambassadorOptionLabel(AMBASSADOR_OCCUPATIONS, draft.occupation)],
      ],
    },
    {
      step: 1,
      title: 'جمهورك وقنواتك',
      rows: [
        ['القنوات', list(draft.platforms, AMBASSADOR_PLATFORMS)],
        ['الرابط الرئيسي', draft.primaryLink],
        ...(draft.otherLinks ? [['روابط أخرى', draft.otherLinks] as [string, string]] : []),
        ['حجم الجمهور', ambassadorOptionLabel(AMBASSADOR_FOLLOWER_RANGES, draft.followersRange)],
        ['الجمهور', list(draft.audienceTypes, AMBASSADOR_AUDIENCES)],
        ['المجالات', list(draft.topics, AMBASSADOR_TOPICS)],
      ],
    },
    {
      step: 2,
      title: 'خبرتك وخطتك',
      rows: [
        ['علاقتك بإترا', ambassadorOptionLabel(AMBASSADOR_ETRA_RELATIONS, draft.etraRelation)],
        ['خبرة سابقة', draft.hasPriorExperience === 'yes' ? `نعم — ${draft.priorExperience}` : 'لا'],
        ['خطة الترويج', draft.promotionPlan],
        ['الهدف الشهري', ambassadorOptionLabel(AMBASSADOR_MONTHLY_GOALS, draft.monthlyGoal)],
        ['الوقت أسبوعياً', ambassadorOptionLabel(AMBASSADOR_WEEKLY_HOURS, draft.weeklyHours)],
        ['الدافع', draft.motivation],
      ],
    },
  ]
  return (
    <div className="aaf-review">
      {sections.map((section) => (
        <section key={section.title} aria-label={`مراجعة: ${section.title}`}>
          <header>
            <h4>{section.title}</h4>
            <button type="button" className="aaf-edit" onClick={() => onEdit(section.step)}>
              <PencilLine size={14} aria-hidden /> تعديل
            </button>
          </header>
          <dl>
            {section.rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v || '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
