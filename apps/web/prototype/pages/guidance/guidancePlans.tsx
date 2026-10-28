import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { GUIDANCE_PACKAGE_TIER_LABELS } from '@etra/validators'
import { Button } from '../../components/Button/Button'
import { Container } from '../../components/Container/Container'
import { BackendError, backendErrorMessage, backendGet, backendPost } from '../../lib/backendClient'
import { loginPath } from '../../lib/guidanceAssessment'
import {
  entitlementLine,
  labPolicyConsentKey,
  newCheckoutKey,
  paymentOutcome,
  planPrice,
  planRequiresLabPolicy,
  priceLabel,
  seatLabel,
  billingLabel,
  type CheckoutResult,
  type PlansView,
} from '../../lib/guidancePlans'
import { useBackendResource } from '../../lib/useBackendResource'
import { SessionGate, Unavailable, useStudentSession } from './guidancePublic'
import './guidance-public.css'

/**
 * الباقات والشراء (§08–§12). المزايا كما يعيدها الخادم: المفعّل في الإصدار
 * القابل للشراء وحده (AC-16). الشراء يحجز مقعداً في المسار مدة قصيرة؛ المسار
 * المكتمل يعرض قائمة الانتظار بدل الدفع (AC-03).
 */

const EMPTY_PLANS: PlansView = { packages: [], tracks: [] }

