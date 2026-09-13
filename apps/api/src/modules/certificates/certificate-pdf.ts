import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { shapeArabic, toLatinDigits } from './arabic-text';
import {
  CERTIFICATE_SUBJECT_WORD,
  certificateIssuerLine,
  certificatePartnershipLine,
  type CertificateDocumentData,
} from './certificate-document';

/** A4 أفقي بالنقاط — مقاس الشهادة المتعارف عليه للطباعة. */
export const CERTIFICATE_WIDTH = 841.89;
export const CERTIFICATE_HEIGHT = 595.28;
const WIDTH = CERTIFICATE_WIDTH;
const HEIGHT = CERTIFICATE_HEIGHT;

const PURPLE = rgb(0.32, 0.204, 0.718); // #5234b7 — لون إترا
const INK = rgb(0.09, 0.09, 0.12);
const MUTED = rgb(0.45, 0.45, 0.52);
const GOLD = rgb(0.78, 0.62, 0.24);

/**
 * ملفّ الخطّ يُقرأ مرة واحدة ويُحتفظ به: قراءة ٢٤٠ كيلوبايت من القرص لكل
 * شهادة تُطلب هدرٌ بلا سبب.
 */
let fontBytes: Uint8Array | null = null;

export function loadCertificateFontBytes(): Uint8Array {
  if (fontBytes) return fontBytes;
  // يعمل من `src` أثناء التطوير ومن `dist` بعد البناء.
  const candidates = [
    resolve(process.cwd(), 'apps/api/assets/fonts/etra-sans-regular.otf'),
    resolve(process.cwd(), 'assets/fonts/etra-sans-regular.otf'),
    join(__dirname, '../../../assets/fonts/etra-sans-regular.otf'),
    join(__dirname, '../../../../assets/fonts/etra-sans-regular.otf'),
  ];
  for (const candidate of candidates) {
    try {
      fontBytes = readFileSync(candidate);
      return fontBytes;
    } catch {
      continue;
    }
  }
  throw new Error('لم يُعثر على خطّ الشهادة (assets/fonts/etra-sans-regular.otf)');
}

/** نسخة fontkit من الخطّ — لفحص تغطية المحارف قبل رسمها. */
interface GlyphCoverage {
  glyphForCodePoint(codePoint: number): { id: number } | undefined;
}

let coverage: GlyphCoverage | null = null;

function fontCoverage(): GlyphCoverage {
  coverage ??= fontkit.create(
    Buffer.from(loadCertificateFontBytes()),
  ) as unknown as GlyphCoverage;
  return coverage;
}

/**
 * يستبدل أي شكل عربي لا رسم له في الخطّ بحرفه الأساسي.
 *
 * ⚠️ ليست احتياطاً نظرياً: خطّ إترا يحوي معظم كتلة الأشكال لكنه **يُسقط
 * الأشكال المنفصلة كلها** (ﺍ ﺃ ﻭ …)، ومحرف بلا رسم يُطبع مربّعاً فارغاً في
 * الشهادة. التوحيد القانوني (NFKC) يعيد الشكل المنفصل إلى حرفه الأساسي —
 * وهو موجود ويُرسم بالصورة نفسها في السياق المنفصل.
 *
 * NFKC لا NFKD: الأخير يفكّك «ﺃ» إلى ألف + همزة (محرفين)، والأول يعيدها
 * محرفاً واحداً موجوداً في الخطّ.
 */
export function withFontFallback(text: string): string {
  const font = fontCoverage();
  let out = '';
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (font.glyphForCodePoint(cp)?.id) {
      out += char;
      continue;
    }
    const base = char.normalize('NFKC');
    // محرف واحد فقط: الروابط (لام-ألف) تفكيكها يقلب ترتيبها بصرياً.
    out += [...base].length === 1 && font.glyphForCodePoint(base.codePointAt(0)!)?.id
      ? base
      : char;
  }
  return out;
}

/** يرسم نصاً عربياً في منتصف العرض. */
function centered(
  page: PDFPage,
  font: PDFFont,
  text: string,
  y: number,
  size: number,
  color = INK,
): void {
  const drawn = withFontFallback(shapeArabic(toLatinDigits(text)));
  const width = font.widthOfTextAtSize(drawn, size);
  page.drawText(drawn, {
    x: (WIDTH - width) / 2,
    y,
    size,
    font,
    color,
  });
}

/**
 * شهادة إترا كملف PDF حقيقي.
 *
 * سبق أن كانت صفحة HTML يطبعها الطالب من متصفحه، و`pdfUrl` يبقى `null` دائماً
 * — أي لا ملف يُرفق بسيرة ذاتية ولا يُشارَك على LinkedIn. العربية تخرج من
 * مكتبات PDF مفكّكة ومعكوسة، فحُلّت في `arabic-text.ts` بالتشكيل ثم BiDi.
 */
