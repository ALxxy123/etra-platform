import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { shapeArabic, toLatinDigits } from "./arabic-text";
import {
  certificatePartnershipLine,
  certificateCompletionText,
  CERTIFICATE_CLOSING,
  certificatePeriod,
  formatCertificateDate,
  type CertificateDocumentData,
} from "./certificate-document";
import {
  loadCompletionArtwork,
  loadCertificateHtmlFont,
} from "./certificate-artwork";
import { verificationQr } from "./certificate-qr";

/** Shared custom template default size. The supplied default uses its native 4:3 ratio. */
export const CERTIFICATE_WIDTH = 841.89;
export const CERTIFICATE_HEIGHT = 595.28;
const INK = rgb(0.125, 0.078, 0.208);
const PURPLE = rgb(0.306, 0.086, 0.639);
const MUTED = rgb(0.451, 0.404, 0.51);

export function loadCertificateFontBytes(): Uint8Array {
  return loadCertificateHtmlFont();
}

/** shapeArabic already returns visual LTR glyph order; prevent fontkit from reversing it again. */
export const certificateFontkit = {
  create(bytes: Uint8Array) {
    const font = fontkit.create(bytes);
    // The bundled declarations omit the script/language/direction parameters
    // supported by fontkit's runtime. This typed adapter makes direction explicit.
    const layout = font.layout.bind(font) as (
      text: string,
      features?: Parameters<typeof font.layout>[1],
      script?: string,
      language?: string,
      direction?: "ltr" | "rtl",
    ) => ReturnType<typeof font.layout>;
    font.layout = (text, features) =>
      layout(text, features, undefined, undefined, "ltr");
    return font;
  },
};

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
  let out = "";
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (font.glyphForCodePoint(cp)?.id) {
      out += char;
      continue;
    }
    const base = char.normalize("NFKC");
    // محرف واحد فقط: الروابط (لام-ألف) تفكيكها يقلب ترتيبها بصرياً.
    out +=
      [...base].length === 1 && font.glyphForCodePoint(base.codePointAt(0)!)?.id
        ? base
        : char;
  }
  return out;
}