export function GuidancePlansPage() {
  const plans = useBackendResource<PlansView>({
    path: '/guidance/plans',
    // Optional identity: backendGet still sends an existing JWT with auth=false.
    // Anonymous OPEN catalogs work; the server scopes private results to grants.
    auth: false,
    initial: EMPTY_PLANS,
    isEmpty: (v) => v.packages.length === 0,
    errorMessage: 'تعذّر تحميل الباقات.',
  })
  const session = useStudentSession()
  const [trackId, setTrackId] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // مفتاح منع التكرار لكل محاولة شراء — نقرتان على «اشترك» دفعة واحدة.
  const [checkoutKey, setCheckoutKey] = useState(newCheckoutKey)
  const [acceptedLabPolicy, setAcceptedLabPolicy] = useState<string | null>(null)

  const unavailable = plans.status === 'error' && plans.errorStatus === 404
  const view = plans.data
  const track = view.tracks.find((t) => t.id === trackId) ?? (view.tracks.length === 1 ? view.tracks[0] : undefined)

  async function subscribe(packageId: string) {
    if (!track) return setError('اختر المسار أولاً')
    const pkg = view.packages.find((p) => p.id === packageId)
    if (!pkg) return setError('الباقة غير متاحة؛ حدّث الصفحة')
    const requiresPolicy = planRequiresLabPolicy(pkg.trackOffers?.[track.id] ?? pkg)
    const policy = view.labPolicy
    if (requiresPolicy && (!policy || acceptedLabPolicy !== labPolicyConsentKey(packageId, track.id, policy.version))) {
      return setError('اقرأ حدود تنفيذ اللابات ووافق عليها قبل بدء الدفع')
    }
    setBusy(packageId)
    setError(null)
    setNotice(null)
    try {
      const result = await backendPost<CheckoutResult>('/guidance/enrollments/checkout', {
        packageId,
        trackId: track.id,
        checkoutKey,
        ...(requiresPolicy && policy ? { labPolicyVersion: policy.version } : {}),
      })
      window.location.assign(result.paymentUrl)
    } catch (err) {
      setCheckoutKey(newCheckoutKey())
      setError(backendErrorMessage(err, 'تعذّر بدء الدفع.'))
      if (err instanceof BackendError && err.status === 409) plans.retry()
      setBusy(null)
    }
  }

  async function joinWaitlist(packageId?: string) {
    if (!track) return setError('اختر المسار أولاً')
    setBusy(packageId ?? 'waitlist')
    setError(null)
    try {
      await backendPost('/guidance/waitlist', { trackId: track.id, ...(packageId ? { packageId } : {}) })
      setNotice(`أُضفت إلى قائمة انتظار ${track.title}. نُبلغك فور توفّر مقعد.`)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّرت الإضافة لقائمة الانتظار.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame">
        {unavailable ? (
          <Unavailable />
        ) : (
          <>
            <header className="guidance-hero">
              <p className="guidance-index">إرشاد إترا · الباقات</p>
              <h1>اختر الباقة التي تناسب هدفك ووقتك</h1>
              <p>
                الباقات المتاحة بأساس واحد: تقييم وخطة ومرشد يراجع عملك. تزيد كثافة الإرشاد ونطاق التطبيق والمخرج كلما
                صعدت. لا تبدأ مدة باقتك قبل اعتماد خطتك.
              </p>
              <div className="guidance-hero__actions">
                <Button variant="ghost" to="/guidance/start">لم تقيّم مستواك بعد؟ ابدأ التقييم المجاني</Button>
              </div>
            </header>

            {plans.status === 'loading' ? <p className="guidance-note">جارٍ تحميل الباقات…</p> : null}
            {plans.status === 'error' && !unavailable ? <p className="guidance-alert" role="alert">{plans.error}</p> : null}
            {plans.status === 'empty' ? <p className="guidance-note" role="status">لا باقات متاحة للاشتراك حالياً.</p> : null}

            {view.packages.length > 0 ? (
              <section className="guidance-section" aria-labelledby="pick-track">
                <h2 id="pick-track">١. المسار</h2>
                <div className="guidance-choices">
                  {view.tracks.map((t) => (
                    <label className="guidance-choice" key={t.id}>
                      <input
                        type="radio"
                        name="plan-track"
                        checked={track?.id === t.id}
                        onChange={() => setTrackId(t.id)}
                      />
                      <span>
                        {t.title}
                        <small>{seatLabel(t.seats)}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            ) : null}

            {view.packages.length > 0 ? (
              <section className="guidance-section" aria-labelledby="pick-plan">
                <h2 id="pick-plan">٢. الباقة</h2>
                {error ? <p className="guidance-alert" role="alert">{error}</p> : null}
                {notice ? <p className="guidance-note" role="status">{notice}</p> : null}
                {session === 'out' ? (
                  <p className="guidance-note">
                    الاشتراك بحساب طالب.{' '}
                    <a href={loginPath('/guidance/plans')}>سجّل الدخول</a> أو{' '}
                    <a href={`/register?next=${encodeURIComponent('/guidance/plans')}`}>أنشئ حساباً</a> لتشترك.
                  </p>
                ) : session === 'not-student' ? (
                  <p className="guidance-note" role="status">الاشتراك متاح لحسابات الطلاب.</p>
                ) : null}
                <div className="guidance-plans">
                  {view.packages.map((pkg) => {
                    const full = track?.seats === 'FULL'
                    const canAct = session === 'in' && Boolean(track) && busy === null
                    const chosenOffer = track ? pkg.trackOffers?.[track.id] : undefined
                    const requiresPolicy = planRequiresLabPolicy(chosenOffer ?? pkg)
                    const policy = view.labPolicy
                    const consentKey = policy && track ? labPolicyConsentKey(pkg.id, track.id, policy.version) : ''
                    const policyAccepted = !requiresPolicy || (Boolean(consentKey) && acceptedLabPolicy === consentKey)
                    // السعر بحسب مجال المسار المختار؛ وقبل الاختيار «يبدأ من» إن اختلف.
                    const shown = planPrice(pkg, track?.id)
                    return (
                      <article className={`guidance-plan guidance-plan--${pkg.tier.toLowerCase()}`} key={pkg.id}>
                        <header className="guidance-plan__head">
                          {pkg.name !== GUIDANCE_PACKAGE_TIER_LABELS[pkg.tier] ? (
                            <p className="guidance-index">{GUIDANCE_PACKAGE_TIER_LABELS[pkg.tier]}</p>
                          ) : null}
                          <h3>{pkg.name}</h3>
                          {pkg.description ? <p>{pkg.description}</p> : null}
                        </header>
                        <p className="guidance-plan__price">
                          {shown.from ? <span>يبدأ من</span> : null}
                          <strong>{priceLabel(shown.amount)}</strong> <span>ريال · {billingLabel(pkg)}</span>
                        </p>
                        <p>{pkg.summary}</p>
                        {pkg.billingModel === 'MONTHLY' ? <p className="guidance-note">اشتراك شهري بتجديد يدوي. انتهاء الشهر لا يعني إنهاء المسار أو استحقاق الشهادة. التجديد التلقائي غير متاح حالياً.</p> : null}
                        {pkg.billingModel === 'MONTHLY' ? <p className="guidance-note">{pkg.creditRolloverPolicy === 'CARRY_OVER' ? 'الأرصدة غير المستخدمة تُرحّل عند التجديد.' : pkg.creditRolloverPolicy === 'EXPIRE_UNUSED' ? 'الأرصدة غير المستخدمة تنتهي بنهاية الدورة.' : 'سياسة الأرصدة غير المستخدمة لم تعتمد بعد؛ التجديد مع رصيد متبقٍ يتطلب حسمها.'}</p> : null}
                        <p className="guidance-plan__outcome"><span>المخرج</span>{pkg.outcome}</p>
                        <ul className="guidance-list">
                          {(chosenOffer?.entitlements ?? pkg.entitlements).map((e) => <li key={e.key}>{entitlementLine(e)}</li>)}
                        </ul>
                        {requiresPolicy && !full ? (
                          policy ? (
                            <div className="guidance-note">
                              <details>
                                <summary>{policy.title}</summary>
                                {policy.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                              </details>
                              <label className="guidance-choice">
                                <input
                                  type="checkbox"
                                  checked={Boolean(consentKey) && acceptedLabPolicy === consentKey}
                                  disabled={!track || session !== 'in' || busy !== null}
                                  onChange={(event) => setAcceptedLabPolicy(event.target.checked ? consentKey : null)}
                                />
                                <span>قرأت حدود تنفيذ اللابات، وأوافق على استخدام البيئات المحلية والخارجية الموضحة لهذه الباقة.</span>
                              </label>
                            </div>
                          ) : <p className="guidance-alert" role="alert">تعذّر تحميل حدود تنفيذ اللابات. حدّث الصفحة قبل الاشتراك.</p>
                        ) : null}
                        {full ? (
                          <Button variant="secondary" disabled={!canAct} onClick={() => joinWaitlist(pkg.id)}>
                            {busy === pkg.id ? 'جارٍ الإضافة…' : 'انضم لقائمة الانتظار'}
                          </Button>
                        ) : (
                          <Button variant="primary" disabled={!canAct || !policyAccepted} onClick={() => subscribe(pkg.id)}>
                            {busy === pkg.id ? 'جارٍ فتح الدفع…' : `اشترك في ${pkg.name}`}
                          </Button>
                        )}
                      </article>
                    )
                  })}
                </div>
                {!track && view.tracks.length > 1 ? <p className="guidance-note">اختر المسار أولاً لتفعيل الاشتراك.</p> : null}
              </section>
            ) : null}

            <section className="guidance-section">
              <p className="guidance-note">
                الأسعار شاملة. الدفع الإلكتروني عبر بوابة الدفع، وتصلك فاتورة في حسابك. الإرشاد لا يضمن وظيفة أو قبولاً أو
                إتقان مجال خلال مدة ثابتة؛ يضمن خطة ومرشداً ومراجعة لعملك وفق ما في باقتك.
              </p>
            </section>
          </>
        )}
      </Container>
    </div>
  )
}

// ─────────────────────────── العودة من البوابة ───────────────────────────

export function GuidanceCheckoutResultPage() {
  const session = useStudentSession()
  return (
    <div className="guidance-page">
      <Container className="guidance-page__frame guidance-page__frame--narrow">
        <header className="guidance-hero">
          <p className="guidance-index">إرشاد إترا · الاشتراك</p>
          <h1>نتيجة الدفع</h1>
        </header>
        <SessionGate state={session} next="/student/guidance">
          <CheckoutResult />
        </SessionGate>
      </Container>
    </div>
  )
}

const POLL_MS = 2000
const POLL_LIMIT = 30

function CheckoutResult() {
  const [params] = useSearchParams()
  const paymentId = params.get('paymentId') ?? ''
  const [status, setStatus] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const outcome = paymentOutcome(status)

  // الحالة من الخادم لا من رابط العودة: الـwebhook هو الحَكَم.
  useEffect(() => {
    if (!paymentId || outcome !== 'waiting' || tries >= POLL_LIMIT) return
    let alive = true
    const timer = window.setTimeout(
      () => {
        backendGet<{ status: string }>(`/payments/mine/${encodeURIComponent(paymentId)}`)
          .then((p) => alive && setStatus(p.status))
          .catch((err) => alive && setError(backendErrorMessage(err, 'تعذّر قراءة حالة الدفع.')))
          .finally(() => alive && setTries((n) => n + 1))
      },
      tries === 0 ? 0 : POLL_MS,
    )
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [paymentId, outcome, tries])

  if (!paymentId) return <p className="guidance-alert" role="alert">رابط النتيجة ناقص.</p>
  if (error) return <p className="guidance-alert" role="alert">{error}</p>

  if (outcome === 'paid') {
    return (
      <section className="guidance-section" role="status">
        <h2>تأكّد اشتراكك</h2>
        <p>راجع حالة اشتراكك ورصيد باقتك في صفحة «إرشادي». في الاشتراك الأول تبدأ المدة عند اعتماد خطتك؛ التجديد يحفظ تقدّمك وخطتك الحالية.</p>
        <div className="guidance-hero__actions">
          <Button variant="primary" to="/student/guidance">افتح «إرشادي»</Button>
          <Button variant="ghost" to="/student/invoices">فواتيري</Button>
        </div>
      </section>
    )
  }
  if (outcome === 'failed') {
    return (
      <section className="guidance-section" role="status">
        <h2>لم يكتمل الدفع</h2>
        <p>لم يتأكد تفعيل الاشتراك بهذه الدفعة. راجع حالتها وفواتيرك قبل بدء محاولة أخرى؛ إن ظهر خصم في حسابك تواصل مع الدعم بمرجع الدفع.</p>
        <div className="guidance-hero__actions">
          <Button variant="primary" to="/guidance/plans">العودة للباقات</Button>
        </div>
      </section>
    )
  }
  return tries >= POLL_LIMIT ? (
    <p className="guidance-note" role="status">
      لم يصلنا تأكيد البوابة بعد. إن خُصم المبلغ فسيظهر اشتراكك في «إرشادي» خلال دقائق — ولا تدفع مرة ثانية.
    </p>
  ) : (
    <p className="guidance-note" role="status">جارٍ تأكيد الدفع مع البوابة…</p>
  )
}
