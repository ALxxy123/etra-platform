import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { CourseCard } from '../components/CourseCard/CourseCard'
import { InputField, SelectField } from '../components/InputField/InputField'
import { Modal } from '../components/Modal/Modal'
import { formatArNumber, sampleCourses } from '../fixtures/common'
import {
  SUBSCRIPTION_COMPARISON,
  SUBSCRIPTION_TIERS,
  type BillingPeriod,
  type SubscriptionTier,
} from '../fixtures/storeSubscriptions'
import { addCourseToCart, courseToCartItem, isEtraSessionAuthed } from '../lib/cartStorage'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import { fetchCourseBySlug, searchCoursesFromBackend } from '../lib/backendData'
import { formatArCurrency } from '../lib/formatAr'
import { AnalyticsEvent, track } from '../../lib/analytics'
import './store-page.css'

/**
 * نوعا المنتج الحقيقيان في قاعدة البيانات (`CourseKind`) لا غير. كانت هنا
 * أربعة خيارات: اثنان بلا أي منتج يطابقهما أبداً، و«معسكر» يُسنَد لكل دورة
 * مدفوعة لأن التصنيف كان يُشتقّ من السعر لا من النوع.
 */
type StoreKindFilter = 'course' | 'bootcamp'
const STORE_KIND_KEYS = new Set<StoreKindFilter>(['course', 'bootcamp'])

const STORE_KIND_LABELS: Record<StoreKindFilter, string> = {
  course: 'دورات',
  bootcamp: 'معسكرات',
}

type PriceFilter = 'all' | 'free' | 'under200' | '200to280' | 'over280'
type DurationFilter = 'all' | 'short' | 'medium' | 'long'
type SortKey = 'priceAsc' | 'priceDesc' | 'durationAsc' | 'durationDesc'

type StoreCourse = (typeof sampleCourses)[number]

/** خطة اشتراك كما يعرّفها الخادم في `/settings/plans`. */
type PlanOption = { plan: 'MONTHLY' | 'YEARLY'; name: string; price: number }

const EMPTY_PLANS: PlanOption[] = []

function featureLines(f: SubscriptionTier['features']): { label: string; value: string }[] {
  return [
    { label: 'الفيديوهات المسجّلة', value: f.videoLibrary ? 'مشمول' : '—' },
    { label: 'محرر الأكواد', value: f.codeEditor ? 'مشمول' : '—' },
    { label: 'الجلسات المباشرة', value: f.liveSessions ? 'مشمول' : '—' },
    { label: 'جلسات الإرشاد', value: f.mentoringSessions > 0 ? `${formatArNumber(f.mentoringSessions)} / شهر` : '—' },
    { label: 'ديسكورد إترا', value: f.discord ? 'مشمول' : '—' },
  ]
}

