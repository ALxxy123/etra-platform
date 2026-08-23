import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { backendErrorMessage, backendPost, useBackendData } from '../lib/backendClient'
import { addCourseToCart, isEtraSessionAuthed } from '../lib/cartStorage'
import { AnalyticsEvent, track } from '../../lib/analytics'
import {
  bootcampBadge,
  discountPercent,
  formatBootcampRange,
  type Bootcamp,
} from '../lib/bootcamps'
import { formatArCurrency, formatArNumber } from '../lib/formatAr'
import './bootcamps.css'

const NO_BOOTCAMPS: Bootcamp[] = []

function publicBootcampStillLife(bootcamp: Bootcamp) {
  const context = `${bootcamp.course.title} ${bootcamp.course.level}`.toLowerCase()
  return /(بيانات|data|أمن|امن|security|جوال|mobile)/.test(context)
    ? '/editorial/etra-data-fallback.webp'
    : '/editorial/etra-code-fallback.webp'
}

export function BootcampsPage() {
  const bootcamps = useBackendData<Bootcamp[]>('/courses/bootcamps', NO_BOOTCAMPS, false)

  return (
    <div className="bootcamps-page">
      <header className="bootcamps-hero">
        <Container>
          <p className="bootcamps-hero__badge">معسكرات إترا التقنية</p>
          <h1 className="bootcamps-hero__title">تدرّب مباشرةً مع مرشد</h1>
          <p className="bootcamps-hero__lead">
            جلسات حيّة بمواعيد محدّدة، ومقاعد محدودة، وتسجيلات تبقى معك بعد
            انتهاء المعسكر.
          </p>
        </Container>
      </header>

      <Container>
        {bootcamps.length ? (
          <div className="bootcamps-grid">
            {bootcamps.map((bootcamp) => (
              <BootcampCard key={bootcamp.course.id} bootcamp={bootcamp} />
            ))}
          </div>
        ) : (
          <p className="bootcamps-empty" role="status">
            لا معسكرات معلنة حالياً — تابعنا، القادم قريب.
          </p>
        )}
      </Container>
    </div>
  )
}

