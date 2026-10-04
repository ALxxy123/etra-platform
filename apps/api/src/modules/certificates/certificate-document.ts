import {
  loadCompletionArtwork,
  loadCertificateWebFont,
} from "./certificate-artwork";
import { verificationQrDataUrl } from "./certificate-qr";
import { hashesFromHtml, sourceHash } from "../../config/security-headers";
import {
  partnershipLine,
  type CertificatePartnerSnapshot,
  type CertificateTemplateSnapshot,
} from "@etra/validators";

/**
 * مستند الشهادة: صفحة HTML عربية جاهزة للطباعة/الحفظ كـPDF من المتصفح.
 *
 * لماذا HTML وليس توليد PDF على الخادم: مكتبات PDF في Node لا تُشكّل العربية
 * (ربط الحروف واتجاه النص) دون محرك تشكيل، فتخرج الحروف مفكّكة ومعكوسة.
 * المتصفح يُشكّل العربية أصلاً، فطباعته تنتج ملفاً صحيحاً — ونفس الصفحة تعمل
 * كصفحة تحقّق عامة يفتحها صاحب العمل بالرمز.
 */
export interface CertificateDocumentData {
  studentName: string;
  courseTitle: string;
  certificateNumber: string;
  verificationCode: string;
  issuedAt: Date;
  verifyUrl: string;
  status: "ISSUED" | "REVOKED";
  mentorName?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  trainingHours?: number | null;
  projectCompleted?: boolean;
  templateSnapshot?: CertificateTemplateSnapshot | null;
  /** شركاء المعسكر كما جُمِّدوا لحظة الإصدار — لا من الدورة الحيّة. */
  partners?: CertificatePartnerSnapshot[] | null;
}

/** «منصة إترا التعليمية × أ و ب» — أو السطر الأصلي بلا شركاء. */
export function certificateIssuerLine(
  partners: CertificateDocumentData["partners"],
): string {
  const names = (partners ?? []).map((partner) => partner.name);
  return names.length
    ? `منصة إترا التعليمية × ${names.join(" و")}`
    : "منصة إترا التعليمية";
}

/** «بالشراكة مع أ · برعاية ب» — فارغ بلا شركاء. */
export function certificatePartnershipLine(
  partners: CertificateDocumentData["partners"],
): string {
  return partners?.length ? partnershipLine(partners) : "";
}

/**
 * ما تشهد به الشهادة. ثابتٌ لا دالّة بعد حذف الدورات: إترا لا تصدر إلا
 * شهادات معسكرات، وخيارٌ بقيمة واحدة يوهم القارئ بصياغة ثانية لا وجود لها.
 */
export const CERTIFICATE_SUBJECT_WORD = "معسكر";

/**
 * سياسة CSP لصفحة الشهادة وحدها.
 *
 * الصفحة تُخدم تحت `/api`، وسياسة الـAPI (`style-src 'self'`،
 * `script-src-attr 'none'`) كانت تحجب أنماطها الداخلية وزرّ الطباعة —
 * فتظهر لصاحب العمل صفحةً خاماً بلا تنسيق. هنا يُسمح بهما **بالهاش**: لا
 * `unsafe-inline` ولا مصدر مفتوح، ولا سكربت سوى `window.print()`.
 */
export function certificateDocumentCsp(
  html: string,
  imgHosts: readonly string[],
  frameOrigins: readonly string[] = [],
): string {
  const { styles } = hashesFromHtml(html);
  return [
    "default-src 'none'",
    `style-src ${styles.join(" ") || "'none'"}`,
    `img-src 'self' data: ${imgHosts.join(" ")}`.trim(),
    "font-src 'self' data:",
    // مستند القالب يُضمَّن PDF من المسار نفسه.
    "frame-src 'self'",
    "script-src 'none'",
    `script-src-attr 'unsafe-hashes' ${sourceHash(PRINT_HANDLER)}`,
    "base-uri 'none'",
    "form-action 'none'",
    frameOrigins.length
      ? `frame-ancestors 'self' ${frameOrigins
          .filter((origin) => /^https?:\/\/[^\s;]+$/.test(origin))
          .map((origin) => new URL(origin).origin)
          .join(" ")}`
      : "frame-ancestors 'none'",
  ].join("; ");
}

const PRINT_HANDLER = "window.print()";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatCertificateDate(date: Date): string {
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Riyadh",
  }).format(date);
}

