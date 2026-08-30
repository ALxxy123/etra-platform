import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { CourseCard } from "../components/CourseCard/CourseCard";
import { InputField, SelectField } from "../components/InputField/InputField";
import { Modal } from "../components/Modal/Modal";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { formatArNumber, sampleCourses } from "../fixtures/common";
import {
  addCourseToCart,
  courseToCartItem,
  isEtraSessionAuthed,
} from "../lib/cartStorage";
import { backendPost } from "../lib/backendClient";
import {
  fetchCourseBySlug,
  searchCoursesFromBackend,
} from "../lib/backendData";
import { newestPublishedId } from "../lib/productCatalogue";
import { useInteractiveCatalogue } from "../lib/useInteractiveCatalogue";
import { AnalyticsEvent, track } from "../../lib/analytics";
import "./store-page.css";

/**
 * نوعا المنتج الحقيقيان في قاعدة البيانات (`CourseKind`) لا غير. كانت هنا
 * أربعة خيارات: اثنان بلا أي منتج يطابقهما أبداً، و«معسكر» يُسنَد لكل دورة
 * مدفوعة لأن التصنيف كان يُشتقّ من السعر لا من النوع.
 */
type StoreKindFilter = "course" | "bootcamp";
const STORE_KIND_KEYS = new Set<StoreKindFilter>(["course", "bootcamp"]);

const STORE_KIND_LABELS: Record<StoreKindFilter, string> = {
  course: "دورات",
  bootcamp: "معسكرات",
};

type PriceFilter = "all" | "free" | "under200" | "200to280" | "over280";
type DurationFilter = "all" | "short" | "medium" | "long";
type SortKey = "priceAsc" | "priceDesc" | "durationAsc" | "durationDesc";

type StoreCourse = (typeof sampleCourses)[number];

function matchesPrice(c: StoreCourse, pf: PriceFilter): boolean {
  if (pf === "all") return true;
  if (pf === "free") return c.priceSar === 0;
  if (pf === "under200") return c.priceSar > 0 && c.priceSar < 200;
  if (pf === "200to280") return c.priceSar >= 200 && c.priceSar <= 280;
  if (pf === "over280") return c.priceSar > 280;
  return true;
}

function matchesDuration(c: StoreCourse, df: DurationFilter): boolean {
  if (df === "all") return true;
  const h = c.durationHours;
  // بلا مدّة مُسنَدة لا تُطابق أي نطاق: إدراجها في «قصيرة» ادّعاء لا نملكه.
  if (h === undefined) return false;
  if (df === "short") return h <= 10;
  if (df === "medium") return h > 10 && h <= 35;
  if (df === "long") return h > 35;
  return true;
}