export function BootcampCard({ bootcamp }: { bootcamp: Bootcamp }) {
  const { course } = bootcamp
  const badge = bootcampBadge(bootcamp)
  const off = discountPercent(bootcamp)
  const navigate = useNavigate()

  function addToCart() {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent(`/bootcamps/${course.slug}`)}`)
      return
    }
    addCourseToCart({
      id: course.id,
      title: course.title,
      instructor: bootcamp.mentor?.fullName ?? 'منصة إترا',
      org: 'منصة إترا',
      domain: 'معسكر',
      priceSar: Number(course.price),
      visualTitle: course.title,
      gradient: 'a',
    })
    track(AnalyticsEvent.CHECKOUT_STARTED, { kind: 'bootcamp', slug: course.slug })
    navigate('/cart')
  }

  return (
    <article className="bootcamp-card">
      <Link to={`/bootcamps/${course.slug}`} className="bootcamp-card__media">
        <img
          src={publicBootcampStillLife(bootcamp)}
          alt={`مشهد تقني لمعسكر ${course.title}`}
          loading="lazy"
        />
        {badge ? (
          <span className={`bootcamp-card__badge bootcamp-card__badge--${badge.tone}`}>
            {badge.text}
          </span>
        ) : null}
      </Link>

      <div className="bootcamp-card__body">
        <h3 className="bootcamp-card__title">
          <Link to={`/bootcamps/${course.slug}`}>{course.title}</Link>
        </h3>
        {course.shortDescription ? (
          <p className="bootcamp-card__desc">{course.shortDescription}</p>
        ) : null}

        <p className="bootcamp-card__meta">{formatBootcampRange(bootcamp)}</p>

        <p className="bootcamp-card__price">
          {/* السعر الحالي أولاً وأكبر — المشطوب مرجع لا عرض */}
          <span className="bootcamp-card__price-now">
            {course.isFree ? 'مجاناً' : formatArCurrency(Number(course.price))}
          </span>
          {off ? (
            <s className="bootcamp-card__price-was">
              {formatArCurrency(Number(course.compareAtPrice))}
            </s>
          ) : null}
        </p>
      </div>

      {bootcamp.enrollmentOpen ? (
        <Button variant="secondary" block onClick={addToCart}>
          إضافة للسلة
        </Button>
      ) : (
        <Button variant="secondary" block disabled>
          {bootcamp.closedReason === 'SOLD_OUT' ? 'اكتملت المقاعد' : 'أُغلق التسجيل'}
        </Button>
      )}
    </article>
  )
}

export function BootcampDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const bootcamp = useBackendData<Bootcamp | null>(
    `/courses/bootcamps/${slug}`,
    null,
    false,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  if (!bootcamp) {
    return (
      <Container>
        <p className="bootcamps-empty" role="status">
          جارٍ التحميل…
        </p>
      </Container>
    )
  }

  const { course } = bootcamp
  const off = discountPercent(bootcamp)

  async function buyNow() {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent(`/bootcamps/${course.slug}`)}`)
      return
    }
    setBusy(true)
    setError(null)
    try {
      track(AnalyticsEvent.CHECKOUT_STARTED, { kind: 'bootcamp', slug: course.slug })
      const checkout = await backendPost<{ paymentUrl: string }>('/payments/course', {
        courseId: course.id,
      })
      window.location.href = checkout.paymentUrl
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر بدء الشراء. حاول مجدداً.'))
      setBusy(false)
    }
  }

  return (
    <div className="bootcamp-detail">
      <Container>
        <PageHeader title={course.title} />

        <div className="bootcamp-detail__grid">
          <div className="bootcamp-detail__main">
            <img
              className="bootcamp-detail__cover"
              src={publicBootcampStillLife(bootcamp)}
              alt={`مشهد تقني لمعسكر ${course.title}`}
            />
            <p className="bootcamp-detail__desc">
              {course.description ?? course.shortDescription ?? ''}
            </p>
          </div>

          <aside className="bootcamp-detail__side">
            <p className="bootcamp-card__price">
              <span className="bootcamp-card__price-now">
                {course.isFree ? 'مجاناً' : formatArCurrency(Number(course.price))}
              </span>
              {off ? (
                <s className="bootcamp-card__price-was">
                  {formatArCurrency(Number(course.compareAtPrice))}
                </s>
              ) : null}
            </p>

            <dl className="bootcamp-detail__facts">
              <div>
                <dt>المواعيد</dt>
                <dd>{formatBootcampRange(bootcamp)}</dd>
              </div>
              {bootcamp.mentor ? (
                <div>
                  <dt>المرشد</dt>
                  <dd>{bootcamp.mentor.fullName}</dd>
                </div>
              ) : null}
              {bootcamp.seatsLeft !== null ? (
                <div>
                  <dt>المقاعد المتبقية</dt>
                  <dd>{formatArNumber(bootcamp.seatsLeft)}</dd>
                </div>
              ) : null}
            </dl>

            {bootcamp.state === 'ENDED' ? (
              <p className="bootcamp-detail__note">
                انتهت الجلسات المباشرة لهذا المعسكر. الشراء الآن يمنحك
                <strong> التسجيلات والمواد </strong>
                كاملةً.
              </p>
            ) : null}

            {bootcamp.enrollmentOpen ? (
              <Button variant="primary" block onClick={() => void buyNow()} disabled={busy}>
                {busy ? 'جارٍ التحويل للدفع…' : 'سجّل الآن'}
              </Button>
            ) : (
              <Button variant="primary" block disabled>
                {bootcamp.closedReason === 'SOLD_OUT'
                  ? 'اكتملت المقاعد'
                  : 'أُغلق التسجيل'}
              </Button>
            )}

            {error ? (
              <p className="bootcamps-error" role="alert">
                {error}
              </p>
            ) : null}

            {/* الاسترداد وعدٌ يُعرض قبل الدفع لا بعده */}
            <p className="bootcamp-detail__policy">
              {bootcamp.refundable
                ? 'الاسترداد متاح حتى موعد انطلاق المعسكر.'
                : 'بدأ المعسكر — لا استرداد بعد الانطلاق.'}
            </p>
          </aside>
        </div>

        <p className="bootcamp-detail__back">
          <Link to="/bootcamps">← كل المعسكرات</Link>
        </p>
      </Container>
    </div>
  )
}

/** شارة الحالة تُستعمل في لوحات الأدمن والمرشد أيضاً. */
export function BootcampStateBadge({ bootcamp }: { bootcamp: Bootcamp }) {
  const badge = bootcampBadge(bootcamp)
  return badge ? <Badge tone={badge.tone}>{badge.text}</Badge> : null
}