/** Wrap logical Arabic first, then shape each complete line. No reversed line order or truncated names. */
function linesFor(
  font: Pick<PDFFont, "widthOfTextAtSize">,
  text: string,
  size: number,
  maxWidth: number,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const width = (line: string) =>
    font.widthOfTextAtSize(
      withFontFallback(shapeArabic(toLatinDigits(line))),
      size,
    );
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (width(word) > maxWidth) {
      if (line) {
        lines.push(line);
        line = "";
      }
      for (const char of word) {
        if (line && width(line + char) > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    } else if (!line || width(line + " " + word) <= maxWidth)
      line += (line ? " " : "") + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function layoutCertificateText(
  font: Pick<PDFFont, "widthOfTextAtSize">,
  text: string,
  maxSize: number,
  maxWidth: number,
  maxLines = 2,
) {
  let size = maxSize;
  let lines = linesFor(font, text, size, maxWidth);
  while (lines.length > maxLines && size > 6) {
    size = Math.max(6, size - 0.25);
    lines = linesFor(font, text, size, maxWidth);
  }
  return { size, lines };
}

const ARABIC_RUNS =
  /([\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]+|[^\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]+)/g;
export function certificateTextRuns(
  text: string,
  arabic: PDFFont,
  latin: PDFFont,
) {
  return (text.match(ARABIC_RUNS) ?? []).map((value) => ({
    text: value,
    font: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/.test(
      value,
    )
      ? arabic
      : latin,
  }));
}
export function certificateTextWidth(
  text: string,
  size: number,
  arabic: PDFFont,
  latin: PDFFont,
) {
  return certificateTextRuns(text, arabic, latin).reduce(
    (width, run) => width + run.font.widthOfTextAtSize(run.text, size),
    0,
  );
}
export function drawCertificateText(
  page: PDFPage,
  text: string,
  arabic: PDFFont,
  latin: PDFFont,
  x: number,
  y: number,
  size: number,
  color = INK,
) {
  for (const run of certificateTextRuns(text, arabic, latin)) {
    page.drawText(run.text, { x, y, font: run.font, size, color });
    x += run.font.widthOfTextAtSize(run.text, size);
  }
}

function drawCentered(
  page: PDFPage,
  font: PDFFont,
  latin: PDFFont,
  text: string,
  topPercent: number,
  sizePercent: number,
  widthPercent = 50,
  color = INK,
  maxLines = 1,
) {
  if (!text) return;
  const width = page.getWidth(),
    height = page.getHeight();
  const measure = {
    widthOfTextAtSize: (text: string, size: number) =>
      certificateTextWidth(text, size, font, latin),
  };
  const layout = layoutCertificateText(
    measure,
    text,
    (sizePercent / 100) * width,
    (widthPercent / 100) * width,
    maxLines,
  );
  const lineHeight = layout.size * 1.4;
  const centerY = height * (1 - topPercent / 100);
  layout.lines.forEach((raw, index) => {
    const line = withFontFallback(shapeArabic(toLatinDigits(raw)));
    const y =
      centerY +
      ((layout.lines.length - 1) / 2 - index) * lineHeight -
      layout.size * 0.35;
    drawCertificateText(
      page,
      line,
      font,
      latin,
      (width - certificateTextWidth(line, layout.size, font, latin)) / 2,
      y,
      layout.size,
      color,
    );
  });
}

function drawVerificationQr(page: PDFPage, url: string) {
  const qr = verificationQr(url),
    width = page.getWidth(),
    height = page.getHeight();
  const size = width * 0.074,
    unit = size / (qr.size + 8),
    left = (width - size) / 2,
    top = height * 0.24;
  page.drawRectangle({
    x: left,
    y: top - size,
    width: size,
    height: size,
    color: rgb(1, 1, 1),
  });
  for (let row = 0; row < qr.size; row++)
    for (let col = 0; col < qr.size; col++)
      if (qr.get(row, col)) {
        page.drawRectangle({
          x: left + (col + 4) * unit,
          y: top - (row + 5) * unit,
          width: unit + 0.005,
          height: unit + 0.005,
          color: rgb(0.141, 0.067, 0.31),
        });
      }
}

export async function renderCertificatePdf(
  data: CertificateDocumentData,
  fetchImage?: (url: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(certificateFontkit);
  const font = await pdf.embedFont(loadCertificateFontBytes(), {
    subset: true,
  });
  const bold = await pdf.embedFont(loadCertificateHtmlFont(true), {
    subset: true,
  });
  const latin = await pdf.embedFont(loadCertificateHtmlFont(false, true), {
    subset: true,
  });
  const latinBold = await pdf.embedFont(loadCertificateHtmlFont(true, true), {
    subset: true,
  });
  const artwork = await pdf.embedJpg(loadCompletionArtwork());
  const width = CERTIFICATE_WIDTH,
    height = (width * artwork.height) / artwork.width;
  const page = pdf.addPage([width, height]);
  page.drawImage(artwork, { x: 0, y: 0, width, height });
  pdf.setTitle(`شهادة ${data.certificateNumber}`);
  pdf.setSubject(data.courseTitle);
  pdf.setProducer("ETRA");
  pdf.setCreationDate(data.issuedAt);
  pdf.setModificationDate(data.issuedAt);
  drawCentered(page, font, latin, "تشهد إدارة إترا بأن", 29.2, 1.3);
  drawCentered(
    page,
    bold,
    latinBold,
    data.studentName,
    37.5,
    2.8,
    56,
    PURPLE,
    2,
  );
  drawCentered(page, font, latin, "قد أتمّ بنجاح متطلبات معسكر", 44.8, 1.3, 72);
  drawCentered(page, bold, latinBold, data.courseTitle, 50.5, 2, 64, PURPLE, 2);
  drawCentered(
    page,
    font,
    latin,
    certificateCompletionText(data),
    58,
    1.25,
    72,
    INK,
    2,
  );
  drawCentered(page, font, latin, certificatePeriod(data), 61, 1, 72);
  if (data.projectCompleted)
    drawCentered(page, font, latin, "واجتاز المشروع النهائي بنجاح", 63, 1, 72);
  drawCentered(page, font, latin, CERTIFICATE_CLOSING, 66, 1.22, 72, PURPLE, 2);
  const partnership = certificatePartnershipLine(data.partners);
  if (partnership)
    drawCentered(page, font, latin, partnership, 73, 0.85, 45, MUTED);
  if (fetchImage && data.partners?.length) {
    const results = await Promise.all(
      data.partners.map(async (partner) => {
        if (!partner.logoUrl) return null;
        try {
          const bytes = await fetchImage(partner.logoUrl);
          return bytes[0] === 0x89
            ? await pdf.embedPng(bytes)
            : bytes[0] === 0xff
              ? await pdf.embedJpg(bytes)
              : null;
        } catch {
          return null;
        }
      }),
    );
    const images = results.filter(
      (v): v is NonNullable<typeof v> => v !== null,
    );
    let x = width * 0.61;
    for (const image of images) {
      const scale = Math.min(
        (width * 0.045) / image.width,
        (width * 0.014) / image.height,
      );
      page.drawImage(image, {
        x,
        y: height * 0.255,
        width: image.width * scale,
        height: image.height * scale,
      });
      x += image.width * scale + 4;
    }
  }
  drawVerificationQr(page, data.verifyUrl);
  drawCentered(
    page,
    font,
    latin,
    "امسح الرمز للتحقق من صحة الشهادة",
    87,
    0.65,
    45,
    MUTED,
  );
  drawCentered(
    page,
    font,
    latin,
    `تاريخ الإصدار: ${formatCertificateDate(data.issuedAt)}`,
    89,
    0.95,
    45,
    PURPLE,
  );
  drawCentered(
    page,
    font,
    latin,
    `رقم الشهادة: ${data.certificateNumber}`,
    91,
    0.8,
    40,
    MUTED,
  );
  if (data.status === "REVOKED") {
    page.drawRectangle({
      x: width * 0.05,
      y: height * 0.44,
      width: width * 0.9,
      height: height * 0.12,
      color: rgb(1, 0.94, 0.94),
      opacity: 0.97,
      borderColor: rgb(0.72, 0.1, 0.1),
      borderWidth: 2,
    });
    drawCentered(
      page,
      font,
      latin,
      "هذه الشهادة مسحوبة وغير سارية",
      50,
      2.5,
      80,
      rgb(0.72, 0.1, 0.1),
    );
  }
  return pdf.save();
}