export function StoreProductsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [detail, setDetail] = useState<StoreCourse | null>(null);

  const q = (searchParams.get("q") ?? "").trim().toLowerCase();
  const kindParam = searchParams.get("kind");
  const kindFilter: StoreKindFilter | null =
    kindParam && STORE_KIND_KEYS.has(kindParam as StoreKindFilter)
      ? (kindParam as StoreKindFilter)
      : null;
  const domainParam = searchParams.get("domain") ?? "all";
  const priceFilter = (searchParams.get("price") ?? "all") as PriceFilter;
  const durationFilter = (searchParams.get("dur") ?? "all") as DurationFilter;
  const sortKey = (searchParams.get("sort") ?? "priceAsc") as SortKey;

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // بحث خادمي حقيقي عبر كامل الكتالوج عند إدخال استعلام (حرفان+)، مع debounce.
  const [liveResults, setLiveResults] = useState<StoreCourse[] | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (q.length < 2) {
      setLiveResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchCoursesFromBackend(q)
        .then((results) => {
          if (!cancelled) setLiveResults(results);
        })
        .catch(() => {
          if (!cancelled) setLiveResults(null);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  const usingLive = liveResults !== null;
  // المجموعة الأصلية وحدها تمنح «جديد»؛ البحث لا يرقّي نتيجة أقدم.
  const sourceCourses = sampleCourses;
  const displayedCourses = liveResults ?? sourceCourses;
  const newestId = newestPublishedId(sourceCourses);

  // الرابط العام `/courses/:slug` يفتح تفاصيل الدورة مباشرة. الجلب من الخادم
  // لا من القائمة المحمّلة: زائر يصل من نتيجة بحث أو رابط مشارَك لم يمرّ على
  // الكتالوج أصلاً، فقد لا تكون دورته ضمن ما حُمِّل.
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  useEffect(() => {
    if (!routeSlug) return;
    const known = displayedCourses.find((c) => c.slug === routeSlug);
    if (known) {
      setDetail(known);
      return;
    }
    let cancelled = false;
    void fetchCourseBySlug(routeSlug).then((course) => {
      if (!cancelled && course) setDetail(course);
    });
    return () => {
      cancelled = true;
    };
    // القائمة تُعاد بناؤها مع كل بحث؛ الاعتماد على الـslug وحده يمنع إعادة
    // فتح النافذة بعد أن يغلقها المستخدم.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSlug]);

  const uniqueDomains = useMemo(() => {
    const s = new Set<string>();
    // الدورات بلا تصنيف لا تضيف خياراً فارغاً إلى قائمة المجالات.
    displayedCourses.forEach((c) => {
      if (c.domain) s.add(c.domain);
    });
    return [...s].sort((a, b) => a.localeCompare(b, "ar"));
  }, [displayedCourses]);

  const filtered = useMemo(() => {
    let list = [...displayedCourses];
    if (kindFilter) list = list.filter((c) => c.filterKey === kindFilter);
    if (domainParam !== "all")
      list = list.filter((c) => c.domain === domainParam);
    list = list.filter((c) => matchesPrice(c, priceFilter));
    list = list.filter((c) => matchesDuration(c, durationFilter));
    // البحث النصّي المحلي فقط عند عدم استخدام بحث الباكند (لتفادي إخفاء نتائج طابقت الوصف).
    if (q && !usingLive) {
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          (c.domain?.toLowerCase().includes(q) ?? false) ||
          (c.summary?.toLowerCase().includes(q) ?? false) ||
          c.cardBadge.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => {
      // الدورات بلا مدّة مُسنَدة تُرتَّب أخيراً بدل أن تُعامَل كصفر ساعة.
      const aHours = a.durationHours ?? Number.POSITIVE_INFINITY;
      const bHours = b.durationHours ?? Number.POSITIVE_INFINITY;
      switch (sortKey) {
        case "priceDesc":
          return b.priceSar - a.priceSar;
        case "durationAsc":
          return aHours - bHours;
        case "durationDesc":
          return (b.durationHours ?? 0) - (a.durationHours ?? 0);
        case "priceAsc":
        default:
          return a.priceSar - b.priceSar;
      }
    });
    return list;
  }, [
    displayedCourses,
    usingLive,
    domainParam,
    durationFilter,
    kindFilter,
    priceFilter,
    q,
    sortKey,
  ]);
  const catalogue = useInteractiveCatalogue(
    filtered.map((course) => course.id),
  );

  const handleAddToCart = (courseId: string) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent("/store/products")}`);
      return;
    }
    const item = courseToCartItem(courseId);
    if (item) addCourseToCart(item);
  };

  // تسجيل مباشر في دورة مجانية عبر الباكند (بدل السلة).
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const enrollFree = async (courseId: string) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent("/store/products")}`);
      return;
    }
    setEnrollingId(courseId);
    try {
      await backendPost("/enrollments", { courseId });
      track(AnalyticsEvent.ENROLL_FREE, { courseId });
      navigate("/student/courses");
    } catch (err) {
      // 409 = مسجّل مسبقاً → انتقل لدوراتي؛ غير ذلك رسالة خطأ.
      if (err instanceof Error && err.message.includes("409")) {
        navigate("/student/courses");
      } else {
        window.alert(
          "تعذّر التسجيل في الدورة. تأكد من تسجيل الدخول وحاول مجدداً.",
        );
      }
    } finally {
      setEnrollingId(null);
    }
  };

  const primaryAction = (c: StoreCourse) =>
    c.priceSar === 0
      ? () => void enrollFree(c.id)
      : () => handleAddToCart(c.id);
  const primaryLabel = (c: StoreCourse) =>
    c.priceSar === 0 ? "سجّل مجاناً" : "شراء / تسجيل";

  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetail(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detail]);

  return (
    <div className="store-page store-page--products">
      <header className="store-page__hero">
        <Container>
          <div className="store-page__hero-inner">
            <p className="store-page__badge">متجر إترا</p>
            <h1 className="store-page__title">دورات ومعسكرات وورش وإرشاد</h1>
            <p className="store-page__lead">
              كل برنامج معروض بسعره ومدّته وتفاصيله. صفِّ حسب المجال أو السعر أو
              المدّة، واطّلع على ما يشمله البرنامج قبل الشراء.
            </p>
            {kindFilter ? (
              <p className="store-page__filter-chip" role="status">
                يعرض الآن: {STORE_KIND_LABELS[kindFilter]}
              </p>
            ) : null}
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
                    value={searchParams.get("q") ?? ""}
                    onChange={(e) => setParam("q", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <p className="store-sidebar__section-label">المجال</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-domain"
                    aria-label="تصفية حسب المجال"
                    value={domainParam}
                    onChange={(e) => setParam("domain", e.target.value)}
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
                    onChange={(e) => setParam("price", e.target.value)}
                  >
                    <option value="all">كل الأسعار</option>
                    <option value="free">مجاني</option>
                    <option value="under200">أقل من ٢٠٠</option>
                    <option value="200to280">من ٢٠٠ إلى ٢٨٠</option>
                    <option value="over280">أعلى من ٢٨٠</option>
                  </SelectField>
                </div>
                <p className="store-sidebar__section-label">المدة (تقريبية)</p>
                <div className="store-products__select-wrap">
                  <SelectField
                    id="store-dur"
                    aria-label="تصفية حسب المدة"
                    value={durationFilter}
                    onChange={(e) => setParam("dur", e.target.value)}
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
                    value={kindParam ?? "all"}
                    onChange={(e) =>
                      setParam(
                        "kind",
                        e.target.value === "all" ? "" : e.target.value,
                      )
                    }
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
                    "جارٍ البحث في كل الدورات..."
                  ) : (
                    <>
                      <span>{formatArNumber(filtered.length)}</span> منتج متاح
                      {usingLive ? " (نتائج بحث مباشرة)" : ""}
                    </>
                  )}
                </span>
                <div className="store-page__sort">
                  <SelectField
                    aria-label="ترتيب النتائج"
                    id="store-sort"
                    value={sortKey}
                    onChange={(e) => setParam("sort", e.target.value)}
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
                    ? "جارٍ البحث..."
                    : usingLive
                      ? "لا توجد دورات مطابقة لبحثك في المنصة."
                      : "لا توجد منتجات مطابقة. جرّب توسيع البحث أو إعادة ضبط الفلاتر."}
                </p>
              ) : (
                <div className="store-page__grid" ref={catalogue.rootRef}>
                  {filtered.map((c) => {
                    const interaction = catalogue.cardProps(c.id);
                    return (
                      <CourseCard
                        key={c.id}
                        id={c.id}
                        domain={c.domain}
                        title={c.title}
                        summary={c.summary}
                        priceSar={c.priceSar}
                        compareAtPriceSar={c.compareAtPriceSar}
                        thumbnail={c.thumbnailUrl}
                        durationLabel={c.durationLabel}
                        statusBadge={c.cardBadge}
                        isNew={c.id === newestId}
                        cta="التفاصيل"
                        onDetailsClick={() => setDetail(c)}
                        onAddToCart={primaryAction(c)}
                        primaryActionLabel={primaryLabel(c)}
                        {...interaction}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </Container>
      </div>

      <Modal
        open={detail !== null}
        title={detail?.title ?? ""}
        onClose={() => setDetail(null)}
        footer={
          detail ? (
            <div className="store-products-modal__footer">
              <span className="store-products-modal__price">
                <SaudiRiyalAmount
                  amount={detail.priceSar}
                  fractionDigits={0}
                  freeLabel
                />
              </span>
              <div className="store-products-modal__actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setDetail(null)}
                >
                  إغلاق
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={enrollingId === detail.id}
                  onClick={() => {
                    primaryAction(detail)();
                    if (detail.priceSar !== 0) setDetail(null);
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
                <dd>
                  <SaudiRiyalAmount
                    amount={detail.priceSar}
                    fractionDigits={0}
                    freeLabel
                  />
                </dd>
              </div>
            </dl>
            {detail.detailBullets.length ? (
              <>
                <h3 className="store-products-modal__h3">
                  ما الذي ستستفيد منه؟
                </h3>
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
  );
}
