import { useEffect, useRef, useState } from "react";
import { referralPayload } from "../lib/referral";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  CirclePlay,
  Clock,
  KeyRound,
  Radio,
  Signal,
  Star,
  Users,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { readPaymentId } from "../../app/payment/callback/paymentId";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { CouponAsk } from "../components/CouponAsk/CouponAsk";
import { EmbeddedCheckout } from "../components/EmbeddedCheckout/EmbeddedCheckout";
import { prefersHostedCheckout } from "../lib/streampayEmbed";
import {
  PaymentMethodPicker,
  type CheckoutMethod,
} from "../components/PaymentMethodPicker/PaymentMethodPicker";
import { TabbyPromo } from "../components/TabbyPromo/TabbyPromo";
import { CashbackNote } from "../components/CashbackNote/CashbackNote";
import { useCashbackOffer } from "../lib/cashbackOffer";
import { useCashbackCatalog } from "../lib/cashbackCatalog";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { StudentDiscountNotice } from "../components/StudentDiscountNotice/StudentDiscountNotice";
import {
  BackendError,
  backendErrorMessage,
  backendPost,
  useBackendUser,
} from "../lib/backendClient";
import { useCouponFlow } from "../lib/couponFlow";
import { useStudentWalletCapabilities, walletCheckoutError, walletFallback } from "../lib/studentWalletAvailability";
import { amountDueNow, struckListPrice, type CheckoutQuote } from "../lib/checkoutQuote";
import { invalidatePaymentMethods } from "../lib/tabby";
import { PAYMENT_ERROR_CODES } from "@etra/validators";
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
import { formatArNumber, formatLessonsCount } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { AnalyticsEvent, track } from "../../lib/analytics";
import { BootcampFaq } from "../components/BootcampFaq/BootcampFaq";
import { BootcampWaitlist } from "../components/BootcampWaitlist/BootcampWaitlist";
import { BootcampGiftPanel } from "./editorial/LearningHighlights";
import { BootcampReviews } from "../components/BootcampReviews/BootcampReviews";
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
import "./bootcamp-product.css";
import { BootcampDescriptionSections } from "./BootcampDescription";
import {
  curriculumInsertionIndex,
  descriptionSections,
} from "./descriptionSections";

const NO_BOOTCAMPS: Bootcamp[] = [];

/** «وحدة واحدة» / «وحدتان» / «٣ وحدات» / «١١ وحدة». */
function formatModulesCount(count: number): string {
  if (count === 1) return "وحدة واحدة";
  if (count === 2) return "وحدتان";
  if (count >= 3 && count <= 10) return `${formatArNumber(count)} وحدات`;
  return `${formatArNumber(count)} وحدة`;
}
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
  // نداء واحد للقائمة كلها، لا نداء لكل بطاقة.
  const cashback = useCashbackCatalog();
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
            cashback={cashback.offers[bootcamp.course.id] ?? null}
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

/**
 * ما ستموّله المحفظة من هذا الطلب. حين لا تغطيه كاملاً يُقال السبب ورقم
 * الرصيد، ويُكمَل الشراء بالبطاقة — لا يُترك المشتري أمام رفضٍ بلا مخرج.
 */
