import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, CalendarDays } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { CouponAsk } from "../components/CouponAsk/CouponAsk";
import { EmbeddedCheckout } from "../components/EmbeddedCheckout/EmbeddedCheckout";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StudentDiscountNotice } from "../components/StudentDiscountNotice/StudentDiscountNotice";
import {
  BackendError,
  backendErrorMessage,
  backendPost,
} from "../lib/backendClient";
import { useCouponFlow } from "../lib/couponFlow";
import type { CheckoutResponse, CheckoutSession } from "./publicScreens";
import {
  bootcampDetailResourceView,
  bootcampPrimaryAction,
  formatCohortDuration,
} from "../lib/bootcampEditorial";
import {
  bootcampBadge,
  formatBootcampRange,
  type Bootcamp,
} from "../lib/bootcamps";
import { isEtraSessionAuthed } from "../lib/cartStorage";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { AnalyticsEvent, track } from "../../lib/analytics";
import { CampCard } from "../components/CampCard/CampCard";
import { PlainProse } from "../components/PlainProse/PlainProse";
import {
  PartnerLockup,
  PartnerLogo,
} from "../components/PartnerLockup/PartnerLockup";
import {
  PARTNERSHIP_LABELS,
  partnerLinkRel,
  partnershipLine,
} from "../lib/partners";
import { CampGridSkeleton } from "../components/CampCard/CampCardSkeleton";
import {
  NO_FILTERS,
  availableLevels,
  filterBootcamps,
  hasActiveFilters,
  type BootcampFilters,
  type LevelOption,
} from "../lib/bootcampFilters";
import { bootcampCover } from "../lib/bootcampMedia";
import { bootcampPricing } from "../lib/bootcampPricing";
import { newestPublishedId } from "../lib/productCatalogue";
import { useInteractiveCatalogue } from "../lib/useInteractiveCatalogue";
import { BootcampResourceState } from "./editorial/BootcampResourceState";
import {
  cleanBootcampDescription,
  formatContentDuration,
  formatLevel,
} from "./bootcampDetailContent";
import "./bootcamps.css";

const NO_BOOTCAMPS: Bootcamp[] = [];
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0;
const isMissingBootcamp = (bootcamp: Bootcamp | null) => bootcamp === null;

export function BootcampsPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: "تعذّر تحميل المعسكرات. حاول مجدداً.",
  });
  const [filters, setFilters] = useState<BootcampFilters>(NO_FILTERS);
  const levels = availableLevels(bootcamps.data);
  const newestId = newestPublishedId(
    bootcamps.data.map(({ course }) => ({
      id: course.id,
      createdAt: course.createdAt,
    })),
  );
  const visible = filterBootcamps(bootcamps.data, filters);

  return (
    <div className="bootcamps-page">
      <Container className="bootcamps-page__frame">
        <header className="bootcamps-hero" aria-labelledby="bootcamps-title">
          {/* تسمية تصنيفية لا رقم: الترقيم على الرئيسية كان يعرض فجوات بعد حذف
              أقسام، فوُحّد النمط في الصفحات التحريرية كلّها. */}
          <p className="bootcamps-index">المعسكرات</p>
          <div className="bootcamps-hero__copy">
            <h1 id="bootcamps-title">معسكرات مباشرة تنتهي بمشروع</h1>
            <p>
              يجتمع المعسكر في دفعة محدودة المقاعد بمواعيد معلنة. تتبع كل جلسة
              مباشرة تطبيقاً عملياً، ويراجع مرشد ممارس ما تبنيه حتى يكتمل
              مشروعك.
            </p>
          </div>
        </header>

        {/*
          الشريط لا يظهر إلا حين يكون هناك ما يُصفّى فعلاً: أدوات تصفية فوق
          معسكرٍ واحد ضجيج، وفوق قائمة فارغة سخرية.
        */}
        {bootcamps.status === "success" && bootcamps.data.length > 1 ? (
          <BootcampFilterBar
            filters={filters}
            levels={levels}
            onChange={setFilters}
            total={bootcamps.data.length}
            shown={visible.length}
          />
        ) : null}

        {bootcamps.status === "success" ? (
          visible.length ? (
            <BootcampCatalogue bootcamps={visible} newestId={newestId} />
          ) : (
            <div className="bootcamps-no-match" role="status">
              <p>لا معسكر يطابق بحثك.</p>
              <Button
                variant="secondary"
                onClick={() => setFilters(NO_FILTERS)}
              >
                امسح التصفية
              </Button>
            </div>
          )
        ) : bootcamps.status === "loading" ? (
          <CampGridSkeleton />
        ) : (
          <BootcampResourceState
            status={bootcamps.status}
            error={bootcamps.error}
            onRetry={bootcamps.retry}
          />
        )}
      </Container>
    </div>
  );
}