export function certificateHours(data: CertificateDocumentData): string {
  return data.trainingHours &&
    Number.isFinite(data.trainingHours) &&
    data.trainingHours > 0
    ? `بإجمالي ${Number(data.trainingHours.toFixed(1))} ساعة تدريبية`
    : "";
}

export function certificatePeriod(data: CertificateDocumentData): string {
  return data.startsAt && data.endsAt && data.startsAt <= data.endsAt
    ? `خلال الفترة من ${formatCertificateDate(data.startsAt)} إلى ${formatCertificateDate(data.endsAt)}`
    : "";
}

/** The same factual wording is used by the browser document and server PDF. */
export function certificateCompletionText(
  data: CertificateDocumentData,
): string {
  const hours = certificateHours(data);
  return (
    "بعد استيفاء المتطلبات التدريبية وإكمال الأنشطة والتطبيقات المقررة" +
    (hours ? "، " + hours : "") +
    "."
  );
}

export const CERTIFICATE_CLOSING =
  "وبناءً عليه، مُنحت هذه الشهادة توثيقًا لإتمام المعسكر، مع تمنياتنا بدوام التوفيق والنجاح.";

export function renderCertificateHtml(
  data: CertificateDocumentData,
  embedded = false,
): string {
  const revoked = data.status === "REVOKED";
  const partnership = certificatePartnershipLine(data.partners);
  const logos = (data.partners ?? [])
    .filter(
      (partner) => partner.logoUrl && /^https:\/\//i.test(partner.logoUrl),
    )
    .map(
      (partner) =>
        `<img src="${escapeHtml(partner.logoUrl!)}" alt="${escapeHtml(partner.name)}" />`,
    )
    .join("");
  const nameLength = [...data.studentName].length;
  const nameSize =
    nameLength > 100
      ? 1.35
      : nameLength > 70
        ? 1.8
        : nameLength > 40
          ? 2.2
          : 2.8;
  const courseSize =
    [...data.courseTitle].length > 100
      ? 1.1
      : [...data.courseTitle].length > 65
        ? 1.5
        : 2;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>شهادة ${escapeHtml(data.certificateNumber)} — إترا</title>
<style>
@font-face{font-family:EtraCertificate;src:url(data:font/woff2;base64,${loadCertificateWebFont().toString("base64")}) format('woff2');font-display:block}
@font-face{font-family:EtraCertificate;src:url(data:font/woff2;base64,${loadCertificateWebFont(true).toString("base64")}) format('woff2');font-weight:700;font-display:block}
@font-face{font-family:EtraLatin;src:url(data:font/woff2;base64,${loadCertificateWebFont(false, true).toString("base64")}) format('woff2');font-display:block}
@font-face{font-family:EtraLatin;src:url(data:font/woff2;base64,${loadCertificateWebFont(true, true).toString("base64")}) format('woff2');font-weight:700;font-display:block}
*{box-sizing:border-box}body{margin:0;background:#f3f1f8;color:#201435;font-family:EtraCertificate,EtraLatin,'Segoe UI',Tahoma,sans-serif}
.actions{display:flex;align-items:center;justify-content:center;gap:12px;padding:18px;font-family:'Segoe UI',Tahoma,sans-serif}
.actions a,.actions button{font:inherit;border:1px solid #ded7ee;border-radius:10px;padding:10px 18px;text-decoration:none;background:white;color:#5234b7;cursor:pointer}
.actions button{background:#5234b7;color:#fff;border-color:#5234b7}.actions p{font-size:13px;color:#736782;margin:0}
.sheet{position:relative;width:min(1120px,100%);aspect-ratio:4/3;margin:0 auto 24px;container-type:inline-size;overflow:hidden}
.artwork{width:100%;height:100%;display:block}.content{position:absolute;inset:0;text-align:center}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.content p{position:absolute;margin:0;left:15%;width:70%;line-height:1.75;font-size:1.28cqw;overflow-wrap:anywhere}
.issuer{top:29%}.certificate-name{position:absolute;top:34%;left:18%;width:64%;height:8%;display:flex;align-items:center;justify-content:center;font-size:${nameSize}cqw;line-height:1.3;color:#4e16a3;overflow-wrap:anywhere}
.achievement{top:44%;left:14%!important;width:72%!important;line-height:1.9!important}.certificate-course{position:absolute;top:49%;left:18%;width:64%;height:7%;display:flex;align-items:center;justify-content:center;font-size:${courseSize}cqw;line-height:1.4;color:#4e16a3;overflow-wrap:anywhere}
.completion-details{position:absolute;top:56%;left:14%;width:72%;height:7%;display:flex;flex-direction:column;justify-content:center;gap:.25cqw}.content .completion-details p{position:static;width:100%;font-size:1.25cqw;line-height:1.7}.content .completion-details .period,.content .completion-details .project{font-size:1cqw}.content .wish{top:64%;left:14%;width:72%;font-size:1.22cqw;color:#4e16a3;line-height:1.7}
.partnership{position:absolute;top:72%;left:26%;width:48%;font-size:.85cqw;color:#6d507c}.partner-logos{display:inline-flex;gap:8px;margin-inline-start:6px;vertical-align:middle}.partner-logos img{height:1.7cqw;max-width:6cqw;object-fit:contain}
.qr-link{position:absolute;top:76%;left:46.3%;width:7.4%;aspect-ratio:1}.qr-link img{width:100%;height:100%;display:block}
.content .qr-caption{top:86%;font-size:.65cqw;color:#736782}.content .issued{top:88%;font-size:.9cqw;color:#4e16a3}.content .number{top:90%;left:30%;width:40%;font-size:.8cqw;color:#736782;direction:rtl}.number bdi{direction:ltr}
.revoked{position:absolute;top:41%;left:5%;width:90%;padding:3% 2%;background:#fff0f0ef;border:2px solid #b91c1c;color:#b91c1c;font-size:2.5cqw;z-index:2}
body.embedded{background:white}body.embedded .actions{display:none}body.embedded .sheet{margin:0;width:100%}
@media(max-width:600px){.actions{flex-wrap:wrap;padding:10px}.actions p{width:100%;text-align:center}.sheet{margin-bottom:0}}
@media print{body{background:white}.actions{display:none}.sheet{width:258mm;height:193.5mm;margin:auto;break-inside:avoid}@page{size:A4 landscape;margin:8mm}}
</style></head>
<body${embedded ? ' class="embedded"' : ""}>
<div class="actions"><button onclick="${PRINT_HANDLER}">حفظ كـPDF أو طباعة</button><a href="${escapeHtml(data.verifyUrl)}" target="_blank" rel="noopener noreferrer">التحقق من الشهادة</a><p>وثيقة إتمام صادرة من منصة إترا</p></div>
<main class="sheet" aria-label="شهادة إتمام معسكر">
<img class="artwork" alt="" src="data:image/jpeg;base64,${loadCompletionArtwork().toString("base64")}" />
<div class="content"><h1 class="sr-only">شهادة إتمام ${CERTIFICATE_SUBJECT_WORD}</h1>
<p class="issuer">تشهد إدارة إترا بأن</p><strong class="certificate-name">${escapeHtml(data.studentName)}</strong>
<p class="achievement">قد أتمّ بنجاح متطلبات ${CERTIFICATE_SUBJECT_WORD}</p><strong class="certificate-course">${escapeHtml(data.courseTitle)}</strong>
<div class="completion-details"><p class="completion">${escapeHtml(certificateCompletionText(data))}</p>
${certificatePeriod(data) ? `<p class="period">${escapeHtml(certificatePeriod(data))}</p>` : ""}
${data.projectCompleted ? '<p class="project">واجتاز المشروع النهائي بنجاح</p>' : ""}</div>
<p class="wish">${escapeHtml(CERTIFICATE_CLOSING)}</p>
${partnership ? `<div class="partnership">${escapeHtml(partnership)}${logos ? `<span class="partner-logos">${logos}</span>` : ""}</div>` : ""}
<a class="qr-link" href="${escapeHtml(data.verifyUrl)}" aria-label="التحقق من صحة الشهادة"><img src="${verificationQrDataUrl(data.verifyUrl)}" alt="رمز QR للتحقق من الشهادة" /></a>
<p class="qr-caption">امسح الرمز للتحقق من صحة الشهادة</p>
<p class="issued">تاريخ الإصدار: ${escapeHtml(formatCertificateDate(data.issuedAt))}</p><p class="number">رقم الشهادة: <bdi>${escapeHtml(data.certificateNumber)}</bdi></p>
${revoked ? '<div class="revoked" role="alert">هذه الشهادة مسحوبة وغير سارية</div>' : ""}
</div></main></body></html>`;
}