function WalletFundingNote({ funding }: { funding: NonNullable<CheckoutQuote["funding"]> }) {
  if (funding.totalMinor === "0")
    return <p>لا يوجد مبلغ مستحق بعد الخصم، ولن يُخصم شيء من محفظتك.</p>;
  const fallback = walletFallback(funding);
  if (fallback === null) {
    return (
      <p>
        من المحفظة: <SaudiRiyalAmount amountMinor={funding.walletMinor} />
        {funding.externalMinor !== "0" && (
          <> · المتبقي بالبطاقة: <SaudiRiyalAmount amountMinor={funding.externalMinor} />. يُخصم رصيد المحفظة بعد تأكيد دفع البطاقة.</>
        )}
      </p>
    );
  }
  if (fallback === "PARTIAL" && funding.availableMinor)
    return <p>رصيدك المتاح <SaudiRiyalAmount amountMinor={funding.availableMinor} /> لا يغطي كامل المبلغ (<SaudiRiyalAmount amountMinor={funding.totalMinor} />). عند المتابعة ستدفع المبلغ بالبطاقة ويبقى رصيدك كما هو.</p>;
  if (fallback === "EMPTY")
    return <p>لا يوجد رصيد متاح في محفظتك حاليًا. سيُدفع المبلغ كاملًا بالبطاقة.</p>;
  if (fallback === "FROZEN")
    return <p>محفظتك مجمّدة مؤقتًا — تواصل مع الدعم. سيُدفع المبلغ بالبطاقة.</p>;
  if (funding.reason === "WALLET_EXTERNAL_BELOW_GATEWAY_MINIMUM")
    return <p>المبلغ أقل من الحد الأدنى للدفعة المختلطة. يمكنك المتابعة دون استخدام الرصيد.</p>;
  return <p>الدفع من المحفظة غير متاح لهذا الطلب حاليًا. سيُدفع المبلغ بالبطاقة.</p>;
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
  const [error, setError] = useState<{
    courseId: string;
    userId: string | undefined;
    message: string;
    action?: { path: string; label: string };
  } | null>(null);
  // خطّ الكوبون يُفتح بمجرّد الضغط على «سجّل الآن» — قبل أي تحويل للدفع.
  // الدور يُقرأ قبل التسعيرة: المسجَّل وحده له تسعيرة أساسية (خصم الطالب).
  const backendUser = useBackendUser();
  const couponFlow = useCouponFlow(resource.data?.course.id ?? null, { quoteBase: Boolean(backendUser) });
  // يُزاد بعد ٤٢٢ «المبلغ خارج حدود الوسيلة» ليُعاد فحص الأهلية من الخادم.
  const [eligibilityRecheck, setEligibilityRecheck] = useState(0);
  const reminderOption = useBackendResource<{ phoneLastFour: string; consentKey: string } | null>({
    path: couponFlow.stage !== "idle" ? "/payments/checkout-reminder" : null,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر تحميل خيار تذكير واتساب.",
  });
  const [whatsappConsent, setWhatsappConsent] = useState<{ courseId: string; key: string } | null>(null);
  const walletCapabilities = useStudentWalletCapabilities();
  const [useWallet, setUseWallet] = useState(false);
  const [walletPreview, setWalletPreview] = useState<{ key: string; quote: CheckoutQuote } | null>(null);
  const [walletQuoteError, setWalletQuoteError] = useState<string | null>(null);
  const [walletQuoteRetry, setWalletQuoteRetry] = useState(0);
  const walletAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  // طريقة الدفع — البطاقة افتراضاً، وتابي حين يُفعَّل ويختاره المشتري.
  const [method, setMethod] = useState<CheckoutMethod>("card");
  const [phone, setPhone] = useState("");
  const [tabbyReady, setTabbyReady] = useState(false);
  const [tabbyDeclined, setTabbyDeclined] = useState<{
    key: string;
    message: string;
  } | null>(null);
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
  const walletEnabled = walletCapabilities.status === 'success' && walletCapabilities.data.visible && walletCapabilities.data.spendEnabled;
  const appliedCoupon = couponFlow.stage === 'applied' ? couponFlow.code.trim() : '';
  const walletChosen = useWallet && walletEnabled && method === "card";
  const walletQuoteKey = `${viewedCourseId ?? ''}|${appliedCoupon}|${walletQuoteRetry}`;
  const walletFunding = walletChosen && walletPreview?.key === walletQuoteKey ? walletPreview.quote.funding : undefined;
  const cardFallback = Boolean(walletFunding && !walletFunding.eligible && walletFunding.totalMinor !== "0");
  const paymentDisabled = busy || (walletChosen && !walletFunding);
  // الكاش باك على النقد الفعلي: يتبع الكوبون المطبَّق واستخدام المحفظة.
  const cashbackOffer = useCashbackOffer({
    courseId: viewedCourseId,
    couponCode: appliedCoupon,
    useWallet: walletChosen,
  });
  // الزائر لا عرض سعر له: يرى عرض القائمة نفسه «حتى». المسجَّل يرى الدقيق
  // وحده — عرض القائمة قد يعد بما ألغاه كوبونه. (`backendUser` أعلاه.)
  const cashbackCatalog = useCashbackCatalog();
  const catalogOffer = viewedCourseId ? cashbackCatalog.offers[viewedCourseId] ?? null : null;
  const cashbackEstimate = !backendUser && catalogOffer && cashbackCatalog.delayDays !== null
    ? { ...catalogOffer, delayDays: cashbackCatalog.delayDays }
    : null;
  useEffect(() => {
    let cancelled = false;
    setWalletPreview(null);
    setWalletQuoteError(null);
    if (!walletChosen || !viewedCourseId) return;
    backendPost<CheckoutQuote>('/payments/quote', {
      courseId: viewedCourseId, ...(appliedCoupon ? { couponCode: appliedCoupon } : {}), useWallet: true,
    }).then(quote => {
      if (cancelled) return;
      if (quote.funding) setWalletPreview({ key: walletQuoteKey, quote });
      else setWalletQuoteError('تعذّر حساب تمويل المحفظة.');
    }).catch(failure => {
      if (!cancelled) setWalletQuoteError(walletCheckoutError(failure, 'تعذّر حساب تمويل المحفظة.'));
    });
    return () => { cancelled = true; };
  }, [walletChosen, viewedCourseId, appliedCoupon, walletQuoteKey]);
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
  const currentError = error?.courseId === course.id && error.userId === backendUser?.id ? error : null;
  const whatsappOption = reminderOption.data;
  const whatsappSelected = !!whatsappOption && whatsappConsent?.courseId === course.id && whatsappConsent.key === whatsappOption.consentKey;
  const badge = bootcampBadge(bootcamp);
  const cover = bootcampCover(bootcamp);
  const pricing = bootcampPricing(bootcamp);
  const action = bootcampPrimaryAction(bootcamp);
  const canUseWaitlist = !backendUser || backendUser.role === "STUDENT";
  /*
   * ما يُدفع الآن — مصدر واحد لكل ما يعرضه خطّ الشراء (الشريط، الإعلان، بطاقة
   * تابي، اختيار الدفع): تسعيرة الخادم (خصم الطالب والكوبون فيها)، وقبل وصولها
   * سعر الكتالوج كاملاً. كان المستحقّ = الكوبون أو سعر الكتالوج، فيُعلَن التقسيط
   * للطالب الموثَّق بسعرٍ قبل خصمه، ويعرض الشريط السفلي السعر الأصلي رغم الكوبون.
   */
  const dueQuote = couponFlow.current;
  const checkoutAmount = pricing.kind === "paid" ? amountDueNow(dueQuote, pricing.price) : 0;
  const dueStruck = struckListPrice(dueQuote);
  // المسجَّل قد يكون له خصم لا يعرفه المتصفّح: الإعلان ينتظر مبلغ الخادم ما دام
  // طلبه جارياً، فلا يُرسم بسعرٍ ثم يُعاد رسمه بغيره. إن فشل الطلب يُعرض بسعر
  // الكتالوج (كبقية الصفحة). الزائر لا خصم له، فسعر الكتالوج نهائي.
  const promoAmount = couponFlow.basePending && !dueQuote ? null : checkoutAmount;
  const declineKey = `${course.id}|${checkoutAmount}`;
  // كلاهما `null` حين لا يضبط الأدمن تاريخين — وعندها لا يُصيَّر شيء.
  const dateRange = formatBootcampRange(bootcamp);
  const cohortDuration = formatCohortDuration(bootcamp);
  const contentDuration = formatContentDuration(course.durationMinutes);
  const level = formatLevel(course.level);
  const shortDescription = cleanBootcampDescription(course.shortDescription);
  const fullDescription = cleanBootcampDescription(course.description);
  const showFullDescription =
    fullDescription.length > 0 && fullDescription !== shortDescription;
  function showError(message: string, action?: { path: string; label: string }) {
    setError({ courseId: course.id, userId: backendUser?.id, message, action });
  }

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
      showError(backendErrorMessage(err, "تعذّر التسجيل. حاول مجدداً."));
      setBusy(false);
    }
  }

  /**
   * إنشاء الدفعة والتحويل إلى بوابة الدفع — بكوبون مطبَّق أو بدونه.
   * يُستدعى من خطّ الكوبون بعد قرار المشتري، لا من زرّ الشراء مباشرة.
   */
  async function proceedToPayment(couponCode?: string) {
    if (paymentDisabled) return;
    const tabby = method === "tabby";
    if (walletChosen && (couponCode?.trim() ?? '') !== appliedCoupon) return;
    const confirmedFunding = walletFunding?.eligible ? walletFunding : null;
    if (tabby && !tabbyReady) {
      showError("أكمل بيانات التقسيط مع تابي أو اختر الدفع بالبطاقة.");
      document
        .querySelector(".bootcamp-detail__side")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      track(AnalyticsEvent.CHECKOUT_STARTED, {
        kind: "bootcamp",
        slug: course.slug,
      });
      const checkoutBody = {
        courseId: course.id,
        ...(couponCode ? { couponCode } : {}),
        // رابط سفير فُتح خلال ٣٠ يوماً — الخادم وحده يقرّر صلاحيته.
        ...referralPayload(),
        // البطاقة تُرسل كما كانت حرفياً — `method` لتابي وحده.
        ...(tabby
          ? { method, ...(phone.trim() ? { phone: phone.trim() } : {}) }
          : {}),
        ...(confirmedFunding ? {
          useWallet: true,
          expectedTotalMinor: confirmedFunding.totalMinor,
          expectedWalletMinor: confirmedFunding.walletMinor,
        } : {}),
      };
      const fingerprint = JSON.stringify(checkoutBody);
      if (confirmedFunding && walletAttempt.current?.fingerprint !== fingerprint) walletAttempt.current = { fingerprint, key: crypto.randomUUID() };
      const checkout = await backendPost<CheckoutResponse>("/payments/course", {
        ...checkoutBody,
        ...(whatsappSelected ? { checkoutWhatsAppReminder: whatsappOption.consentKey } : {}),
      }, true,
        confirmedFunding ? { idempotencyKey: walletAttempt.current?.key } : {});

      // كوبون غطّى المبلغ كاملاً: سُوّي في الخادم ويعيد صفحة النتيجة.
      if (checkout.payment.status === "PAID") {
        window.location.href = checkout.paymentUrl;
        return;
      }

      // تابي في النافذة نفسها (شرط قائمتهم)، لا في إطار. وكذلك البطاقة على
      // أجهزة Apple: Apple Pay لا يعمل داخل الإطار (`prefersHostedCheckout`).
      if (tabby || prefersHostedCheckout()) {
        window.location.assign(checkout.paymentUrl);
        return;
      }

      setCheckoutSession({
        paymentId: checkout.payment.id,
        paymentUrl: checkout.paymentUrl,
      });
      setBusy(false);
    } catch (err) {
      // المبلغ خرج من حدود التقسيط على الخادم (سعرٌ أو حدٌّ تغيّر بعد العرض):
      // تُحدَّث التسعيرة وطرق الدفع ويُعاد فحص الأهلية فيُخفى الخيار، والرسالة هنا.
      if (tabby && err instanceof BackendError && err.code === PAYMENT_ERROR_CODES.METHOD_AMOUNT_INELIGIBLE) {
        couponFlow.refresh();
        invalidatePaymentMethods();
        setEligibilityRecheck((value) => value + 1);
        setMethod("card");
        showError(err.message);
        setBusy(false);
        return;
      }
      // رفض تابي (٤٢٢) نتيجة لا عطل: يُعطَّل الخيار برسالته المعتمدة.
      if (tabby && err instanceof BackendError && err.status === 422) {
        setTabbyDeclined({ key: declineKey, message: err.message });
        setBusy(false);
        return;
      }
      if (confirmedFunding && err instanceof BackendError && err.message === "WALLET_FUNDING_CHANGED") {
        setWalletQuoteRetry(attempt => attempt + 1);
      }
      const message = walletCheckoutError(err, "تعذّر بدء الشراء. حاول مجدداً.");
      const paymentId = err instanceof BackendError && err.status === 409
        ? readPaymentId(err.paymentId ?? null) : null;
      if (paymentId) {
        showError("لديك عملية دفع سابقة لهذا المعسكر. يمكنك مراجعتها ومتابعة الدفع إذا كان الرابط متاحًا.", {
          path: `/payment/resume?paymentId=${paymentId}`, label: "مراجعة عملية الدفع السابقة",
        });
      } else if (err instanceof BackendError && err.message === "CHECKOUT_ALREADY_ENROLLED") {
        showError(message, { path: `/student/bootcamps/${course.id}`, label: "فتح المعسكر" });
      } else {
        showError(message);
      }
      setBusy(false);
    }
  }

  const curriculum = bootcamp.curriculum ?? [];
  const lessonTotal = curriculum.reduce(
    (sum, module) => sum + module.lessons.length,
    0,
  );
  const featuredPreview = curriculum
    .flatMap((module) => module.lessons)
    .find((lesson) => lesson.isPreview);
  const previewBasePath = `/bootcamps/${course.slug}/preview`;
  const sections = showFullDescription
    ? descriptionSections(fullDescription)
    : [];
  const curriculumAt = curriculumInsertionIndex(sections);
  const isRecorded = course.deliveryMode === "RECORDED";

  const curriculumSection =
    curriculum.length > 0 ? (
      <section
        className="bp-section bp-curriculum"
        aria-labelledby="bootcamp-curriculum-title"
      >
        <div className="bp-curriculum__head">
          <h2 id="bootcamp-curriculum-title">منهج المعسكر</h2>
          <p>
            {formatModulesCount(curriculum.length)}
            {lessonTotal > 0 ? ` · ${formatLessonsCount(lessonTotal)}` : null}
          </p>
        </div>
        {featuredPreview ? (
          <div className="bp-preview-card">
            <div className="bp-preview-card__copy">
              <span className="bp-preview-card__label">معاينة مجانية</span>
              <h3>{featuredPreview.title}</h3>
              <p>جرّب الدرس بدون تسجيل</p>
            </div>
            <Link
              className="bp-preview-action bp-preview-action--featured"
              to={`${previewBasePath}/${featuredPreview.id}`}
              aria-label={`افتح المعاينة: ${featuredPreview.title}`}
            >
              <CirclePlay aria-hidden size={20} />
              افتح المعاينة
            </Link>
          </div>
        ) : null}
        <div className="bp-modules">
          {curriculum.map((module, index) => (
            <details key={module.id} className="bp-module" open={index === 0}>
              <summary>
                <span className="bp-module__title">{module.title}</span>
                {module.lessons.length > 0 ? (
                  <span className="bp-module__count">
                    {formatLessonsCount(module.lessons.length)}
                  </span>
                ) : null}
                <ChevronDown
                  className="bp-module__chevron"
                  aria-hidden
                  size={18}
                  strokeWidth={2}
                />
              </summary>
              {module.lessons.length > 0 ? (
                <ol className="bp-lessons">
                  {module.lessons.map((lesson) => (
                    <li key={lesson.id}>
                      <CirclePlay aria-hidden size={18} strokeWidth={1.8} />
                      <span>{lesson.title}</span>
                      {/* العلامة من الخادم: المرشد علّم الدرس معاينةً مجانية،
                          والرابط يفتحه للزائر بلا حساب. */}
                      {lesson.isPreview ? (
                        <Link
                          className="bp-preview-action bp-lessons__preview"
                          to={`${previewBasePath}/${lesson.id}`}
                          aria-label={`معاينة مجانية: ${lesson.title}`}
                        >
                          <CirclePlay aria-hidden size={16} />
                          معاينة مجانية
                        </Link>
                      ) : null}
                      {lesson.durationSeconds > 0 ? (
                        <small>
                          {/* دقائق صحيحة: ٢١٢ ثانية كانت تُعرض «٣٫٥٣٣ دقيقة». */}
                          {formatContentDuration(
                            Math.max(1, Math.round(lesson.durationSeconds / 60)),
                          )}
                        </small>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="bp-module__empty">
                  ستُضاف تفاصيل الدروس لهذه الوحدة لاحقاً.
                </p>
              )}
            </details>
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="bootcamp-detail bootcamp-product">
      <section className="bp-hero" aria-labelledby="bootcamp-title">
        <Container className="bp-frame bp-hero__frame">
          <Link className="bp-back" to="/bootcamps">
            <ArrowRight aria-hidden size={16} strokeWidth={2} />
            كل المعسكرات
          </Link>

          <div className="bp-hero__copy">
            {/*
              الشراكة قبل العنوان لا بعد الوصف: «إترا × جامعة» هو ما يميّز
              هذا المعسكر عن غيره، ويُقرأ في الثانية الأولى أو لا يُقرأ.
            */}
            {bootcamp.partners?.length ? (
              <div className="bootcamp-detail__partnership">
                <PartnerLockup partners={bootcamp.partners} variant="hero" />
              </div>
            ) : null}
            <h1 id="bootcamp-title">{course.title}</h1>
            {/*
              وصف الأدمن ببنيته: كان يُعرض في `<p>` واحد، فالعناوين والنقاط
              التي يكتبها تظهر أسطراً متساوية بلا تمييز — جداراً من النصّ.
            */}
            <PlainProse className="bp-hero__summary" source={shortDescription} />

            {/*
              تقييم الخرّيجين من استبيان الختام. الخادم لا يرسله إلا إذا بلغت
              الردود حدّ النشر؛ دون ذلك لا يُعرض شيء — لا نجوم فارغة ولا «جديد».
            */}
            {bootcamp.rating ? (
              <p className="bp-hero__rating">
                <Star aria-hidden size={18} strokeWidth={1.8} />
                <strong>
                  {formatArNumber(bootcamp.rating.average, {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}{" "}
                  من ٥
                </strong>
                <span>
                  تقييم {formatArNumber(bootcamp.rating.count)} من خرّيجي المعسكر
                </span>
                {bootcamp.rating.skillsFullyPercent >= 50 ? (
                  <span>
                    {formatArNumber(bootcamp.rating.skillsFullyPercent)}٪ قالوا
                    إنه بنى مهاراتهم العملية تماماً
                  </span>
                ) : null}
              </p>
            ) : null}

            {/* كل حقيقة هنا مشتقّة من الخادم؛ ما لم يضبطه الأدمن لا يُصيَّر. */}
            <ul className="bp-hero__meta">
              {/* النوع يُشتقّ لا يُكتب ثابتاً: «مباشر» على معسكر مسجّل ادّعاء
                  لا تعرفه القاعدة، ويظنّ المشتري أن جلساتها قادمة. */}
              <li>
                {isRecorded ? (
                  <CirclePlay aria-hidden size={18} strokeWidth={1.8} />
                ) : (
                  <Radio aria-hidden size={18} strokeWidth={1.8} />
                )}
                {isRecorded
                  ? "معسكر مسجّل — يبدأ فور التسجيل"
                  : "معسكر مباشر — جلسات بمواعيد"}
              </li>
              {level ? (
                <li>
                  <Signal aria-hidden size={18} strokeWidth={1.8} />
                  المستوى: {level}
                </li>
              ) : null}
              {lessonTotal > 0 ? (
                <li>
                  <BookOpen aria-hidden size={18} strokeWidth={1.8} />
                  {formatLessonsCount(lessonTotal)}
                </li>
              ) : null}
              {cohortDuration ? (
                <li>
                  <Clock aria-hidden size={18} strokeWidth={1.8} />
                  {cohortDuration}
                </li>
              ) : contentDuration ? (
                <li>
                  <Clock aria-hidden size={18} strokeWidth={1.8} />
                  {contentDuration}
                </li>
              ) : null}
              {course.hasCertificate === true ? (
                <li>
                  <Award aria-hidden size={18} strokeWidth={1.8} />
                  شهادة إتمام
                </li>
              ) : null}
            </ul>
            {pricing.kind === "paid" ? (
              <a className="bp-hero__gift-link" href="#bootcamp-gift">خيارات إهداء هذا المعسكر</a>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="bp-frame bp-layout">
        <aside className="bootcamp-detail__side bp-card">
          <div className="bp-card__media">
            <img
              className={`bootcamp-detail__cover${cover.isUploaded ? "" : " bootcamp-detail__cover--curated"}`}
              src={cover.src}
              alt={cover.alt}
              loading="eager"
              decoding="async"
              width={640}
              height={400}
            />
          </div>

          <div className="bp-card__body">
            {badge ? (
              <span className={`bp-card__status bp-card__status--${badge.tone}`}>
                {badge.text}
              </span>
            ) : null}
            {/*
              الموعد بجوار السعر لا في حقائق أسفل الصفحة وحدها: «متى يبدأ؟»
              سؤال يسبق قرار الشراء. ولا يُصيَّر إن لم يضبط الأدمن تاريخاً.
            */}
            {dateRange ? (
              <p className="bootcamp-detail__dates">
                <CalendarDays aria-hidden size={16} strokeWidth={2} />
                <span>{dateRange}</span>
              </p>
            ) : null}
            {/*
              التسعير من `bootcampPricing` كالبطاقة تماماً. كان يُحسب هنا
              مستقلاً، فسعر غير مضبوط يصل صفراً فيُعرض «مجاناً» — وهو ادّعاء
              لا تعرفه القاعدة.
            */}
            <p className="bootcamp-detail__price">
              {pricing.kind === "free" ? (
                <>
                  <span className="bootcamp-detail__price-now">مجاناً</span>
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
            {/* المبلغ النهائي الحالي كالدفع تماماً: الكوبون يعيد تهيئة الإعلان. */}
            {pricing.kind === "paid" && promoAmount !== null ? (
              <TabbyPromo amount={promoAmount} source="product" />
            ) : null}
            {pricing.kind === "paid" ? (
              <CashbackNote offer={cashbackOffer} estimate={cashbackEstimate} />
            ) : null}

            {bootcamp.state === "ENDED" ? (
              <p className="bootcamp-detail__note">
                انتهت الجلسات المباشرة لهذا المعسكر. الشراء الآن يمنحك
                <strong> التسجيلات والمواد </strong>
                كاملةً.
              </p>
            ) : null}

            {/*
              خطّ الكوبون: يظهر بعد «سجّل الآن» قبل أي تحويل لبوابة الدفع.
              «لا» تُمرّر مباشرة، و«نعم» تفتح حقل الرمز ثم يُنشئ زرّ المتابعة
              الدفعة بالكوبون.
            */}
            {bootcamp.enrollmentOpen &&
            pricing.kind === "paid" &&
            couponFlow.stage !== "idle" ? (
              <>
              {walletEnabled && <div className="bootcamp-detail__note">
                <label><input type="checkbox" checked={useWallet} disabled={busy || method === 'tabby'} onChange={event => {
                  setUseWallet(event.target.checked);
                  setError(null);
                }} /> استخدم رصيد محفظة إترا</label>
                {method === 'tabby' && <p>المحفظة غير متاحة مع تابي.</p>}
                {useWallet && method !== 'tabby' && <div aria-live="polite">
                  {walletQuoteError ? <>
                    <p role="alert">{walletQuoteError} ألغِ اختيار المحفظة للمتابعة بالبطاقة.</p>
                    <Button variant="ghost" onClick={() => setWalletQuoteRetry(attempt => attempt + 1)}>إعادة حساب تمويل المحفظة</Button>
                  </> : walletFunding ? <WalletFundingNote funding={walletFunding} /> : <p>جارٍ حساب تمويل المحفظة…</p>}
                </div>}
              </div>}
              <PaymentMethodPicker
                courseId={course.id}
                amount={checkoutAmount}
                couponCode={
                  couponFlow.stage === "applied" ? couponFlow.code : undefined
                }
                value={method}
                onChange={(next) => {
                  setMethod(next);
                  if (next === 'tabby') setUseWallet(false);
                  setError(null);
                }}
                phone={phone}
                onPhoneChange={setPhone}
                onTabbyReadyChange={setTabbyReady}
                declinedMessage={
                  tabbyDeclined?.key === declineKey
                    ? tabbyDeclined.message
                    : null
                }
                recheck={eligibilityRecheck}
              />
              {whatsappOption && <div className="bootcamp-detail__note">
                <label><input type="checkbox" checked={whatsappSelected} disabled={busy} onChange={event => {
                  setWhatsappConsent(event.target.checked ? { courseId: course.id, key: whatsappOption.consentKey } : null);
                }} /> أوافق على تذكير من إترا عبر واتساب إذا لم أكمل الدفع</label>
                <p>تذكير واحد إلى رقم حسابك المنتهي بـ <bdi>{whatsappOption.phoneLastFour}</bdi>.</p>
              </div>}
              </>
            ) : null}

            {bootcamp.enrollmentOpen &&
            pricing.kind !== "free" &&
            couponFlow.stage !== "idle" ? (
              <CouponAsk
                flow={couponFlow}
                paymentDisabled={paymentDisabled}
                cardFallback={cardFallback}
                onProceed={(code) => void proceedToPayment(code)}
                onSkip={() => {
                  // تابي: يبقى الخطّ مفتوحاً — لإكمال الجوال، أو لعرض رسالة
                  // رفضٍ (٤٢٢) مكانها. والنجاح يغادر الصفحة على أي حال.
                  if (paymentDisabled) return;
                  if (method !== "tabby" && !walletChosen) couponFlow.cancel();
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

            {!bootcamp.enrollmentOpen && canUseWaitlist ? (
              <BootcampWaitlist
                key={`${course.id}:${backendUser?.id ?? ""}`}
                courseId={course.id}
                slug={course.slug}
                signedIn={Boolean(backendUser)}
                closedLabel={action}
              />
            ) : !bootcamp.enrollmentOpen ? (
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

            {pricing.kind === "paid" ? (
              <BootcampGiftPanel courseId={course.id} enrollmentOpen={bootcamp.enrollmentOpen} role={backendUser?.role} />
            ) : null}

            {currentError ? (
              <>
                <p className="bootcamps-error" role="alert">{currentError.message}</p>
                {currentError.action && (
                  <Button className="bootcamp-detail__action" to={currentError.action.path} block>
                    {currentError.action.label}
                  </Button>
                )}
              </>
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

            <div className="bp-card__includes">
              <h2>يشمل التسجيل</h2>
              <ul>
                <li>
                  <KeyRound aria-hidden size={17} strokeWidth={1.8} />
                  <span>
                    <strong>مدة الوصول: </strong>
                    {isRecorded
                      ? "شهران تقويميان من تفعيل تسجيلك."
                      : "شهران تقويميان من بدء المعسكر أو تفعيل تسجيلك، أيهما أحدث."}
                  </span>
                </li>
                {lessonTotal > 0 ? (
                  <li>
                    <BookOpen aria-hidden size={17} strokeWidth={1.8} />
                    <span>
                      {formatLessonsCount(lessonTotal)}
                      {isRecorded ? " تشاهدها بوتيرتك" : ""}
                    </span>
                  </li>
                ) : null}
                {course.hasCertificate === true ? (
                  <li>
                    <Award aria-hidden size={17} strokeWidth={1.8} />
                    <span>شهادة إتمام معسكر</span>
                  </li>
                ) : null}
                {/*
                  سعة لم يضبطها الأدمن تعني **مقاعد مفتوحة** لا سعةً مجهولة،
                  فلا صفّ لها.
                */}
                {bootcamp.seatsLeft !== null ? (
                  <li>
                    <Users aria-hidden size={17} strokeWidth={1.8} />
                    <span>
                      {bootcamp.seatsLeft === 0
                        ? "اكتملت المقاعد"
                        : `${formatArNumber(bootcamp.seatsLeft)} مقعداً متبقياً`}
                    </span>
                  </li>
                ) : null}
              </ul>
            </div>

            {/*
              كانت هنا جملة قاطعة تنفي الاسترداد بعد انطلاق المعسكر، وهي
              تُغلق باباً تفتحه سياسة الاسترجاع المنشورة (حالات الإلغاء
              من المنصة، والعطل التقني، وما تُلزم به أنظمة التجارة). صفحةٌ
              واحدة هي المرجع، والبطاقة تُحيل إليها ولا تنوب عنها.
            */}
            {pricing.kind === "free" ? null : (
              <p className="bootcamp-detail__policy">
                {isRecorded
                  ? "يمكن طلب الاسترداد خلال ٣ أيام من الشراء وفق شروط السياسة — "
                  : bootcamp.refundable
                    ? "الاسترداد متاح حتى موعد انطلاق المعسكر وفق السياسة — "
                    : "بعد انطلاق المعسكر تسري شروط الاسترجاع المنشورة — "}
                <Link to="/refund-policy">اطّلع على سياسة الاسترجاع</Link>
              </p>
            )}
          </div>
        </aside>

        <div className="bp-main">
          {sections.length > 0 || curriculumSection ? (
            <nav className="bp-nav" aria-label="أقسام المعسكر">
              {sections.length > 0 ? (
                <a href="#bootcamp-about-title">عن المعسكر</a>
              ) : null}
              {curriculumSection ? (
                <a href="#bootcamp-curriculum-title">المنهج</a>
              ) : null}
              {bootcamp.reviews?.length ? (
                <a href="#bootcamp-reviews-title">آراء الخرّيجين</a>
              ) : null}
              {course.faqs?.length ? (
                <a href="#bootcamp-faq-title">الأسئلة الشائعة</a>
              ) : null}
              <a href="#bootcamp-information-title">معلومات المعسكر</a>
            </nav>
          ) : null}

          <BootcampDescriptionSections
            sections={sections.slice(0, curriculumAt)}
            firstId="bootcamp-about-title"
          />
          {curriculumSection}
          <BootcampDescriptionSections sections={sections.slice(curriculumAt)} />

          {/*
            مميزات المعسكر كما كتبها الأدمن. لا قسم بلا مميزات: شبكة فراغ
            بلا محتوى أسوأ من غياب القسم.
          */}
          {course.features?.length ? (
            <section
              className="bp-section"
              aria-labelledby="bootcamp-features-title"
            >
              <h2 id="bootcamp-features-title">مميزات المعسكر</h2>
              <ul className="bp-checks bp-checks--grid">
                {course.features.map((feature) => (
                  <li key={feature}>
                    <span className="bp-checks__mark" aria-hidden>
                      <Check size={14} strokeWidth={2.6} />
                    </span>
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/*
            آراء كتبها الخرّيجون للنشر واعتمدها الأدمن. بعد المحتوى والمميزات:
            الزائر يقرأ ما سيتعلّمه ثم من جرّبه قبله. بلا آراء لا قسم.
          */}
          <BootcampReviews
            reviews={bootcamp.reviews ?? []}
            total={bootcamp.reviewsTotal}
            rating={bootcamp.rating}
          />

          {bootcamp.partners?.length ? (
            <section
              className="bp-section bootcamp-detail__partners"
              aria-labelledby="bootcamp-partners-title"
            >
              <h2 id="bootcamp-partners-title">
                {bootcamp.partners.length > 1 ? "عن الشركاء" : "عن الشريك"}
              </h2>
              <ul className="bootcamp-detail__partners-list">
                {bootcamp.partners.map((partner) => (
                  <li key={partner.id} className="bootcamp-detail__partner">
                    <PartnerLogo partner={partner} size="lg" />
                    <div className="bootcamp-detail__partner-copy">
                      <p className="bootcamp-detail__partner-role">
                        {PARTNERSHIP_LABELS[partner.type]}
                      </p>
                      <h3 className="bootcamp-detail__partner-name">
                        {partner.name}
                      </h3>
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

          <BootcampFaq faqs={course.faqs} />

          <section
            className="bp-section bp-info"
            aria-labelledby="bootcamp-information-title"
          >
            <h2 id="bootcamp-information-title">معلومات المعسكر</h2>
            <dl className="bootcamp-detail__facts">
              <div>
                <dt>النوع</dt>
                <dd>{isRecorded ? "معسكر مسجّل — متاح فوراً" : "معسكر مباشر"}</dd>
              </div>
              {/*
                المواعيد والمدّة لا يُصيَّران إلا إن وُجدا. المعسكر المسجّل لا
                مواعيد له، فصفٌّ يقول «التواريخ قريباً» يَعِد بإعلانٍ لن يأتي.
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
              {level ? (
                <div>
                  <dt>المستوى</dt>
                  <dd>{level}</dd>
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
                «السعة تُعلن قريباً» كانت تُقرأ كأن التسجيل ينتظر إعلاناً.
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
          </section>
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
            // المستحقّ الآن من التسعيرة نفسها لا سعر الكتالوج: بعد الكوبون أو خصم
            // الطالب يظهر المبلغ الذي سيُدفع، والأصلي مشطوباً بجانبه.
            <>
              <SaudiRiyalAmount
                amount={checkoutAmount}
                fractionDigits={Number.isInteger(checkoutAmount) ? 0 : 2}
              />
              {dueStruck !== null ? (
                <SaudiRiyalAmount amount={dueStruck} fractionDigits={0} struck />
              ) : null}
            </>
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
            disabled={busy || (couponFlow.stage === "applied" && paymentDisabled)}
          >
            {busy
              ? "جارٍ…"
              : pricing.kind === "free"
                ? "سجّل مجاناً"
                : couponFlow.stage === "applied"
                  ? cardFallback ? "متابعة إلى الدفع بالبطاقة" : "متابعة إلى الدفع"
                  : "سجّل الآن"}
          </Button>
        ) : canUseWaitlist ? (
          <a className="etra-btn etra-btn--primary etra-btn--md" href="#bootcamp-waitlist">
            نبّهني عند فتح التسجيل
          </a>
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
