import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { CourseCard } from "../components/CourseCard/CourseCard";
import { InputField, SelectField } from "../components/InputField/InputField";
import { Modal } from "../components/Modal/Modal";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { formatArNumber, type PrototypeCourse } from "../fixtures/common";
import {
  addCourseToCart,
  isEtraSessionAuthed,
  productToCartItem,
} from "../lib/cartStorage";
import { backendGet, backendPost } from "../lib/backendClient";
import {
  STORE_PAGE_SIZE,
  fetchCourseBySlug,
  fetchStoreCatalogue,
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

/*
 * حدود النطاقات ومفاتيح الترتيب صارت في الباكند
 * (`CATALOG_PRICE_BANDS` / `CATALOG_DURATION_BANDS` / `CATALOG_SORTS`).
 * ما بقي هنا أسماء الخيارات في القائمة فقط — والقيم تُمرَّر كما هي.
 */
type PriceFilter = "all" | "free" | "under200" | "200to280" | "over280";
type DurationFilter = "all" | "short" | "medium" | "long";
type SortKey =
  | "newest"
  | "priceAsc"
  | "priceDesc"
  | "durationAsc"
  | "durationDesc";

const SORT_KEYS = new Set<SortKey>([
  "newest",
  "priceAsc",
  "priceDesc",
  "durationAsc",
  "durationDesc",
]);

type StoreCourse = PrototypeCourse;

type StoreCategory = { id: string; name: string };

/**
 * مرشّح المجال صار يحمل معرّف التصنيف لا اسمه.
 *
 * الروابط القديمة (`?domain=تطوير الويب`) ما زالت تصل من إشارات مرجعية ومن
 * محرّكات البحث؛ ولو أُرسل الاسم إلى `categoryId` لرفضه الخادم ولظهر المتجر
 * فارغاً. فما ليس UUID يُهمَل بوصفه «كل المجالات».
 */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function StoreProductsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [detail, setDetail] = useState<StoreCourse | null>(null);

  const q = (searchParams.get("q") ?? "").trim();
  const kindParam = searchParams.get("kind");
  const kindFilter: StoreKindFilter | null =
    kindParam && STORE_KIND_KEYS.has(kindParam as StoreKindFilter)
      ? (kindParam as StoreKindFilter)
      : null;
  const domainParam = searchParams.get("domain") ?? "all";
  const priceFilter = (searchParams.get("price") ?? "all") as PriceFilter;
  const durationFilter = (searchParams.get("dur") ?? "all") as DurationFilter;
  const sortParam = searchParams.get("sort") ?? "";
  // الافتراض «الأحدث» لا «الأرخص»: ترتيب المتجر بالسعر تصاعدياً يصدّر
  // المجاني دائماً ويدفن ما نُشر اليوم في آخر صفحة.
  const sortKey: SortKey = SORT_KEYS.has(sortParam as SortKey)
    ? (sortParam as SortKey)
    : "newest";
  const pageParam = Number(searchParams.get("page") ?? "1");
  const page = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      // أي تغيير في التصفية يعيدنا للصفحة الأولى: البقاء على الصفحة ٣ بعد
      // تضييق النتائج إلى صفحة واحدة يعرض فراغاً ويبدو «لا نتائج».
      if (key !== "page") next.delete("page");
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  /*
   * الكتالوج من الخادم في كل مرّة.
   *
   * كانت الصفحة تقرأ `sampleCourses` — لقطة إقلاع من ٢٤ دورة — وتلجأ للخادم
   * عند الكتابة في البحث وحدها. فالمتجر يعرض دائماً أوّل ٢٤ منتجاً مهما بلغ
   * عددها، ولا يعرض معسكراً واحداً أبداً (`/courses` كان يفلتر `COURSE`).
   * فصاحبُ متجرٍ كلّ منتجاته معسكرات يفتح متجره فيجده فارغاً.
   */
  const [catalogueState, setCatalogueState] = useState<{
    status: "loading" | "ready" | "error";
    items: StoreCourse[];
    total: number;
  }>({ status: "loading", items: [], total: 0 });
  const [reloadToken, setReloadToken] = useState(0);
  const categoryId =
    domainParam !== "all" && UUID_RE.test(domainParam) ? domainParam : null;

  useEffect(() => {
    let cancelled = false;
    setCatalogueState((prev) => ({ ...prev, status: "loading" }));
    // مهلة قصيرة تُبتلع ضربات المفاتيح؛ وتغيّر الفلاتر يمرّ بها بلا ضرر.
    const timer = setTimeout(
      () => {
        fetchStoreCatalogue({
          page,
          search: q.length >= 2 ? q : undefined,
          kind: kindFilter,
          categoryId,
          priceBand: priceFilter === "all" ? null : priceFilter,
          durationBand: durationFilter === "all" ? null : durationFilter,
          sort: sortKey,
        })
          .then((result) => {
            if (cancelled) return;
            setCatalogueState({
              status: "ready",
              items: result.items,
              total: result.total,
            });
          })
          .catch(() => {
            if (cancelled) return;
            setCatalogueState({ status: "error", items: [], total: 0 });
          });
      },
      q.length >= 2 ? 350 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    page,
    q,
    kindFilter,
    categoryId,
    priceFilter,
    durationFilter,
    sortKey,
    reloadToken,
  ]);

  const displayedCourses = catalogueState.items;
  const searching = catalogueState.status === "loading";
  const totalPages = Math.max(1, Math.ceil(catalogueState.total / STORE_PAGE_SIZE));
  // «جديد» يُمنح داخل الصفحة المعروضة: وسمُ الأحدث في المتجر كلّه يتطلّب
  // معرفة ما لم يُحمَّل، ووسمُ ما ليس أحدثَ هذه الصفحة ادّعاء.
  const newestId = newestPublishedId(displayedCourses);

  // مجالات المتجر من جدول التصنيفات لا من الصفحة المعروضة: اشتقاقها من
  // ٢٤ صفاً يجعل القائمة تتغيّر مع كل تصفية، ويُخفي مجالاً كل منتجاته في
  // صفحة لاحقة — فلا يمكن الوصول إليه أبداً.
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  useEffect(() => {
    let cancelled = false;
    backendGet<StoreCategory[]>("/categories", false)
      .then((rows) => {
        if (!cancelled) setCategories(rows);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  // التصفية والترتيب كلّها على الخادم الآن؛ ما يصل معروضٌ كما هو.
  const filtered = displayedCourses;
  const catalogue = useInteractiveCatalogue(
    filtered.map((course) => course.id),
  );

  const handleAddToCart = (course: StoreCourse) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent("/store/products")}`);
      return;
    }
    addCourseToCart(productToCartItem(course));
  };

  // تسجيل مباشر في دورة مجانية عبر الباكند (بدل السلة).
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const enrollFree = async (course: StoreCourse) => {
    if (!isEtraSessionAuthed()) {
      navigate(`/login?next=${encodeURIComponent("/store/products")}`);
      return;
    }
    // المعسكر المجاني يُسجَّل من صفحته: هناك المواعيد والمقاعد ورابط الدخول.
    const home =
      course.filterKey === "bootcamp"
        ? "/student/bootcamps"
        : "/student/courses";
    setEnrollingId(course.id);
    try {
      await backendPost("/enrollments", { courseId: course.id });
      track(AnalyticsEvent.ENROLL_FREE, { courseId: course.id });
      navigate(home);
    } catch (err) {
      // 409 = مسجّل مسبقاً → انتقل لدوراتي؛ غير ذلك رسالة خطأ.
      if (err instanceof Error && err.message.includes("409")) {
        navigate(home);
      } else {
        window.alert(
          "تعذّر التسجيل في الدورة. تأكد من تسجيل الدخول وحاول مجدداً.",
        );
      }
    } finally {
      setEnrollingId(null);
    }
  };

  /*
   * المعسكر لا يُشترى من بطاقة المتجر.
   *
   * صفحته تحمل ما لا تحمله البطاقة: تاريخ الانطلاق، والمقاعد المتبقية،
   * وحالة «انتهى / جارٍ»، وسياسة الاسترجاع. وإسقاطه في السلة كدورة مسجّلة
   * يبيع مقعداً في موعدٍ لم يره المشتري.
   */
  const primaryAction = (c: StoreCourse) =>
    c.filterKey === "bootcamp"
      ? () => navigate(`/bootcamps/${c.slug}`)
      : c.priceSar === 0
        ? () => void enrollFree(c)
        : () => handleAddToCart(c);
  const primaryLabel = (c: StoreCourse) =>
    c.filterKey === "bootcamp"
      ? "اكتشف المعسكر"
      : c.priceSar === 0
        ? "سجّل مجاناً"
        : "شراء / تسجيل";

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
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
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
                    "جارٍ التحميل…"
                  ) : (
                    <>
                      {/* العدد الكلّي من الخادم لا طول الصفحة: «٢٤ منتجاً»
                          في متجر فيه ٩٠ رقمٌ خاطئ يقرؤه المشتري. */}
                      <span>{formatArNumber(catalogueState.total)}</span> منتج
                      متاح
                      {totalPages > 1
                        ? ` — صفحة ${formatArNumber(page)} من ${formatArNumber(totalPages)}`
                        : ""}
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
                    <option value="newest">الأحدث أولاً</option>
                    <option value="priceAsc">السعر: من الأقل للأعلى</option>
                    <option value="priceDesc">السعر: من الأعلى للأقل</option>
                    <option value="durationAsc">المدة: الأقصر أولاً</option>
                    <option value="durationDesc">المدة: الأطول أولاً</option>
                  </SelectField>
                </div>
              </div>
              {/*
                فشل الجلب ليس «لا منتجات»: قول «لا توجد منتجات مطابقة» لصاحب
                متجر مليء بالمنتجات لأن الشبكة انقطعت يوجّهه لتغيير فلاتره
                بدل إعادة المحاولة. الحالتان مفصولتان صراحةً.
              */}
              {catalogueState.status === "error" ? (
                <div className="store-products__empty" role="alert">
                  <p>تعذّر تحميل منتجات المتجر. تحقّق من اتصالك ثم أعد المحاولة.</p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setReloadToken((t) => t + 1)}
                  >
                    إعادة المحاولة
                  </Button>
                </div>
              ) : filtered.length === 0 ? (
                <p className="store-products__empty" role="status">
                  {searching
                    ? "جارٍ التحميل…"
                    : q || kindFilter || categoryId || priceFilter !== "all" || durationFilter !== "all"
                      ? "لا توجد منتجات مطابقة. جرّب توسيع البحث أو إعادة ضبط الفلاتر."
                      : "لم تُنشر أي منتجات في المتجر بعد."}
                </p>
              ) : (
                <>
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
                          onDetailsClick={
                            c.filterKey === "bootcamp"
                              ? () => navigate(`/bootcamps/${c.slug}`)
                              : () => setDetail(c)
                          }
                          onAddToCart={primaryAction(c)}
                          primaryActionLabel={primaryLabel(c)}
                          {...interaction}
                        />
                      );
                    })}
                  </div>

                  {totalPages > 1 ? (
                    <nav
                      className="store-page__pager"
                      aria-label="صفحات المتجر"
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={page <= 1 || searching}
                        onClick={() => setParam("page", String(page - 1))}
                      >
                        السابق
                      </Button>
                      <span aria-live="polite">
                        {formatArNumber(page)} / {formatArNumber(totalPages)}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={page >= totalPages || searching}
                        onClick={() => setParam("page", String(page + 1))}
                      >
                        التالي
                      </Button>
                    </nav>
                  ) : null}
                </>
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
