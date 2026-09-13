import { Link, useParams } from "react-router-dom";
import { Container } from "../components/Container/Container";
import { PartnerLogo } from "../components/PartnerLockup/PartnerLockup";
import { partnershipLine, type PartnershipType } from "../lib/partners";
import { useBackendResource } from "../lib/useBackendResource";
import "./certificateVerify.css";

/**
 * صفحة التحقّق العامة من الشهادة.
 *
 * ## العطل الذي عالجته
 *
 * مستند الشهادة يطبع رابط تحقّق يقصده صاحب العمل، وكان يشير إلى
 * `/api/certificates/verify/:code` — وهي **نقطة JSON لا صفحة**. فمن يفتح
 * الرابط المطبوع على شهادة موظّف يرى شيفرة خام:
 *
 *     {"valid":true,"certificateNumber":"…","studentName":"…"}
 *
 * وهذا أسوأ من رابط معطّل: الرابط المعطّل يُقرأ خطأً عابراً، أمّا هذه فتُقرأ
 * منصّةً غير جادّة — في اللحظة الوحيدة التي تُعرض فيها إترا على جهة توظيف.
 *
 * الصفحة عامة بلا حساب عمداً: رمز التحقّق نفسه هو المفتاح، وهو عشوائي
 * ٦٤-بت — وطلب تسجيل دخول من صاحب عمل يعني ألّا يتحقّق أحد أبداً.
 */

type Verification = {
  valid: boolean;
  certificateNumber: string;
  studentName: string;
  courseTitle: string;
  /** يغيب من استجابة قديمة — عندها صياغة «دورة» المحايدة أولاً. */
  courseKind?: "COURSE" | "BOOTCAMP";
  issuedAt: string | null;
  /**
   * شركاء المعسكر كما جُمِّدوا في الشهادة لحظة إصدارها — لا كما هم اليوم.
   * يغيب من استجابة قديمة فلا يُعرض شيء.
   */
  partners?: Array<{ name: string; type: PartnershipType; logoUrl: string | null }>;
};

function issuedOn(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-SA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Riyadh",
    calendar: "gregory",
    numberingSystem: "arab",
  }).format(date);
}

export function CertificateVerifyPage() {
  const { code } = useParams<{ code: string }>();
  const resource = useBackendResource<Verification | null>({
    path: code ? `/certificates/verify/${encodeURIComponent(code)}` : null,
    initial: null,
    auth: false,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر التحقّق من الشهادة الآن. حاول مجدداً.",
  });

  return (
    <div className="cert-verify">
      <Container className="cert-verify__frame">
        <p className="cert-verify__index">إترا / التحقّق من شهادة</p>

        {resource.status === "loading" ? (
          <p className="cert-verify__pending" role="status" aria-live="polite">
            جارٍ التحقّق…
          </p>
        ) : resource.status === "success" && resource.data?.valid ? (
          <Valid data={resource.data} />
        ) : (
          /*
           * ٤٠٤ من الخادم تعني «رمز غير صالح» لا عطلاً. والتمييز مهمّ: صاحب
           * العمل يحتاج أن يعرف أن الشهادة **غير صحيحة**، لا أن الموقع متعطّل.
           */
          <Invalid
            technical={
              resource.status === "error" && resource.errorStatus !== 404
                ? resource.error
                : null
            }
            onRetry={resource.retry}
          />
        )}
      </Container>
    </div>
  );
}

function Valid({ data }: { data: Verification }) {
  const date = issuedOn(data.issuedAt);

  return (
    <section className="cert-verify__card cert-verify__card--valid">
      <p className="cert-verify__stamp">شهادة موثّقة</p>
      <h1>{data.studentName}</h1>
      <p className="cert-verify__course">
        أتمّ {data.courseKind === "BOOTCAMP" ? "معسكر" : ""} «{data.courseTitle}»
        على منصة إترا.
      </p>
      {data.partners?.length ? (
        <div className="cert-verify__partners">
          <span className="cert-verify__partner-logos" aria-hidden="true">
            {data.partners.map((partner) => (
              <PartnerLogo key={partner.name} partner={partner} size="md" />
            ))}
          </span>
          <p>{partnershipLine(data.partners)}</p>
        </div>
      ) : null}

      <dl className="cert-verify__facts">
        <div>
          <dt>رقم الشهادة</dt>
          {/*
            رقم الشهادة يُنسخ ويُقارن بالمستند، فيبقى بأرقامه اللاتينية كما
            طُبع عليه — لا تُحوَّل عربيةً هنديةً فيتعذّر التطابق بالعين.
          */}
          <dd className="cert-verify__number">{data.certificateNumber}</dd>
        </div>
        {date ? (
          <div>
            <dt>تاريخ الإصدار</dt>
            <dd>{date}</dd>
          </div>
        ) : null}
      </dl>

      <p className="cert-verify__note">
        هذه البيانات مقروءة مباشرةً من سجلّ إترا لحظة فتح الصفحة.
      </p>

      <Link className="cert-verify__link" to="/">
        تعرّف على إترا ←
      </Link>
    </section>
  );
}

function Invalid({
  technical,
  onRetry,
}: {
  technical: string | null;
  onRetry: () => void;
}) {
  return (
    <section className="cert-verify__card cert-verify__card--invalid" role="alert">
      <p className="cert-verify__stamp cert-verify__stamp--invalid">
        {technical ? "تعذّر التحقّق" : "شهادة غير صالحة"}
      </p>
      <h1>
        {technical ? "لم نتمكّن من الوصول للسجلّ" : "لا نجد شهادة بهذا الرمز"}
      </h1>
      <p className="cert-verify__course">
        {technical ??
          "تأكّد من الرمز كما هو مطبوع على المستند. وقد تكون الشهادة سُحبت."}
      </p>

      {technical ? (
        <button type="button" className="cert-verify__retry" onClick={onRetry}>
          إعادة المحاولة
        </button>
      ) : null}

      <Link className="cert-verify__link" to="/">
        تعرّف على إترا ←
      </Link>
    </section>
  );
}