export async function renderCertificatePdf(
  data: CertificateDocumentData,
  /** جلب شعارات الشركاء. غيابه أو فشله يُبقي الشهادة نصّاً — لا يُسقطها. */
  fetchImage?: (url: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadCertificateFontBytes(), { subset: true });
  const page = pdf.addPage([WIDTH, HEIGHT]);

  pdf.setTitle(`شهادة ${data.certificateNumber}`);
  pdf.setSubject(data.courseTitle);
  pdf.setProducer('ETRA');

  // إطار مزدوج
  page.drawRectangle({
    x: 24,
    y: 24,
    width: WIDTH - 48,
    height: HEIGHT - 48,
    borderColor: PURPLE,
    borderWidth: 3,
  });
  page.drawRectangle({
    x: 34,
    y: 34,
    width: WIDTH - 68,
    height: HEIGHT - 68,
    borderColor: GOLD,
    borderWidth: 0.8,
  });

  const subject = CERTIFICATE_SUBJECT_WORD;

  const partnership = certificatePartnershipLine(data.partners);
  // سطر الشراكة يأخذ مكانه تحت عنوان المعسكر ويُزيح ما تحته قليلاً.
  const shift = partnership ? 18 : 0;

  fitted(page, font, certificateIssuerLine(data.partners), HEIGHT - 92, 16, MUTED);
  centered(page, font, `شهادة إتمام ${subject}`, HEIGHT - 145, 40, PURPLE);

  centered(page, font, 'تشهد منصة إترا بأن', HEIGHT - 205, 15, MUTED);
  centered(page, font, data.studentName, HEIGHT - 258, 34);

  centered(page, font, `قد أتمّ بنجاح متطلبات ${subject}`, HEIGHT - 310, 15, MUTED);
  centered(page, font, data.courseTitle, HEIGHT - 356, 24, PURPLE);
  if (partnership) fitted(page, font, partnership, HEIGHT - 384, 14, GOLD);

  // خطّ فاصل
  page.drawLine({
    start: { x: WIDTH / 2 - 140, y: HEIGHT - 390 - shift },
    end: { x: WIDTH / 2 + 140, y: HEIGHT - 390 - shift },
    color: GOLD,
    thickness: 0.8,
  });

  centered(
    page,
    font,
    `رقم الشهادة: ${data.certificateNumber}   •   تاريخ الإصدار: ${formatDate(data.issuedAt)}`,
    HEIGHT - 425 - shift,
    12,
    MUTED,
  );
  centered(page, font, `رمز التحقّق: ${data.verificationCode}`, HEIGHT - 452 - shift, 12, MUTED);

  if (fetchImage && data.partners?.length) {
    await drawPartnerLogos(pdf, page, data.partners, fetchImage);
  }
  centered(page, font, `للتحقّق من صحّة الشهادة: ${data.verifyUrl}`, 62, 10, MUTED);

  // شهادة مسحوبة يجب أن تُقرأ كذلك في الملف نفسه، لا في صفحة التحقق وحدها —
  // وإلا بقيت النسخة المحفوظة لدى الطالب تبدو سارية إلى الأبد.
  if (data.status === 'REVOKED') {
    centered(page, font, 'هذه الشهادة مسحوبة وغير سارية', HEIGHT / 2 - 30, 26, rgb(0.78, 0.15, 0.15));
  }

  return pdf.save();
}

/** مثل `centered` لكن يصغّر الخطّ حتى يتّسع السطر — أسماء الجهات بلا سقف طول. */
function fitted(
  page: PDFPage,
  font: PDFFont,
  text: string,
  y: number,
  size: number,
  color = INK,
): void {
  const maxWidth = WIDTH - 160;
  const drawn = withFontFallback(shapeArabic(toLatinDigits(text)));
  let fit = size;
  while (fit > 8 && font.widthOfTextAtSize(drawn, fit) > maxWidth) fit -= 0.5;
  centered(page, font, text, y, fit, color);
}

const LOGO_HEIGHT = 34;
const LOGO_MAX_WIDTH = 120;
const LOGO_GAP = 28;
const LOGO_Y = 82;

/**
 * صفّ شعارات الشركاء فوق سطر التحقّق. كل شعار مستقلّ: فشل جلب واحد أو
 * صيغة غير مدعومة يُسقطه وحده، والنصّ فوقه يحمل الشراكة بأي حال.
 */
async function drawPartnerLogos(
  pdf: PDFDocument,
  page: PDFPage,
  partners: NonNullable<CertificateDocumentData['partners']>,
  fetchImage: (url: string) => Promise<Uint8Array>,
): Promise<void> {
  const images = (
    await Promise.all(
      partners.map(async (partner) => {
        if (!partner.logoUrl) return null;
        try {
          const bytes = await fetchImage(partner.logoUrl);
          if (bytes[0] === 0x89) return await pdf.embedPng(bytes);
          if (bytes[0] === 0xff && bytes[1] === 0xd8) return await pdf.embedJpg(bytes);
          return null;
        } catch {
          return null;
        }
      }),
    )
  ).filter((image): image is NonNullable<typeof image> => image !== null);
  if (!images.length) return;

  const sized = images.map((image) => {
    const scale = Math.min(LOGO_HEIGHT / image.height, LOGO_MAX_WIDTH / image.width);
    return { image, width: image.width * scale, height: image.height * scale };
  });
  const total =
    sized.reduce((sum, logo) => sum + logo.width, 0) + LOGO_GAP * (sized.length - 1);
  let x = (WIDTH - total) / 2;
  for (const logo of sized) {
    page.drawImage(logo.image, {
      x,
      y: LOGO_Y + (LOGO_HEIGHT - logo.height) / 2,
      width: logo.width,
      height: logo.height,
    });
    x += logo.width + LOGO_GAP;
  }
}

function formatDate(date: Date): string {
  // تقويم ميلادي بأرقام لاتينية: الشهادة قد تُقرأ خارج السعودية.
  return new Intl.DateTimeFormat('ar', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    calendar: 'gregory',
    numberingSystem: 'latn',
  }).format(date);
}