export function BootcampCatalogue({
  bootcamps,
  newestId,
}: {
  bootcamps: Bootcamp[];
  newestId: string | null;
}) {
  const visibleKey = bootcamps.map(({ course }) => course.id).join("\u0000");
  const catalogue = useInteractiveCatalogue(
    bootcamps.map(({ course }) => course.id),
  );
  const railRef = useRef<HTMLDivElement>(null);
  const [railIndex, setRailIndex] = useState(0);
  const { autoScrollId } = catalogue;

  useEffect(() => {
    setRailIndex(0);
    railRef.current?.scrollTo({ left: 0 });
  }, [visibleKey]);

  /*
   * إحضار البطاقة إلى المشهد — **للوحة المفاتيح والتثبيت وحدهما**.
   *
   * كان هذا الأثر يعتمد على البطاقة النشطة أياً كان مصدرها، فمرور المؤشّر
   * يمرّر الشريط تحت مؤشّرٍ ثابت: تخرج البطاقة من تحته وتدخل جارتها، فيقع
   * `pointerenter` جديد فيمرّر مرّة أخرى — تذبذبٌ لا يقف ما دام المؤشّر
   * فوق الشريط، وهو أظهر ما يُحسّ «تقطيعاً». و`autoScrollId` يكون `null`
   * حين يكون المصدر المؤشّر، فينكسر الدوران من أصله.
   */
  useEffect(() => {
    if (!autoScrollId) return;

    const activeIndex = bootcamps.findIndex(
      ({ course }) => course.id === autoScrollId,
    );
    const frame = requestAnimationFrame(() => {
      const cards = railRef.current?.querySelectorAll<HTMLElement>(
        "[data-catalogue-card]",
      );
      cards?.[activeIndex]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "start",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [autoScrollId, bootcamps]);

  const moveRail = (step: -1 | 1) => {
    const nextIndex = Math.max(
      0,
      Math.min(bootcamps.length - 1, railIndex + step),
    );
    const cards = railRef.current?.querySelectorAll<HTMLElement>(
      "[data-catalogue-card]",
    );
    const currentCard = cards?.[railIndex];
    const nextCard = cards?.[nextIndex];

    setRailIndex(nextIndex);
    if (currentCard && nextCard) {
      railRef.current?.scrollBy({
        left:
          nextCard.getBoundingClientRect().left -
          currentCard.getBoundingClientRect().left,
        behavior: "smooth",
      });
    }
  };

  /*
   * مزامنة عدّاد الموضع — مخنوقةً بإطار عرض واحد.
   *
   * كانت تُستدعى على كل حدث `scroll`، وتقيس `getBoundingClientRect()` لكل
   * بطاقة **مرّتين** في كل دورة اختزال (البطاقة والأقرب حالياً). فأثناء
   * تمريرٍ سلس واحد: عشرات القياسات القسرية للتخطيط في الثانية، وكلٌّ منها
   * يُبطل ما حسبه المتصفّح للتوّ. ومعها `setRailIndex` فتعاد دورة تصيير.
   *
   * الآن قياسٌ واحد لكل إطار، والقياسات كلّها تُجمع قبل أي كتابة.
   */
  const syncFrameRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (syncFrameRef.current !== null)
        cancelAnimationFrame(syncFrameRef.current);
    },
    [],
  );

  const syncRailIndex = () => {
    if (syncFrameRef.current !== null) return;

    syncFrameRef.current = requestAnimationFrame(() => {
      syncFrameRef.current = null;
      const rail = railRef.current;
      if (!rail) return;

      const railRight = rail.getBoundingClientRect().right;
      // كل الحوافّ تُقرأ دفعةً واحدة، ثم تُقارَن — لا قياس بين قياسين.
      const edges = Array.from(
        rail.querySelectorAll<HTMLElement>("[data-catalogue-card]"),
        (card) => card.getBoundingClientRect().right,
      );

      let closestIndex = 0;
      let closestDistance = Number.POSITIVE_INFINITY;
      edges.forEach((right, index) => {
        const distance = Math.abs(right - railRight);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIndex = index;
        }
      });

      setRailIndex((current) =>
        current === closestIndex ? current : closestIndex,
      );
    });
  };

  return (
    <div className="camp-catalogue" ref={catalogue.rootRef}>
      {bootcamps.length > 1 ? (
        <div className="camp-catalogue__toolbar">
          <p className="camp-catalogue__position" aria-live="polite">
            {formatArNumber(railIndex + 1)} من{" "}
            {formatArNumber(bootcamps.length)}
          </p>
          <div
            className="camp-catalogue__controls"
            role="group"
            aria-label="التنقل بين المعسكرات"
          >
            <button
              type="button"
              className="camp-catalogue__control"
              aria-label="المعسكر السابق"
              disabled={railIndex === 0}
              onClick={() => moveRail(-1)}
            >
              <ArrowRight aria-hidden size={20} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              className="camp-catalogue__control"
              aria-label="المعسكر التالي"
              disabled={railIndex === bootcamps.length - 1}
              onClick={() => moveRail(1)}
            >
              <ArrowLeft aria-hidden size={20} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={`camp-grid camp-grid--rail${
          // إيقاف الالتقاط أثناء التوسّع: `scroll-snap` يعيد المحاذاة كلّما
          // تغيّر عرض بطاقة، فيصارع حركةَ التوسّع نفسها ويقطّعها.
          catalogue.activeId ? " camp-grid--settling" : ""
        }`}
        ref={railRef}
        tabIndex={0}
        aria-label="المعسكرات المتاحة"
        onScroll={syncRailIndex}
        onPointerLeave={catalogue.onRailPointerLeave}
      >
        {bootcamps.map((bootcamp) => (
          <CampCard
            key={bootcamp.course.id}
            bootcamp={bootcamp}
            isNew={bootcamp.course.id === newestId}
            {...catalogue.cardProps(bootcamp.course.id)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * شريط تصفية المعسكرات.
 *
 * التصفية على العميل: القائمة كلّها محمَّلة أصلاً، فطلب شبكة لكل ضغطة حرف
 * يبطئ التجربة ولا يشتري شيئاً. والمنطق كلّه في `lib/bootcampFilters.ts`
 * مختبَراً وحده.
 */
function BootcampFilterBar({
  filters,
  levels,
  onChange,
  total,
  shown,
}: {
  filters: BootcampFilters;
  levels: LevelOption[];
  onChange: (next: BootcampFilters) => void;
  total: number;
  shown: number;
}) {
  const active = hasActiveFilters(filters);

  return (
    <div className="bootcamps-filters">
      <div className="bootcamps-filters__search">
        <label className="visually-hidden" htmlFor="bootcamp-search">
          ابحث في المعسكرات
        </label>
        <input
          id="bootcamp-search"
          type="search"
          value={filters.query}
          placeholder="ابحث بالعنوان أو المرشد…"
          onChange={(event) =>
            onChange({ ...filters, query: event.target.value })
          }
        />
      </div>

      <div className="bootcamps-filters__chips" role="group" aria-label="تصفية">
        <button
          type="button"
          className={`bootcamps-chip${filters.openOnly ? " bootcamps-chip--on" : ""}`}
          aria-pressed={filters.openOnly}
          onClick={() => onChange({ ...filters, openOnly: !filters.openOnly })}
        >
          التسجيل مفتوح
        </button>

        {/* المستويات الموجودة فعلاً وحدها — خيار بلا نتيجة يخذل من ضغطه. */}
        {levels.map((level) => (
          <button
            key={level.value}
            type="button"
            className={`bootcamps-chip${filters.level === level.value ? " bootcamps-chip--on" : ""}`}
            aria-pressed={filters.level === level.value}
            onClick={() =>
              onChange({
                ...filters,
                level: filters.level === level.value ? null : level.value,
              })
            }
          >
            {level.label}
            <span aria-hidden> {formatArNumber(level.count)}</span>
            <span className="visually-hidden">
              {" "}
              {formatArNumber(level.count)} معسكرات
            </span>
          </button>
        ))}
      </div>

      {/* عدّ حيّ يُنطق للقارئ الآلي: التصفية بلا تأكيد تبدو معطَّلة. */}
      <p className="bootcamps-filters__count" role="status" aria-live="polite">
        {active
          ? `${formatArNumber(shown)} من ${formatArNumber(total)}`
          : `${formatArNumber(total)} معسكرات`}
      </p>
    </div>
  );
}

export function BootcampDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const resource = useBackendResource<Bootcamp | null>({
    path: slug ? `/courses/bootcamps/${slug}` : null,
    initial: null,
    auth: false,
    isEmpty: isMissingBootcamp,
    errorMessage: "تعذّر تحميل تفاصيل المعسكر. حاول مجدداً.",
  });
  const [busy, setBusy] = useState(false);
  const [checkoutSession, setCheckoutSession] =
    useState<CheckoutSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  // خطّ الكوبون يُفتح بمجرّد الضغط على «سجّل الآن» — قبل أي تحويل للدفع.
  const couponFlow = useCouponFlow(resource.data?.course.id ?? null);
  const navigate = useNavigate();
  const resourceView = bootcampDetailResourceView(
    resource.status,
    resource.errorStatus,
  );

  /*
   * زيارة صفحة معسكر لا تترك أثراً في أي جدول — ولا يُعرف بدونها مقامُ قمع
   * الشراء: كم شخصاً رأى المعسكر مقابل من سجّل. يُرسل بعد نجاح الجلب فقط،
   * فصفحةُ ٤٠٤ ليست اطّلاعاً على معسكر.
   */
  const viewedCourseId = resource.data?.course.id ?? null;
  useEffect(() => {
    if (!viewedCourseId) return;
    track(AnalyticsEvent.COURSE_VIEWED, { courseId: viewedCourseId, slug });
  }, [slug, viewedCourseId]);

  if (resourceView === "loading") {
    return (
      <div className="bootcamp-detail">
        <Container className="bootcamp-detail__frame">
          <BootcampResourceState status="loading" />
        </Container>
      </div>
    );
  }

  if (resourceView === "not-found") {
    return (
      <div className="bootcamp-detail">
        <Container className="bootcamp-detail__frame">
          <Link className="bootcamp-detail__back" to="/bootcamps">
            كل المعسكرات ←
          </Link>
          <section className="bootcamp-detail__not-found" role="status">
            <p className="bootcamps-index">404 / معسكر غير موجود</p>
            <h1>
              {resource.status === "error"
                ? resource.error
                : "لم نجد هذا المعسكر."}
            </h1>
            <p>ربما تغيّر الرابط أو لم يعد المعسكر منشوراً.</p>
          </section>
        </Container>
      </div>
    );
  }

  if (resourceView === "error") {
    return (
      <div className="bootcamp-detail">
        <Container className="bootcamp-detail__frame">
          <Link className="bootcamp-detail__back" to="/bootcamps">
            كل المعسكرات ←
          </Link>
          <BootcampResourceState
            status="error"
            error={resource.error}
            onRetry={resource.retry}
          />
        </Container>
      </div>
    );
  }

  if (!resource.data) return null;

  const bootcamp = resource.data;
  const { course } = bootcamp;
  const badge = bootcampBadge(bootcamp);
  const cover = bootcampCover(bootcamp);
  const pricing = bootcampPricing(bootcamp);
  const action = bootcampPrimaryAction(bootcamp);
  // كلاهما `null` حين لا يضبط الأدمن تاريخين — وعندها لا يُصيَّر شيء.
  const dateRange = formatBootcampRange(bootcamp);
  const cohortDuration = formatCohortDuration(bootcamp);
  const contentDuration = formatContentDuration(course.durationMinutes);
  const level = formatLevel(course.level);
  const shortDescription = cleanBootcampDescription(course.shortDescription);
  const fullDescription = cleanBootcampDescription(course.description);
  const showFullDescription =
    fullDescription.length > 0 && fullDescription !== shortDescription;
  const status = bootcamp.enrollmentOpen
    ? course.comingSoon
      ? "قريباً — التسجيل المبكر مفتوح"
      : bootcamp.state === "RUNNING"
        ? "جارٍ الآن"
        : bootcamp.state === "AVAILABLE"
          ? "متاح الآن"
          : bootcamp.state === "ENDED"
            ? "التسجيلات والمواد متاحة"
            : "التسجيل مفتوح"
    : action;

  async function buyNow() {
    if (!isEtraSessionAuthed()) {
      navigate(
        `/login?next=${encodeURIComponent(`/bootcamps/${course.slug}`)}`,
      );
      return;
    }
    // المعسكر المجاني لا كوبون عليه: مساره تسجيل مباشر لا دفع.
    if (pricing.kind !== "free") {
      couponFlow.ask();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      /*
       * المعسكر المجاني لا يمرّ على الدفع أصلاً: `/payments/course` يرفضه
       * بـ«هذه الدورة مجانية — سجّل مباشرة»، وكانت الواجهة تعرض ذلك الرفض
       * رسالةَ خطأ حمراء تحت الزرّ. فالطالب يضغط «سجّل الآن» على معسكر
       * مجاني فيُقال له إنّه مجاني — ولا يُسجَّل. مساره `/enrollments`.
       */
      try {
        await backendPost("/enrollments", { courseId: course.id });
      } catch (err) {
        /*
         * ٤٠٩ = مسجَّل مسبقاً؛ ليس فشلاً بل وصولٌ قائم.
         *
         * كان الفحص `err.message.includes("409")` — و`message` هو نصّ الخادم
         * العربي («أنت مسجّل في هذا المعسكر بالفعل») لا رقم الحالة؛ الرقم في
         * `err.status`. فلم يطابق الشرط قطّ: من سبق تسجيله يضغط «سجّل الآن»
         * فيرى خطأً أحمر بدل أن يُنقل إلى معسكراته.
         */
        if (!(err instanceof BackendError && err.status === 409)) throw err;
      }
      track(AnalyticsEvent.ENROLL_FREE, { courseId: course.id });
      navigate(`/student/bootcamps/${course.id}`);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر التسجيل. حاول مجدداً."));
      setBusy(false);
    }
  }

  /**
   * إنشاء الدفعة والتحويل إلى بوابة الدفع — بكوبون مطبَّق أو بدونه.
   * يُستدعى من خطّ الكوبون بعد قرار المشتري، لا من زرّ الشراء مباشرة.
   */
  async function proceedToPayment(couponCode?: string) {
    setBusy(true);
    setError(null);
    try {
      track(AnalyticsEvent.CHECKOUT_STARTED, {
        kind: "bootcamp",
        slug: course.slug,
      });
      const checkout = await backendPost<CheckoutResponse>("/payments/course", {
        courseId: course.id,
        ...(couponCode ? { couponCode } : {}),
      });

      // كوبون غطّى المبلغ كاملاً: سُوّي في الخادم ويعيد صفحة النتيجة.
      if (checkout.payment.status === "PAID") {
        window.location.href = checkout.paymentUrl;
        return;
      }

      setCheckoutSession({
        paymentId: checkout.payment.id,
        paymentUrl: checkout.paymentUrl,
      });
      setBusy(false);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر بدء الشراء. حاول مجدداً."));
      setBusy(false);
    }
  }

  return (
    <div className="bootcamp-detail">
      <Container className="bootcamp-detail__frame">
        <Link className="bootcamp-detail__back" to="/bootcamps">
          كل المعسكرات ←
        </Link>

        {/* تسمية تصنيفية لا رقم: «01» كان ثابتاً في كل معسكر فلا يدلّ على شيء. */}
        <p className="bootcamps-index">
          معسكر / <span>{status}</span>
        </p>

        <header className="bootcamp-detail__header">
          <div className="bootcamp-detail__overview">
            <div className="bootcamp-detail__copy">
              {/* النوع يُشتقّ لا يُكتب ثابتاً: «مباشر» على معسكر مسجّل ادّعاء
                لا تعرفه القاعدة، ويظنّ المشتري أن جلساتها قادمة. */}
              <p className="bootcamp-detail__eyebrow">
                {course.deliveryMode === "RECORDED"
                  ? "معسكر مسجّل — يبدأ فور التسجيل"
                  : "معسكر تطبيقي مباشر"}
              </p>
              {/*
              الشراكة قبل العنوان لا بعد الوصف: «إترا × جامعة» هو ما يميّز
              هذا المعسكر عن غيره، ويُقرأ في الثانية الأولى أو لا يُقرأ.
            */}
              {bootcamp.partners?.length ? (
                <div className="bootcamp-detail__partnership">
                  <PartnerLockup partners={bootcamp.partners} variant="hero" />
                </div>
              ) : null}
              <h1>{course.title}</h1>
              {/*
              وصف الأدمن ببنيته: كان يُعرض في `<p>` واحد، فالعناوين والنقاط
              التي يكتبها تظهر أسطراً متساوية بلا تمييز — جداراً من النصّ.
            */}
              <PlainProse
                className="bootcamp-detail__summary"
                source={shortDescription}
              />

              <dl className="bootcamp-detail__decision-facts">
                {level ? (
                  <div>
                    <dt>المستوى</dt>
                    <dd>{level}</dd>
                  </div>
                ) : null}
                {cohortDuration ? (
                  <div>
                    <dt>مدة المعسكر</dt>
                    <dd>{cohortDuration}</dd>
                  </div>
                ) : null}
                {contentDuration ? (
                  <div>
                    <dt>مدة المحتوى</dt>
                    <dd>{contentDuration}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>الصيغة</dt>
                  <dd>
                    {course.deliveryMode === "RECORDED" ? "مسجّل" : "مباشر"}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="bootcamp-detail__banner">
              <img
                className={`bootcamp-detail__cover${cover.isUploaded ? "" : " bootcamp-detail__cover--curated"}`}
                src={cover.src}
                alt={cover.alt}
                loading="eager"
                decoding="async"
                width={640}
                height={640}
              />
            </div>
          </div>

          <aside className="bootcamp-detail__side">
            {/* نوع التسليم يُقرأ هنا أوّلاً: «معسكر مسجّل» لا ينتظر جلسات،
                و«مباشر» وعدٌ بمواعيد. نصّ مشتقّ من الخادم لا كلمة ثابتة. */}
            <p
              className={`bootcamp-detail__mode${course.deliveryMode === "RECORDED" ? " bootcamp-detail__mode--recorded" : ""}`}
            >
              {course.deliveryMode === "RECORDED"
                ? "معسكر مسجّل — يبدأ فور التسجيل"
                : "معسكر مباشر — جلسات بمواعيد"}
            </p>
            {/*
              الموعد بجوار النوع والسعر لا في حقائق أسفل الصفحة وحدها: «متى
              يبدأ؟» سؤال يسبق قرار الشراء، وقارئه كان يمرّ بالسعر والمميزات
              كلّها قبل أن يجد الجواب. ولا يُصيَّر إن لم يضبط الأدمن تاريخاً.
            */}
            {dateRange ? (
              <p className="bootcamp-detail__dates">
                <CalendarDays aria-hidden size={16} strokeWidth={2} />
                <span>{dateRange}</span>
              </p>
            ) : null}
            {badge ? (
              <span className="bootcamp-detail__status">{badge.text}</span>
            ) : null}
            {/*
              التسعير من `bootcampPricing` كالبطاقة تماماً. كان يُحسب هنا
              مستقلاً، فسعر غير مضبوط يصل صفراً فيُعرض «مجاناً» — وهو ادّعاء
              لا تعرفه القاعدة.
            */}
            <p className="bootcamp-detail__price">
              {pricing.kind === "free" ? (
                <>
                  <span>مجاناً</span>
                  {pricing.compareAt !== null ? (
                    <span className="bootcamp-detail__price-before">
                      <SaudiRiyalAmount
                        amount={pricing.compareAt}
                        fractionDigits={0}
                        struck
                      />
                      <span className="bootcamp-detail__saving">
                        وفّرت{" "}
                        <SaudiRiyalAmount
                          amount={pricing.savings ?? 0}
                          fractionDigits={0}
                        />
                      </span>
                    </span>
                  ) : null}
                </>
              ) : pricing.kind === "unknown" ? (
                <span className="bootcamp-detail__price-pending">
                  السعر يُعلن قريباً
                </span>
              ) : (
                <>
                  <span className="bootcamp-detail__price-now">
                    <SaudiRiyalAmount
                      amount={pricing.price}
                      fractionDigits={0}
                    />
                  </span>
                  {pricing.compareAt !== null ? (
                    <span className="bootcamp-detail__price-before">
                      <SaudiRiyalAmount
                        amount={pricing.compareAt}
                        fractionDigits={0}
                        struck
                      />
                      <span className="bootcamp-detail__saving">
                        وفّرت{" "}
                        <SaudiRiyalAmount
                          amount={pricing.savings ?? 0}
                          fractionDigits={0}
                        />
                      </span>
                    </span>
                  ) : null}
                </>
              )}
            </p>
            <p className="bootcamp-detail__policy">
              <strong>مدة الوصول: </strong>
              {course.deliveryMode === "RECORDED"
                ? "شهران تقويميان من تفعيل تسجيلك."
                : "شهران تقويميان من بدء المعسكر أو تفعيل تسجيلك، أيهما أحدث."}
            </p>

            {bootcamp.state === "ENDED" ? (
              <p className="bootcamp-detail__note">
                انتهت الجلسات المباشرة لهذا المعسكر. الشراء الآن يمنحك
                <strong> التسجيلات والمواد </strong>
                كاملةً.
              </p>
            ) : null}

            {/*
              الخصم يُشهَر قبل الدفع لا بعده.
              كان الطالب يشتري بالسعر الكامل وهو لا يدري أن له خصماً — النسبة
              لا تظهر إلا في صفحة التوثيق. ولا يُعرض للمعسكر المجاني: لا خصم
              على صفر.
            */}
            {pricing.kind === "free" ? null : (
              <StudentDiscountNotice subject="هذا المعسكر" />
            )}

            {/*
              خطّ الكوبون: يظهر بعد «سجّل الآن» قبل أي تحويل لبوابة الدفع.
              «لا» تُمرّر مباشرة، و«نعم» تفتح حقل الرمز ثم يُنشئ زرّ المتابعة
              الدفعة بالكوبون.
            */}
            {bootcamp.enrollmentOpen &&
            pricing.kind !== "free" &&
            couponFlow.stage !== "idle" ? (
              <CouponAsk
                flow={couponFlow}
                onProceed={(code) => void proceedToPayment(code)}
                onSkip={() => {
                  // يعود الزرّ بحالة «جارٍ التحويل للدفع…» أثناء إنشاء الدفعة.
                  couponFlow.cancel();
                  void proceedToPayment();
                }}
              />
            ) : null}

            {bootcamp.enrollmentOpen &&
            (pricing.kind === "free" || couponFlow.stage === "idle") ? (
              <Button
                className="bootcamp-detail__action"
                variant="primary"
                block
                onClick={() => void buyNow()}
                disabled={busy}
              >
                {busy
                  ? pricing.kind === "free"
                    ? "جارٍ التسجيل…"
                    : "جارٍ التحويل للدفع…"
                  : pricing.kind === "free"
                    ? "سجّل مجاناً"
                    : "سجّل الآن"}
              </Button>
            ) : null}

            {!bootcamp.enrollmentOpen ? (
              <Button
                className="bootcamp-detail__action"
                variant="primary"
                block
                disabled
                aria-label={`${course.title}: ${action}`}
              >
                {action}
              </Button>
            ) : null}

            {error ? (
              <p className="bootcamps-error" role="alert">
                {error}
              </p>
            ) : null}

            {/*
              كانت هنا جملة قاطعة تنفي الاسترداد بعد انطلاق المعسكر، وهي
              تُغلق باباً تفتحه سياسة الاسترجاع المنشورة (حالات الإلغاء
              من المنصة، والعطل التقني، وما تُلزم به أنظمة التجارة). صفحةٌ
              واحدة هي المرجع، والبطاقة تُحيل إليها ولا تنوب عنها.
            */}
            {pricing.kind === "free" ? null : (
              <p className="bootcamp-detail__policy">
                {course.deliveryMode === "RECORDED"
                  ? "يمكن طلب الاسترداد خلال ٣ أيام من الشراء وفق شروط السياسة — "
                  : bootcamp.refundable
                    ? "الاسترداد متاح حتى موعد انطلاق المعسكر وفق السياسة — "
                    : "بعد انطلاق المعسكر تسري شروط الاسترجاع المنشورة — "}
                <Link to="/refund-policy">اطّلع على سياسة الاسترجاع</Link>
              </p>
            )}
          </aside>
        </header>

        {bootcamp.curriculum && bootcamp.curriculum.length > 0 ? (
          <section className="bootcamp-detail__curriculum" aria-labelledby="bootcamp-curriculum-title">
            <h2 id="bootcamp-curriculum-title">منهج المعسكر</h2>
            <p>تعرّف على الوحدات والدروس قبل التسجيل.</p>
            {bootcamp.curriculum.map((module) => (
              <details key={module.id}>
                <summary>{module.title}</summary>
                {module.lessons.length > 0 ? <ul>{module.lessons.map((lesson) => (
                  <li key={lesson.id}><span>{lesson.title}</span>{lesson.durationSeconds > 0 ? <small>{formatContentDuration(lesson.durationSeconds / 60)}</small> : null}</li>
                ))}</ul> : <p>ستُضاف تفاصيل الدروس لهذه الوحدة لاحقاً.</p>}
              </details>
            ))}
          </section>
        ) : null}
        {showFullDescription ? (
          <section
            className="bootcamp-detail__about"
            aria-labelledby="bootcamp-about-title"
          >
            <p className="bootcamps-index">عن المعسكر</p>
            <h2 id="bootcamp-about-title">ما الذي ستتعلّمه؟</h2>
            <PlainProse
              className="bootcamp-detail__desc"
              source={fullDescription}
            />
          </section>
        ) : null}

        {/*
          مميزات المعسكر كما كتبها الأدمن. لا قسم بلا مميزات: شبكة فراغ
          بلا محتوى أسوأ من غياب القسم. تسبق الحقائق: هي ما يُقنع الزائر
          بالشراء، والحقائق تفاصيل قراره بعد الإقناع.
        */}
        {course.features?.length ? (
          <section
            className="bootcamp-detail__features"
            aria-labelledby="bootcamp-features-title"
          >
            <p className="bootcamps-index" id="bootcamp-features-title">
              مميزات المعسكر
            </p>
            <ul className="bootcamp-detail__features-list">
              {course.features.map((feature) => (
                <li key={feature}>
                  <BadgeCheck aria-hidden size={20} strokeWidth={2} />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {bootcamp.partners?.length ? (
          <section
            className="bootcamp-detail__partners"
            aria-labelledby="bootcamp-partners-title"
          >
            <p className="bootcamps-index" id="bootcamp-partners-title">
              {bootcamp.partners.length > 1 ? "عن الشركاء" : "عن الشريك"}
            </p>
            <ul className="bootcamp-detail__partners-list">
              {bootcamp.partners.map((partner) => (
                <li key={partner.id} className="bootcamp-detail__partner">
                  <PartnerLogo partner={partner} size="lg" />
                  <div className="bootcamp-detail__partner-copy">
                    <p className="bootcamp-detail__partner-role">
                      {PARTNERSHIP_LABELS[partner.type]}
                    </p>
                    <h2 className="bootcamp-detail__partner-name">
                      {partner.name}
                    </h2>
                    {partner.bio ? (
                      <p className="bootcamp-detail__partner-bio">
                        {partner.bio}
                      </p>
                    ) : null}
                    <p className="bootcamp-detail__partner-links">
                      {partner.hasPage ? (
                        <Link to={`/partners/${partner.slug}`}>
                          معسكرات {partner.name}
                        </Link>
                      ) : null}
                      {partner.websiteUrl ? (
                        <a
                          href={partner.websiteUrl}
                          target="_blank"
                          rel={partnerLinkRel(partner.type)}
                        >
                          الموقع الرسمي
                        </a>
                      ) : null}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="bootcamp-detail__grid">
          <dl className="bootcamp-detail__facts">
            <div>
              <dt>النوع</dt>
              <dd>
                {course.deliveryMode === "RECORDED"
                  ? "معسكر مسجّل — متاح فوراً"
                  : "معسكر مباشر"}
              </dd>
            </div>
            {/*
              المواعيد والمدّة لا يُصيَّران إلا إن وُجدا. المعسكر المسجّل لا
              مواعيد له، فصفٌّ يقول «التواريخ قريباً» يَعِد بإعلانٍ لن يأتي —
              وصفّ «النوع» أعلاه يقول أصلاً إنه متاح فوراً.
            */}
            {dateRange ? (
              <div>
                <dt>المواعيد</dt>
                <dd>{dateRange}</dd>
              </div>
            ) : null}
            {cohortDuration ? (
              <div>
                <dt>المدة</dt>
                <dd>{cohortDuration}</dd>
              </div>
            ) : null}
            {contentDuration ? (
              <div>
                <dt>مدة المحتوى</dt>
                <dd>{contentDuration}</dd>
              </div>
            ) : null}
            {bootcamp.mentor ? (
              <div>
                <dt>المرشد</dt>
                <dd>{bootcamp.mentor.fullName}</dd>
              </div>
            ) : null}
            {bootcamp.partners?.length ? (
              <div>
                <dt>الشراكة</dt>
                <dd>{partnershipLine(bootcamp.partners)}</dd>
              </div>
            ) : null}
            {/*
              يُصيَّر حين يقرّه الأدمن وحده. غيابه لا يقول «بلا شهادة» صراحةً:
              صفٌّ سلبي يبدو عيباً في المعسكر أكثر مما يُعلِم الزائر بشيء.
            */}
            {course.hasCertificate === true ? (
              <div>
                <dt>الشهادة</dt>
                <dd>يوجد شهادة إتمام معسكر</dd>
              </div>
            ) : null}
            {/*
              سعة لم يضبطها الأدمن تعني **مقاعد مفتوحة** لا سعةً مجهولة:
              «السعة تُعلن قريباً» كانت تُقرأ كأن التسجيل ينتظر إعلاناً، فتصدّ
              مشترياً بابُه مفتوح.
            */}
            {bootcamp.seatsLeft !== null ? (
              <div>
                <dt>المقاعد</dt>
                <dd>
                  {bootcamp.seatsLeft === 0
                    ? "اكتملت المقاعد"
                    : `${formatArNumber(bootcamp.seatsLeft)} مقعداً متبقياً`}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </Container>

      {/*
        شريط إجراء للجوال. البطاقة تلتصق على الشاشات الواسعة وحدها، وعلى
        الجوال تبقى أعلى الصفحة فيمرّ القارئ المنهج والمواعيد والمرشد ثم لا
        يجد أين يسجّل إلا بالعودة لأعلى. والشريط يحمل السعر معه: قرار الشراء
        لا يُتّخذ بلا رقم.
      */}
      <div className="bootcamp-detail__mobile-bar">
        <div className="bootcamp-detail__mobile-price">
          {pricing.kind === "free" ? (
            <>
              <span>مجاناً</span>
              {pricing.compareAt !== null ? (
                <SaudiRiyalAmount
                  amount={pricing.compareAt}
                  fractionDigits={0}
                  struck
                />
              ) : null}
            </>
          ) : pricing.kind === "unknown" ? (
            <span>السعر يُعلن قريباً</span>
          ) : (
            <SaudiRiyalAmount amount={pricing.price} fractionDigits={0} />
          )}
        </div>
        {bootcamp.enrollmentOpen ? (
          <Button
            variant="primary"
            onClick={() => {
              // على الجوال اللوحة في بطاقة الجانب أعلى الصفحة: يُفتح خطّ
              // الكوبون نفسه ويُمرَّر إليها العين — زرّان لا يبدآن مسارين.
              if (pricing.kind !== "free" && couponFlow.stage !== "applied") {
                buyNow();
                document
                  .querySelector(".bootcamp-detail__side")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
                return;
              }
              if (pricing.kind !== "free") {
                void proceedToPayment(couponFlow.code);
                return;
              }
              void buyNow();
            }}
            disabled={busy}
          >
            {busy
              ? "جارٍ…"
              : pricing.kind === "free"
                ? "سجّل مجاناً"
                : couponFlow.stage === "applied"
                  ? "متابعة إلى الدفع"
                  : "سجّل الآن"}
          </Button>
        ) : (
          <Button
            variant="primary"
            disabled
            aria-label={`${course.title}: ${action}`}
          >
            {action}
          </Button>
        )}
      </div>

      {checkoutSession ? (
        <EmbeddedCheckout
          open
          paymentId={checkoutSession.paymentId}
          paymentUrl={checkoutSession.paymentUrl}
          onClose={() => setCheckoutSession(null)}
          onPaid={() => {
            window.location.href = `/payment/callback?paymentId=${encodeURIComponent(
              checkoutSession.paymentId,
            )}&status=paid`;
          }}
        />
      ) : null}
    </div>
  );
}

/** شارة الحالة تُستعمل في لوحات الأدمن والمرشد أيضاً. */
export function BootcampStateBadge({ bootcamp }: { bootcamp: Bootcamp }) {
  const badge = bootcampBadge(bootcamp);
  return badge ? <Badge tone={badge.tone}>{badge.text}</Badge> : null;
}