export function StoreSubscriptionsPage() {
  const [period, setPeriod] = useState<BillingPeriod>('monthly')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  // الأسعار تُقرأ من إعدادات المنصة لا من ثوابت الواجهة: تغييرها من لوحة
  // الأدمن يسري على الشراء فوراً، فبطاقة بسعر ثابت كانت ستعرض غير ما يُحاسَب به.
  //
  // ولهذا لا يوجد سعر احتياطي هنا: الارتداد إلى ثابت في الكود عند فشل الطلب
  // كان يعرض ٤٩ ريالاً بينما يحاسب الخادم بما ضبطه الأدمن.
  const plans = useBackendResource<PlanOption[]>({
    path: '/settings/plans',
    initial: EMPTY_PLANS,
    auth: false,
    isEmpty: (value) => value.length === 0,
    errorMessage: 'تعذّر تحميل الأسعار. حاول مجدداً.',
  })
  const activePlan = plans.data.find(
    (plan) => plan.plan === (period === 'yearly' ? 'YEARLY' : 'MONTHLY'),
  )
  const pricesReady = Boolean(activePlan)

  async function startSubscriptionCheckout() {
    if (!isEtraSessionAuthed()) {
      navigate(`/register?next=${encodeURIComponent('/store/subscriptions')}`)
      return
    }

    setBusy(true)
    setError(null)
    try {
      track(AnalyticsEvent.CHECKOUT_STARTED, { kind: 'subscription', period })
      const checkout = await backendPost<{ paymentUrl: string }>('/payments/subscription', {
        plan: period === 'yearly' ? 'YEARLY' : 'MONTHLY',
      })
      window.location.href = checkout.paymentUrl
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر بدء الاشتراك. حاول مجدداً.'))
      setBusy(false)
    }
  }

  return (
    <div className="store-page store-page--subs">
      <header className="store-page__hero">
        <Container>
          <div className="store-page__hero-inner">
            <p className="store-page__badge">متجر إترا — الاشتراكات</p>
            <h1 className="store-page__title">باقات العضوية</h1>
            <p className="store-page__lead">
              عضوية واحدة مرتبطة بالباكند، مع اختيار فوترة شهرية أو سنوية.
            </p>
            <p className="store-subs__cross">
              <Link to="/store/products" className="store-subs__cross-link">
                ← الدورات والخدمات الفردية
              </Link>
            </p>
          </div>
        </Container>
      </header>

      <div className="store-page__main">
        <Container>
          <div className="store-subs__toggle-row">
            <div className="store-subs__toggle-wrap" role="group" aria-label="دورة الفوترة">
            <button
              type="button"
              className={`store-subs__toggle${period === 'monthly' ? ' store-subs__toggle--active' : ''}`.trim()}
              onClick={() => setPeriod('monthly')}
            >
              شهري
            </button>
            <button
              type="button"
              className={`store-subs__toggle${period === 'yearly' ? ' store-subs__toggle--active' : ''}`.trim()}
              onClick={() => setPeriod('yearly')}
            >
              سنوي
              <span className="store-subs__toggle-hint"> وفّر حتى ٢٠٪</span>
            </button>
            </div>
          </div>

          <div className="store-subs__cards">
            {SUBSCRIPTION_TIERS.map((tier) => (
              <article
                key={tier.id}
                className="store-subs-card store-subs-card--featured"
              >
                {tier.badge ? (
                  <div className="store-subs-card__badge-wrap">
                    <Badge tone="brand">{tier.badge}</Badge>
                  </div>
                ) : null}
                <h2 className="store-subs-card__name">{activePlan?.name ?? tier.name}</h2>
                <p className="store-subs-card__desc">{tier.description}</p>
                <p className="store-subs-card__price">
                  {activePlan ? (
                    <>
                      <span className="store-subs-card__amount">
                        {formatArCurrency(activePlan.price)}
                      </span>
                      <span className="store-subs-card__period">
                        {period === 'yearly' ? '/ سنة' : '/ شهر'}
                      </span>
                    </>
                  ) : (
                    <span className="store-subs-card__amount" role="status">
                      {plans.status === 'loading' ? 'جارٍ تحميل السعر...' : 'السعر غير متاح حالياً'}
                    </span>
                  )}
                </p>
                {plans.status === 'error' ? (
                  <p className="store-subs-card__desc" role="alert">
                    {plans.error}{' '}
                    <button type="button" className="store-subs__cross-link" onClick={plans.retry}>
                      إعادة المحاولة
                    </button>
                  </p>
                ) : null}
                <div className="store-subs-card__domains">
                  <p className="store-subs-card__domains-label">المجالات والمسارات</p>
                  <ul>
                    {tier.domainsIncluded.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
                <ul className="store-subs-card__features">
                  {featureLines(tier.features).map((row) => (
                    <li key={row.label}>
                      <span className="store-subs-card__feat-label">{row.label}</span>
                      <span className="store-subs-card__feat-val">{row.value}</span>
                    </li>
                  ))}
                </ul>
                <Button
                  variant="primary"
                  block
                  className="store-subs-card__cta"
                  onClick={startSubscriptionCheckout}
                  disabled={busy || !pricesReady}
                >
                  {busy ? 'جارٍ التحويل للدفع...' : 'اشترك الآن'}
                </Button>
                {error ? (
                  <p className="store-subs-card__desc" role="alert">
                    {error}
                  </p>
                ) : null}
              </article>
            ))}
          </div>

          <section className="store-subs-compare" aria-labelledby="store-subs-compare-title">
            <h2 id="store-subs-compare-title" className="store-subs-compare__title">
              جدول مقارنة المميزات
            </h2>
            <div className="store-subs-compare__scroll">
              <table className="store-subs-compare__table">
                <thead>
                  <tr>
                    <th scope="col">الميزة</th>
                    <th scope="col">عضوية إترا</th>
                  </tr>
                </thead>
                <tbody>
                  {SUBSCRIPTION_COMPARISON.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="store-subs-compare__note">
              الدفع الآمن عبر مدى وفيزا وماستركارد وApple Pay. الأسعار نهائية ولا تُضاف عليها ضرائب.
            </p>
          </section>
        </Container>
      </div>
    </div>
  )
}

function matchesPrice(c: StoreCourse, pf: PriceFilter): boolean {
  if (pf === 'all') return true
  if (pf === 'free') return c.priceSar === 0
  if (pf === 'under200') return c.priceSar > 0 && c.priceSar < 200
  if (pf === '200to280') return c.priceSar >= 200 && c.priceSar <= 280
  if (pf === 'over280') return c.priceSar > 280
  return true
}

function matchesDuration(c: StoreCourse, df: DurationFilter): boolean {
  if (df === 'all') return true
  const h = c.durationHours
  // بلا مدّة مُسنَدة لا تُطابق أي نطاق: إدراجها في «قصيرة» ادّعاء لا نملكه.
  if (h === undefined) return false
  if (df === 'short') return h <= 10
  if (df === 'medium') return h > 10 && h <= 35
  if (df === 'long') return h > 35
  return true
}

export function StoreProductsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [detail, setDetail] = useState<StoreCourse | null>(null)

  const q = (searchParams.get('q') ?? '').trim().toLowerCase()
  const kindParam = searchParams.get('kind')
  const kindFilter: StoreKindFilter | null =
    kindParam && STORE_KIND_KEYS.has(kindParam as StoreKindFilter) ? (kindParam as StoreKindFilter) : null
  const domainParam = searchParams.get('domain') ?? 'all'
  const priceFilter = (searchParams.get('price') ?? 'all') as PriceFilter
  const durationFilter = (searchParams.get('dur') ?? 'all') as DurationFilter
  const sortKey = (searchParams.get('sort') ?? 'priceAsc') as SortKey

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams)
      if (!value || value === 'all') next.delete(key)
      else next.set(key, value)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  // بحث خادمي حقيقي عبر كامل الكتالوج عند إدخال استعلام (حرفان+)، مع debounce.
  const [liveResults, setLiveResults] = useState<StoreCourse[] | null>(null)
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    if (q.length < 2) {
      setLiveResults(null)
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(() => {
      searchCoursesFromBackend(q)
        .then((results) => {
          if (!cancelled) setLiveResults(results)
        })
        .catch(() => {
          if (!cancelled) setLiveResults(null)
        })
        .finally(() => {
          if (!cancelled) setSearching(false)
        })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [q])

  const usingLive = liveResults !== null
  const sourceCourses = liveResults ?? sampleCourses

  // الرابط العام `/courses/:slug` يفتح تفاصيل الدورة مباشرة. الجلب من الخادم
  // لا من القائمة المحمّلة: زائر يصل من نتيجة بحث أو رابط مشارَك لم يمرّ على
  // الكتالوج أصلاً، فقد لا تكون دورته ضمن ما حُمِّل.
  const { slug: routeSlug } = useParams<{ slug?: string }>()
  useEffect(() => {
    if (!routeSlug) return
    const known = sourceCourses.find((c) => c.slug === routeSlug)
    if (known) {
      setDetail(known)
      return
    }
    let cancelled = false
    void fetchCourseBySlug(routeSlug).then((course) => {
      if (!cancelled && course) setDetail(course)
    })
    return () => {
      cancelled = true
    }
    // القائمة تُعاد بناؤها مع كل بحث؛ الاعتماد على الـslug وحده يمنع إعادة
    // فتح النافذة بعد أن يغلقها المستخدم.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSlug])

  const uniqueDomains = useMemo(() => {
    const s = new Set<string>()
    // الدورات بلا تصنيف لا تضيف خياراً فارغاً إلى قائمة المجالات.
    sourceCourses.forEach((c) => {
      if (c.domain) s.add(c.domain)
    })
    return [...s].sort((a, b) => a.localeCompare(b, 'ar'))
  }, [sourceCourses])

  const filtered = useMemo(() => {
    let list = [...sourceCourses]
    if (kindFilter) list = list.filter((c) => c.filterKey === kindFilter)
    if (domainParam !== 'all') list = list.filter((c) => c.domain === domainParam)
    list = list.filter((c) => matchesPrice(c, priceFilter))
    list = list.filter((c) => matchesDuration(c, durationFilter))
    // البحث النصّي المحلي فقط عند عدم استخدام بحث الباكند (لتفادي إخفاء نتائج طابقت الوصف).
    if (q && !usingLive) {
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          (c.domain?.toLowerCase().includes(q) ?? false) ||
          (c.summary?.toLowerCase().includes(q) ?? false) ||
          c.cardBadge.toLowerCase().includes(q),
      )
    }
    list.sort((a, b) => {
      // الدورات بلا مدّة مُسنَدة تُرتَّب أخيراً بدل أن تُعامَل كصفر ساعة.
      const aHours = a.durationHours ?? Number.POSITIVE_INFINITY
      const bHours = b.durationHours ?? Number.POSITIVE_INFINITY
      switch (sortKey) {
        case 'priceDesc':
          return b.priceSar - a.priceSar
        case 'durationAsc':
          return aHours - bHours
        case 'durationDesc':
          return (b.durationHours ?? 0) - (a.durationHours ?? 0)
        case 'priceAsc':
        default:
          return a.priceSar - b.priceSar
      }
    })
    return list
  }, [sourceCourses, usingLive, domainParam, durationFilter, kindFilter, priceFilter, q, sortKey])

  const handleAddToCart = (courseId: string) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent('/store/products')}`)
      return
    }
    const item = courseToCartItem(courseId)
    if (item) addCourseToCart(item)
  }

  // تسجيل مباشر في دورة مجانية عبر الباكند (بدل السلة).
  const [enrollingId, setEnrollingId] = useState<string | null>(null)
  const enrollFree = async (courseId: string) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent('/store/products')}`)
      return
    }
    setEnrollingId(courseId)
    try {
      await backendPost('/enrollments', { courseId })
      track(AnalyticsEvent.ENROLL_FREE, { courseId })
      navigate('/student/courses')
    } catch (err) {
      // 409 = مسجّل مسبقاً → انتقل لدوراتي؛ غير ذلك رسالة خطأ.
      if (err instanceof Error && err.message.includes('409')) {
        navigate('/student/courses')
      } else {
        window.alert('تعذّر التسجيل في الدورة. تأكد من تسجيل الدخول وحاول مجدداً.')
      }
    } finally {
      setEnrollingId(null)
    }
  }

  const primaryAction = (c: StoreCourse) =>
    c.priceSar === 0 ? () => void enrollFree(c.id) : () => handleAddToCart(c.id)
  const primaryLabel = (c: StoreCourse) => (c.priceSar === 0 ? 'سجّل مجاناً' : 'شراء / تسجيل')

  useEffect(() => {
    if (!detail) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetail(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detail])

  return (
    <div className="store-page store-page--products">
      <header className="store-page__hero">
        <Container>
          <div className="store-page__hero-inner">
            <p className="store-page__badge">متجر إترا — المنتجات</p>
            <h1 className="store-page__title">دورات، معسكرات، وورش</h1>
            <p className="store-page__lead">
              اشترِ دورة أو ورشة أو معسكراً كخدمة فردية — صفِّ حسب المجال والسعر والمدة، واطلع على التفاصيل قبل
              الشراء.
            </p>
            {kindFilter ? (
              <p className="store-page__filter-chip" role="status">
                يعرض الآن: {STORE_KIND_LABELS[kindFilter]}
              </p>
            ) : null}
            <p className="store-subs__cross">
              <Link to="/store/subscriptions" className="store-subs__cross-link">
                باقات الاشتراك الشهرية والسنوية ←
              </Link>
            </p>
          </div>
        </Container>
      </header>

      <div className="store-page__main">
        <Container>
          <div className="store-page__layout store-layout">
            <aside className="store-sidebar">
              <div className="store-sidebar__inner">
                <h2 className="store-sidebar__title">تصفية وفرز</h2>
                <div className="store-products__search-block">
                  <InputField
                    id="store-products-q"
                    placeholder="ابحث بالعنوان، المجال، أو المرشد..."
                    aria-label="بحث في المنتجات"
                    value={searchParams.get('q') ?? ''}
                    onChange={(e) => setParam('q', e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <p className="store-sidebar__section-label">المجال</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-domain"
                    aria-label="تصفية حسب المجال"
                    value={domainParam}
                    onChange={(e) => setParam('domain', e.target.value)}
                  >
                    <option value="all">كل المجالات</option>
                    {uniqueDomains.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <p className="store-sidebar__section-label">السعر</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-price"
                    aria-label="تصفية حسب السعر"
                    value={priceFilter}
                    onChange={(e) => setParam('price', e.target.value)}
                  >
                    <option value="all">كل الأسعار</option>
                    <option value="free">مجاني</option>
                    <option value="under200">أقل من ٢٠٠ ر.س</option>
                    <option value="200to280">٢٠٠ — ٢٨٠ ر.س</option>
                    <option value="over280">أعلى من ٢٨٠ ر.س</option>
                  </SelectField>
                </div>
                <p className="store-sidebar__section-label">المدة (تقريبية)</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-dur"
                    aria-label="تصفية حسب المدة"
                    value={durationFilter}
                    onChange={(e) => setParam('dur', e.target.value)}
                  >
                    <option value="all">كل المدد</option>
                    <option value="short">قصيرة (حتى ١٠ ساعات)</option>
                    <option value="medium">متوسطة (١١ — ٣٥ ساعة)</option>
                    <option value="long">طويلة (أكثر من ٣٥ ساعة)</option>
                  </SelectField>
                </div>
                <p className="store-sidebar__section-label">نوع العرض</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-kind"
                    aria-label="تصفية حسب نوع المنتج"
                    value={kindParam ?? 'all'}
                    onChange={(e) => setParam('kind', e.target.value === 'all' ? '' : e.target.value)}
                  >
                    <option value="all">الكل</option>
                    <option value="course">دورات</option>
                    <option value="bootcamp">معسكرات</option>
                  </SelectField>
                </div>
                <div className="store-sidebar__actions">
                  <Button
                    type="button"
                    variant="ghost"
                    block
                    className="store-sidebar__btn-reset"
                    onClick={() => setSearchParams({}, { replace: true })}
                  >
                    إعادة ضبط الفلاتر
                  </Button>
                </div>
              </div>
            </aside>

            <div className="store-page__content">
              <div className="store-page__toolbar">
                <span className="store-page__count">
                  {searching ? (
                    'جارٍ البحث في كل الدورات...'
                  ) : (
                    <>
                      <span>{formatArNumber(filtered.length)}</span> منتج متاح
                      {usingLive ? ' (نتائج بحث مباشرة)' : ''}
                    </>
                  )}
                </span>
                <div className="store-page__sort">
                  <SelectField
                    aria-label="ترتيب النتائج"
                    id="store-sort"
                    value={sortKey}
                    onChange={(e) => setParam('sort', e.target.value)}
                  >
                    <option value="priceAsc">السعر: من الأقل للأعلى</option>
                    <option value="priceDesc">السعر: من الأعلى للأقل</option>
                    <option value="durationAsc">المدة: الأقصر أولاً</option>
                    <option value="durationDesc">المدة: الأطول أولاً</option>
                  </SelectField>
                </div>
              </div>
              {filtered.length === 0 ? (
                <p className="store-products__empty" role="status">
                  {searching
                    ? 'جارٍ البحث...'
                    : usingLive
                      ? 'لا توجد دورات مطابقة لبحثك في المنصة.'
                      : 'لا توجد منتجات مطابقة. جرّب توسيع البحث أو إعادة ضبط الفلاتر.'}
                </p>
              ) : (
                <div className="store-page__grid">
                  {filtered.map((c) => (
                    <CourseCard
                      key={c.id}
                      domain={c.domain}
                      title={c.title}
                      price={c.price}
                      thumbnail={c.thumbnailUrl}
                      durationLabel={c.durationLabel}
                      statusBadge={c.cardBadge}
                      cta="التفاصيل"
                      onDetailsClick={() => setDetail(c)}
                      onAddToCart={primaryAction(c)}
                      primaryActionLabel={primaryLabel(c)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </Container>
      </div>

      <Modal
        open={detail !== null}
        title={detail?.title ?? ''}
        onClose={() => setDetail(null)}
        footer={
          detail ? (
            <div className="store-products-modal__footer">
              <span className="store-products-modal__price">{detail.price}</span>
              <div className="store-products-modal__actions">
                <Button type="button" variant="secondary" onClick={() => setDetail(null)}>
                  إغلاق
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={enrollingId === detail.id}
                  onClick={() => {
                    primaryAction(detail)()
                    if (detail.priceSar !== 0) setDetail(null)
                  }}
                >
                  {primaryLabel(detail)}
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {detail ? (
          <div className="store-products-modal__body">
            <div className="store-products-modal__meta">
              <Badge tone="brand">{detail.domain}</Badge>
              <Badge tone="info">{detail.cardBadge}</Badge>
            </div>
            {detail.summary ? (
              <p className="store-products-modal__lead">{detail.summary}</p>
            ) : null}
            {/* لا صفوف لحقول لا يعرفها الباكند: صفّ فارغ أسوأ من غيابه. */}
            <dl className="store-products-modal__dl">
              <div>
                <dt>النوع</dt>
                <dd>{STORE_KIND_LABELS[detail.filterKey]}</dd>
              </div>
              {detail.domain ? (
                <div>
                  <dt>المجال</dt>
                  <dd>{detail.domain}</dd>
                </div>
              ) : null}
              {detail.durationLabel ? (
                <div>
                  <dt>المدة</dt>
                  <dd>{detail.durationLabel}</dd>
                </div>
              ) : null}
              <div>
                <dt>السعر</dt>
                <dd>{detail.price}</dd>
              </div>
            </dl>
            {detail.detailBullets.length ? (
              <>
                <h3 className="store-products-modal__h3">ما الذي ستستفيد منه؟</h3>
                <ul className="store-products-modal__bullets">
                  {detail.detailBullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
