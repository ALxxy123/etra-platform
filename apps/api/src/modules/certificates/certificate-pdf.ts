import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { shapeArabic, toLatinDigits } from './arabic-text';
import {
  certificateSubjectWord,
  type CertificateDocumentData,
} from './certificate-document';

/** A4 أفقي بالنقاط — مقاس الشهادة المتعارف عليه للطباعة. */
const WIDTH = 841.89;
const HEIGHT = 595.28;

const PURPLE = rgb(0.32, 0.204, 0.718); // #5234b7 — لون إترا
const INK = rgb(0.09, 0.09, 0.12);
const MUTED = rgb(0.45, 0.45, 0.52);
const GOLD = rgb(0.78, 0.62, 0.24);

/**
 * ملفّ الخطّ يُقرأ مرة واحدة ويُحتفظ به: قراءة ٢٤٠ كيلوبايت من القرص لكل
 * شهادة تُطلب هدرٌ بلا سبب.
 */
let fontBytes: Uint8Array | null = null;

function loadFontBytes(): Uint8Array {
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
    Buffer.from(loadFontBytes()),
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
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadFontBytes(), { subset: true });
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

  // «معسكر» لمعسكرات إترا و«دورة» لبقية المحتوى: جهة توظيف تقرأ الشهادة
  // لا يجب أن تجد ادّعاءً أوسع أو أضيق مما أتمّ الطالب فعلاً.
  const subject = certificateSubjectWord(data.courseKind);

  centered(page, font, 'منصة إترا التعليمية', HEIGHT - 92, 16, MUTED);
  centered(page, font, `شهادة إتمام ${subject}`, HEIGHT - 145, 40, PURPLE);

  centered(page, font, 'تشهد منصة إترا بأن', HEIGHT - 205, 15, MUTED);
  centered(page, font, data.studentName, HEIGHT - 258, 34);

  centered(page, font, `قد أتمّ بنجاح متطلبات ${subject}`, HEIGHT - 310, 15, MUTED);
  centered(page, font, data.courseTitle, HEIGHT - 356, 24, PURPLE);

  // خطّ فاصل
  page.drawLine({
    start: { x: WIDTH / 2 - 140, y: HEIGHT - 390 },
    end: { x: WIDTH / 2 + 140, y: HEIGHT - 390 },
    color: GOLD,
    thickness: 0.8,
  });

  centered(
    page,
    font,
    `رقم الشهادة: ${data.certificateNumber}   •   تاريخ الإصدار: ${formatDate(data.issuedAt)}`,
    HEIGHT - 425,
    12,
    MUTED,
  );
  centered(page, font, `رمز التحقّق: ${data.verificationCode}`, HEIGHT - 452, 12, MUTED);
  centered(page, font, `للتحقّق من صحّة الشهادة: ${data.verifyUrl}`, 62, 10, MUTED);

  // شهادة مسحوبة يجب أن تُقرأ كذلك في الملف نفسه، لا في صفحة التحقق وحدها —
  // وإلا بقيت النسخة المحفوظة لدى الطالب تبدو سارية إلى الأبد.
  if (data.status === 'REVOKED') {
    centered(page, font, 'هذه الشهادة مسحوبة وغير سارية', HEIGHT / 2 - 30, 26, rgb(0.78, 0.15, 0.15));
  }

  return pdf.save();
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
