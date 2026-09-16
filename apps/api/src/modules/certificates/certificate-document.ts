import { hashesFromHtml, sourceHash } from '../../config/security-headers';
import {
  partnershipLine,
  type CertificatePartnerSnapshot,
  type CertificateTemplateSnapshot,
} from '@etra/validators';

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
  status: 'ISSUED' | 'REVOKED';
  mentorName?: string | null;
  templateSnapshot?: CertificateTemplateSnapshot | null;
  /** شركاء المعسكر كما جُمِّدوا لحظة الإصدار — لا من الدورة الحيّة. */
  partners?: CertificatePartnerSnapshot[] | null;
}

/** «منصة إترا التعليمية × أ و ب» — أو السطر الأصلي بلا شركاء. */
export function certificateIssuerLine(
  partners: CertificateDocumentData['partners'],
): string {
  const names = (partners ?? []).map((partner) => partner.name);
  return names.length
    ? `منصة إترا التعليمية × ${names.join(' و')}`
    : 'منصة إترا التعليمية';
}

/** «بالشراكة مع أ · برعاية ب» — فارغ بلا شركاء. */
export function certificatePartnershipLine(
  partners: CertificateDocumentData['partners'],
): string {
  return partners?.length ? partnershipLine(partners) : '';
}

/**
 * ما تشهد به الشهادة. ثابتٌ لا دالّة بعد حذف الدورات: إترا لا تصدر إلا
 * شهادات معسكرات، وخيارٌ بقيمة واحدة يوهم القارئ بصياغة ثانية لا وجود لها.
 */
export const CERTIFICATE_SUBJECT_WORD = 'معسكر';

/**
 * سياسة CSP لصفحة الشهادة وحدها.
 *
 * الصفحة تُخدم تحت `/api`، وسياسة الـAPI (`style-src 'self'`،
 * `script-src-attr 'none'`) كانت تحجب أنماطها الداخلية وزرّ الطباعة —
 * فتظهر لصاحب العمل صفحةً خاماً بلا تنسيق. هنا يُسمح بهما **بالهاش**: لا
 * `unsafe-inline` ولا مصدر مفتوح، ولا سكربت سوى `window.print()`.
 */
export function certificateDocumentCsp(html: string, imgHosts: readonly string[]): string {
  const { styles } = hashesFromHtml(html);
  return [
    "default-src 'none'",
    `style-src ${styles.join(' ') || "'none'"}`,
    `img-src 'self' data: ${imgHosts.join(' ')}`.trim(),
    "font-src 'self'",
    // مستند القالب يُضمَّن PDF من المسار نفسه.
    "frame-src 'self'",
    "script-src 'none'",
    `script-src-attr 'unsafe-hashes' ${sourceHash(PRINT_HANDLER)}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const PRINT_HANDLER = 'window.print()';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatArabicDate(date: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function renderCertificateHtml(data: CertificateDocumentData): string {
  const revoked = data.status === 'REVOKED';
  const subject = CERTIFICATE_SUBJECT_WORD;
  const partnership = certificatePartnershipLine(data.partners);
  const logos = (data.partners ?? [])
    .filter((partner) => partner.logoUrl && /^https:\/\//i.test(partner.logoUrl))
    .map(
      (partner) =>
        `<img src="${escapeHtml(partner.logoUrl!)}" alt="${escapeHtml(partner.name)}" />`,
    )
    .join('');
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>شهادة ${escapeHtml(data.certificateNumber)} — إترا</title>
<style>
  :root { --brand:#5234b7; --ink:#17211b; --muted:#6b7280; }
  * { box-sizing:border-box; }
  body { margin:0; background:#eef0f6; font-family:"Segoe UI",Tahoma,Arial,sans-serif; color:var(--ink); }
  .sheet { width:1000px; max-width:96vw; margin:28px auto; background:#fff; border-radius:18px;
           padding:56px 64px; box-shadow:0 24px 70px rgba(23,33,27,.12); position:relative; }
  .sheet::before { content:""; position:absolute; inset:14px; border:2px solid var(--brand); border-radius:12px; opacity:.25; pointer-events:none; }
  .brand { font-size:26px; font-weight:800; color:var(--brand); letter-spacing:.5px; display:flex; align-items:center; gap:14px; }
  .brand .times { color:var(--muted); font-weight:400; }
  .brand .logos { display:flex; gap:12px; }
  .brand img { height:40px; max-width:140px; object-fit:contain; }
  .partnership { color:#9a7a2e; font-weight:700; margin:-14px 0 20px; }
  .kicker { color:var(--muted); margin-top:6px; }
  h1 { font-size:38px; margin:34px 0 8px; }
  .name { font-size:34px; font-weight:800; color:var(--brand); margin:18px 0; }
  .course { font-size:24px; font-weight:700; margin:10px 0 26px; }
  .meta { display:flex; flex-wrap:wrap; gap:26px; margin-top:34px; padding-top:22px; border-top:1px solid #e6e8ef; color:var(--muted); font-size:14px; }
  .meta strong { display:block; color:var(--ink); font-size:15px; margin-top:4px; direction:ltr; text-align:right; }
  .verify { margin-top:26px; font-size:13px; color:var(--muted); }
  .verify a { color:var(--brand); word-break:break-all; }
  .revoked { background:#fef2f2; color:#b91c1c; border:1px solid #fecaca; padding:12px 16px; border-radius:10px; font-weight:700; margin-bottom:22px; }
  .actions { text-align:center; margin:0 0 26px; }
  button { background:var(--brand); color:#fff; border:0; border-radius:10px; padding:12px 26px; font-size:15px; cursor:pointer; }
  @media print {
    body { background:#fff; }
    .sheet { box-shadow:none; margin:0; width:100%; padding:40px; }
    .actions { display:none; }
    @page { size:A4 landscape; margin:12mm; }
  }
</style>
</head>
<body>
  <div class="actions"><button onclick="${PRINT_HANDLER}">حفظ كـPDF أو طباعة</button></div>
  <div class="sheet">
    ${revoked ? '<div class="revoked">⚠ هذه الشهادة ملغاة ولم تعد سارية.</div>' : ''}
    <div class="brand">إترا${logos ? `<span class="times">×</span><span class="logos">${logos}</span>` : ''}</div>
    <div class="kicker">${escapeHtml(certificateIssuerLine(data.partners))}</div>

    <h1>شهادة إتمام ${subject}</h1>
    <p>تشهد منصة إترا بأن</p>
    <div class="name">${escapeHtml(data.studentName)}</div>
    <p>قد أتمّ بنجاح متطلبات ${subject}</p>
    <div class="course">${escapeHtml(data.courseTitle)}</div>
    ${partnership ? `<p class="partnership">${escapeHtml(partnership)}</p>` : ''}

    <div class="meta">
      <div>رقم الشهادة<strong>${escapeHtml(data.certificateNumber)}</strong></div>
      <div>تاريخ الإصدار<strong>${escapeHtml(formatArabicDate(data.issuedAt))}</strong></div>
      <div>رمز التحقق<strong>${escapeHtml(data.verificationCode)}</strong></div>
    </div>

    <p class="verify">
      للتحقق من صحة هذه الشهادة:
      <a href="${escapeHtml(data.verifyUrl)}">${escapeHtml(data.verifyUrl)}</a>
    </p>
  </div>
</body>
</html>`;
}
