import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PlainProse } from '../components/PlainProse/PlainProse'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { StudentDiscountNotice } from '../components/StudentDiscountNotice/StudentDiscountNotice'
import type { PrototypeCourse } from '../fixtures/common'
import { AnalyticsEvent, track } from '../../lib/analytics'
import { backendPost } from '../lib/backendClient'
import { selectCourseDetail } from '../lib/backendData'
import { bootcampDetailResourceView } from '../lib/bootcampEditorial'
import {
  addCourseToCart,
  isEtraSessionAuthed,
  productToCartItem,
} from '../lib/cartStorage'
import { useBackendResource } from '../lib/useBackendResource'
import './course-detail.css'

/**
 * صفحة الدورة العامة `/courses/:slug`.
 *
 * ### لماذا صفحة لا نافذة منبثقة
 *
 * كان الرابط يفتح **صفحة المتجر كاملة** ثم يركّب فوقها `Modal` صغيرة بلا
 * صورة ولا وصف كامل: على الجوال تملأ الشاشة فتبدو مقبولة، وعلى اللابتوب
 * تبقى صندوقاً في وسط قائمةٍ مشوَّشة خلفه. والمنتج المعروض للبيع يستحق
 * صفحته: عنوانٌ في تبويب المتصفّح، ورابطٌ يُشارَك، وزرّ رجوع يعمل.
 *
 * ### الأسعار والخصم لا يُحسبان هنا
 *
 * السعر كما جاء من الخادم، وخصم الطالب يُشهر بـ`StudentDiscountNotice`
 * ويُحسب فعلياً في `POST /payments/quote` عند الدفع.
 */

const NO_COURSE: PrototypeCourse | null = null

