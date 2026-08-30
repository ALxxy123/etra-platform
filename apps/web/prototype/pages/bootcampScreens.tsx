import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { EmbeddedCheckout } from "../components/EmbeddedCheckout/EmbeddedCheckout";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { backendErrorMessage, backendPost } from "../lib/backendClient";
import type {
  CheckoutResponse,
  CheckoutSession,
} from "./publicScreens";
import {
  bootcampDetailResourceView,
  bootcampPrimaryAction,
  formatCohortDuration,
} from "../lib/bootcampEditorial";
import {
  bootcampBadge,
  discountPercent,
  formatBootcampRange,
  type Bootcamp,
} from "../lib/bootcamps";
import { addCourseToCart, isEtraSessionAuthed } from "../lib/cartStorage";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { AnalyticsEvent, track } from "../../lib/analytics";
import { BootcampProgramme } from "./editorial/BootcampProgramme";
import { BootcampResourceState } from "./editorial/BootcampResourceState";
import "./bootcamps.css";

const NO_BOOTCAMPS: Bootcamp[] = [];
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0;
const isMissingBootcamp = (bootcamp: Bootcamp | null) => bootcamp === null;

function publicBootcampStillLife(bootcamp: Bootcamp) {
  const context =
    `${bootcamp.course.title} ${bootcamp.course.level}`.toLowerCase();
  if (/(أمن|امن|security|cyber)/.test(context)) {
    return "/editorial/etra-security-fallback.webp";
  }
  if (/(جوال|mobile|تطبيقات)/.test(context)) {
    return "/editorial/etra-mobile-fallback.webp";
  }
  if (/(واجه|interface|design system|ui)/.test(context)) {
    return "/editorial/etra-interface-fallback.webp";
  }
  if (/(منتج|product|ux|تجربة المستخدم)/.test(context)) {
    return "/editorial/etra-product-fallback.webp";
  }
  if (/(بيانات|data|تحليل|analytics)/.test(context)) {
    return "/editorial/etra-data-fallback.webp";
  }
  return "/editorial/etra-code-fallback.webp";
}