export function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resource = useBackendResource<PrototypeCourse | null>({
    path: slug ? `/courses/slug/${encodeURIComponent(slug)}` : null,
    initial: NO_COURSE,
    auth: false,
    isEmpty: (course) => course === null,
    select: selectCourseDetail,
    errorMessage: 'تعذّر تحميل الدورة.',
  })

  // نفس تصنيف حالات صفحة المعسكر: ٤٠٤ «غير موجودة» لا «خطأ» يدعو لإعادة
  // المحاولة، وانقطاعُ الشبكة خطأٌ يُعاد لا صفحة مفقودة.
  const view = bootcampDetailResourceView(resource.status, resource.errorStatus)
  const course = resource.data

  if (view === 'loading') {
    return (
      <div className="course-detail">
        <Container>
          <p className="course-detail__state" role="status">
            جارٍ تحميل الدورة…
          </p>
        </Container>
      </div>
    )
  }

  if (view === 'not-found' || !course) {
    return (
      <div className="course-detail">
        <Container>
          <p className="course-detail__index">٤٠٤ / دورة غير موجودة</p>
          <h1 className="course-detail__title">لم نجد هذه الدورة</h1>
          <p className="course-detail__state">
            قد تكون أُزيلت أو تغيّر رابطها.{' '}
            <Link to="/store/products">عُد إلى المتجر</Link>
          </p>
        </Container>
      </div>
    )
  }

  if (view === 'error') {
    return (
      <div className="course-detail">
        <Container>
          <p className="course-detail__state" role="alert">
            {resource.error ?? 'تعذّر تحميل الدورة.'}
          </p>
          <Button variant="secondary" onClick={resource.retry}>
            إعادة المحاولة
          </Button>
        </Container>
      </div>
    )
  }

  const isFree = course.priceSar === 0
  const hasDiscount =
    course.compareAtPriceSar !== undefined &&
    course.compareAtPriceSar > course.priceSar
  const savings = hasDiscount
    ? (course.compareAtPriceSar ?? 0) - course.priceSar
    : 0

  const requireLogin = () => {
    navigate(`/login?next=${encodeURIComponent(`/courses/${course.slug}`)}`)
  }

  const addToCart = () => {
    if (!isEtraSessionAuthed()) return requireLogin()
    addCourseToCart(productToCartItem(course))
    navigate('/cart')
  }

  const enrollFree = async () => {
    if (!isEtraSessionAuthed()) return requireLogin()
    setBusy(true)
    setError(null)
    try {
      await backendPost('/enrollments', { courseId: course.id })
      track(AnalyticsEvent.ENROLL_FREE, { courseId: course.id })
      navigate('/student/courses')
    } catch (err) {
      // ٤٠٩ = مسجَّل مسبقاً، وهو ليس فشلاً من وجهة نظر الطالب.
      if (err instanceof Error && err.message.includes('409')) {
        navigate('/student/courses')
        return
      }
      setError('تعذّر التسجيل في الدورة. تأكد من تسجيل الدخول وحاول مجدداً.')
    } finally {
      setBusy(false)
    }
  }

  const actionLabel = isFree ? 'سجّل مجاناً' : 'أضف إلى السلة'
  const onAction = isFree ? () => void enrollFree() : addToCart

  const priceBlock = isFree ? (
    <span className="course-detail__price-free">مجاناً</span>
  ) : (
    <>
      <span className="course-detail__price-now">
        <SaudiRiyalAmount amount={course.priceSar} fractionDigits={0} />
      </span>
      {hasDiscount ? (
        <span className="course-detail__price-before">
          <SaudiRiyalAmount
            amount={course.compareAtPriceSar ?? 0}
            fractionDigits={0}
            struck
          />
          <span className="course-detail__saving">
            وفّرت <SaudiRiyalAmount amount={savings} fractionDigits={0} />
          </span>
        </span>
      ) : null}
    </>
  )

  return (
    <div className="course-detail">
      <Container className="course-detail__frame">
        <Link to="/store/products" className="course-detail__back">
          كل المنتجات ←
        </Link>
        <p className="course-detail__index">دورة / {course.cardBadge}</p>

        {/*
          الغلاف حين يرفعه الأدمن فقط. وحين لا يرفعه يبقى شريطٌ متدرّج بلا
          نصّ — زينةٌ صريحة لا صورةٌ مستعارة تُوهم بمحتوى ليس في القاعدة.
        */}
        <div
          className={`course-detail__banner course-detail__banner--${course.gradient}`}
        >
          {course.thumbnailUrl ? (
            <img
              className="course-detail__cover"
              src={course.thumbnailUrl}
              alt=""
              loading="eager"
              decoding="async"
            />
          ) : null}
        </div>

        <header className="course-detail__header">
          <div className="course-detail__copy">
            <div className="course-detail__badges">
              {course.domain ? <Badge tone="brand">{course.domain}</Badge> : null}
              <Badge tone="info">{course.cardBadge}</Badge>
            </div>
            <h1 className="course-detail__title">{course.title}</h1>
            {/* الوصف ببنيته: عناوين الأدمن ونقاطه لا تُسطَّح في فقرة واحدة. */}
            <PlainProse
              className="course-detail__desc"
              source={course.description ?? course.summary}
              fallback="تفاصيل الدورة ستُنشر قريباً."
            />
          </div>

          <aside className="course-detail__side">
            <p className="course-detail__price">{priceBlock}</p>

            {/* لا خصم على صفر — ولا يُشهر إلا حيث يُدفع مال. */}
            {isFree ? null : <StudentDiscountNotice subject="هذه الدورة" />}

            <Button
              className="course-detail__action"
              variant="primary"
              block
              disabled={busy}
              onClick={onAction}
            >
              {busy ? 'جارٍ التسجيل…' : actionLabel}
            </Button>

            {error ? (
              <p className="course-detail__error" role="alert">
                {error}
              </p>
            ) : null}

            {isFree ? null : (
              <p className="course-detail__policy">
                الدفع آمن، وتبقى الدورة في حسابك —{' '}
                <Link to="/refund-policy">اطّلع على سياسة الاسترجاع</Link>
              </p>
            )}
          </aside>
        </header>

        {/* لا صفّ لحقل لا يعرفه الباكند: صفٌّ فارغ أسوأ من غيابه. */}
        <dl className="course-detail__facts">
          {course.domain ? (
            <div>
              <dt>المجال</dt>
              <dd>{course.domain}</dd>
            </div>
          ) : null}
          {course.levelLabel ? (
            <div>
              <dt>المستوى</dt>
              <dd>{course.levelLabel}</dd>
            </div>
          ) : null}
          {course.durationLabel ? (
            <div>
              <dt>المدة</dt>
              <dd>{course.durationLabel}</dd>
            </div>
          ) : null}
          {course.mentorName ? (
            <div>
              <dt>يقدّمها</dt>
              <dd>{course.mentorName}</dd>
            </div>
          ) : null}
        </dl>
      </Container>

      {/*
        شريط الشراء للجوال: البطاقة تلتصق على الشاشات الواسعة وحدها، وعلى
        الجوال تبقى أعلى الصفحة فيقرأ الزائر الوصف كلّه ثم لا يجد أين يشتري.
      */}
      <div className="course-detail__mobile-bar">
        <div className="course-detail__mobile-price">
          {isFree ? (
            <span>مجاناً</span>
          ) : (
            <SaudiRiyalAmount amount={course.priceSar} fractionDigits={0} />
          )}
        </div>
        <Button variant="primary" disabled={busy} onClick={onAction}>
          {busy ? 'جارٍ…' : actionLabel}
        </Button>
      </div>
    </div>
  )
}