export function BootcampsPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: "تعذّر تحميل المعسكرات. حاول مجدداً.",
  });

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

        {bootcamps.status === "success" ? (
          <div className="bootcamps-grid">
            {bootcamps.data.map((bootcamp) => (
              <div className="bootcamps-listing" key={bootcamp.course.id}>
                <BootcampProgramme bootcamp={bootcamp} variant="list" />
                <BootcampListAction bootcamp={bootcamp} />
              </div>
            ))}
          </div>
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

function BootcampListAction({ bootcamp }: { bootcamp: Bootcamp }) {
  const { course } = bootcamp;
  const navigate = useNavigate();
  const action = bootcampPrimaryAction(bootcamp);

  function addToCart() {
    if (!isEtraSessionAuthed()) {
      navigate(
        `/login?next=${encodeURIComponent(`/bootcamps/${course.slug}`)}`,
      );
      return;
    }
    addCourseToCart({
      id: course.id,
      title: course.title,
      domain: "معسكر",
      priceSar: Number(course.price),
      gradient: "a",
    });
    track(AnalyticsEvent.CHECKOUT_STARTED, {
      kind: "bootcamp",
      slug: course.slug,
    });
    navigate("/cart");
  }

  return (
    <div className="bootcamps-listing__commerce">
      {bootcamp.enrollmentOpen ? (
        <Button
          className="bootcamps-listing__action"
          variant="secondary"
          onClick={addToCart}
        >
          إضافة للسلة
        </Button>
      ) : (
        <Button
          className="bootcamps-listing__action"
          variant="secondary"
          disabled
          aria-label={`${course.title}: ${action}`}
        >
          {action}
        </Button>
      )}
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
  const navigate = useNavigate();
  const resourceView = bootcampDetailResourceView(
    resource.status,
    resource.errorStatus,
  );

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
  const off = discountPercent(bootcamp);
  const action = bootcampPrimaryAction(bootcamp);
  const status = bootcamp.enrollmentOpen
    ? bootcamp.state === "RUNNING"
      ? "جارٍ الآن"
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
    setBusy(true);
    setError(null);
    try {
      track(AnalyticsEvent.CHECKOUT_STARTED, {
        kind: "bootcamp",
        slug: course.slug,
      });
      const checkout = await backendPost<CheckoutResponse>("/payments/course", {
        courseId: course.id,
      });

      // معسكر مجاني أو مغطّى بالكامل: سُوّي في الخادم ويعيد صفحة النتيجة.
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

        <p className="bootcamps-index">
          01 / <span>{status}</span>
        </p>

        <header className="bootcamp-detail__header">
          <div className="bootcamp-detail__copy">
            <p className="bootcamp-detail__eyebrow">معسكر تطبيقي مباشر</p>
            <h1>{course.title}</h1>
            <p className="bootcamp-detail__desc">
              {course.description ??
                course.shortDescription ??
                "تفاصيل البرنامج ستُنشر قريباً."}
            </p>
          </div>

          <aside className="bootcamp-detail__side">
            {badge ? (
              <span className="bootcamp-detail__status">{badge.text}</span>
            ) : null}
            <p className="bootcamp-detail__price">
              <SaudiRiyalAmount
                amount={course.isFree ? 0 : Number(course.price)}
                fractionDigits={0}
                freeLabel
              />
              {off ? (
                <s>
                  <SaudiRiyalAmount
                    amount={Number(course.compareAtPrice)}
                    fractionDigits={0}
                  />
                </s>
              ) : null}
            </p>

            {bootcamp.state === "ENDED" ? (
              <p className="bootcamp-detail__note">
                انتهت الجلسات المباشرة لهذا المعسكر. الشراء الآن يمنحك
                <strong> التسجيلات والمواد </strong>
                كاملةً.
              </p>
            ) : null}

            {bootcamp.enrollmentOpen ? (
              <Button
                className="bootcamp-detail__action"
                variant="primary"
                block
                onClick={() => void buyNow()}
                disabled={busy}
              >
                {busy ? "جارٍ التحويل للدفع…" : "سجّل الآن"}
              </Button>
            ) : (
              <Button
                className="bootcamp-detail__action"
                variant="primary"
                block
                disabled
                aria-label={`${course.title}: ${action}`}
              >
                {action}
              </Button>
            )}

            {error ? (
              <p className="bootcamps-error" role="alert">
                {error}
              </p>
            ) : null}

            <p className="bootcamp-detail__policy">
              {bootcamp.refundable
                ? "الاسترداد متاح حتى موعد انطلاق المعسكر."
                : "بدأ المعسكر — لا استرداد بعد الانطلاق."}
            </p>
          </aside>
        </header>

        <img
          className="bootcamp-detail__cover"
          src={publicBootcampStillLife(bootcamp)}
          alt={`مساحة عمل تقنية لمعسكر ${course.title}`}
        />

        <div className="bootcamp-detail__grid">
          <dl className="bootcamp-detail__facts">
            <div>
              <dt>المواعيد</dt>
              <dd>{formatBootcampRange(bootcamp)}</dd>
            </div>
            <div>
              <dt>المدة</dt>
              <dd>{formatCohortDuration(bootcamp)}</dd>
            </div>
            <div>
              <dt>المرشد</dt>
              <dd>{bootcamp.mentor?.fullName ?? "يُعلن قريباً"}</dd>
            </div>
            <div>
              <dt>المقاعد المتبقية</dt>
              <dd>
                {bootcamp.seatsLeft === null
                  ? "السعة تُعلن قريباً"
                  : formatArNumber(bootcamp.seatsLeft)}
              </dd>
            </div>
          </dl>
        </div>
      </Container>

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
