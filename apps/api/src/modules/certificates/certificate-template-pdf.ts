import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { CertificateTemplateField, CertificateTemplateSnapshot } from '@etra/validators';
import { shapeArabic, toLatinDigits } from './arabic-text';
import { certificatePartnershipLine, type CertificateDocumentData } from './certificate-document';
import { CERTIFICATE_HEIGHT, CERTIFICATE_WIDTH, loadCertificateFontBytes, withFontFallback } from './certificate-pdf';

type WidthFont = Pick<PDFFont, 'widthOfTextAtSize'>;

export function sanitizeCertificateText(value: string, maxLength = 160): string {
  const safe = [...value].filter((character) => {
    const point = character.codePointAt(0) ?? 0;
    return !(
      point <= 0x1f ||
      (point >= 0x7f && point <= 0x9f) ||
      point === 0x061c ||
      point === 0x200e ||
      point === 0x200f ||
      (point >= 0x202a && point <= 0x202e) ||
      (point >= 0x2066 && point <= 0x2069)
    );
  }).join('');
  return safe.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function percentageBox(field: Pick<CertificateTemplateField, 'x' | 'y' | 'width'>, pageWidth = CERTIFICATE_WIDTH, pageHeight = CERTIFICATE_HEIGHT) {
  return { x: (field.x / 100) * pageWidth, y: (field.y / 100) * pageHeight, width: (field.width / 100) * pageWidth };
}

export function fitCertificateText(font: WidthFont, text: string, configuredSize: number, maxWidth: number) {
  const minimum = configuredSize * 0.55;
  let size = configuredSize;
  while (size > minimum && font.widthOfTextAtSize(text, size) > maxWidth) size = Math.max(minimum, size - 0.5);
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return { lines: [text], size };

  const boundaries = [...text]
    .map((character, index) => character === ' ' ? index : -1)
    .filter((index) => index > 0);
  if (boundaries.length === 0) {
    boundaries.push(...Array.from({ length: Math.max(0, text.length - 1) }, (_, index) => index + 1));
  }

  let best = boundaries[0] ?? 1;
  let score = Number.POSITIVE_INFINITY;
  for (const boundary of boundaries) {
    const candidate = Math.max(
      font.widthOfTextAtSize(text.slice(0, boundary).trim(), size),
      font.widthOfTextAtSize(text.slice(boundary).trim(), size),
    );
    if (candidate < score) { score = candidate; best = boundary; }
  }

  const truncate = (line: string) => {
    if (font.widthOfTextAtSize(line, size) <= maxWidth) return line;
    const ellipsis = '…';
    let fitted = '';
    for (const character of line) {
      if (font.widthOfTextAtSize(`${fitted}${character}${ellipsis}`, size) > maxWidth) break;
      fitted += character;
    }
    return fitted ? `${fitted}${ellipsis}` : ellipsis;
  };

  return {
    lines: [truncate(text.slice(0, best).trim()), truncate(text.slice(best).trim())].filter(Boolean),
    size,
  };
}

function valueFor(field: CertificateTemplateField, data: CertificateDocumentData): string {
  const values: Record<CertificateTemplateField['key'], string> = {
    studentName: data.studentName, courseTitle: data.courseTitle,
    certificateNumber: data.certificateNumber,
    issuedAt: new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { dateStyle: 'long' }).format(data.issuedAt),
    verificationCode: data.verificationCode, verifyUrl: data.verifyUrl,
    mentorName: data.mentorName ?? '',
    partnerLine: certificatePartnershipLine(data.partners),
  };
  return sanitizeCertificateText(values[field.key]);
}

function colour(hex: string) {
  return rgb(Number.parseInt(hex.slice(1, 3), 16) / 255, Number.parseInt(hex.slice(3, 5), 16) / 255, Number.parseInt(hex.slice(5, 7), 16) / 255);
}

function drawField(page: PDFPage, font: PDFFont, field: CertificateTemplateField, data: CertificateDocumentData) {
  const raw = valueFor(field, data);
  if (!raw) return;
  const drawn = withFontFallback(shapeArabic(toLatinDigits(raw)));
  const box = percentageBox(field);
  const fitted = fitCertificateText(font, drawn, (field.fontSize / 100) * CERTIFICATE_HEIGHT, box.width);
  const lineHeight = font.heightAtSize(fitted.size, { descender: true }) * 1.12;
  const totalHeight = lineHeight * fitted.lines.length;
  const centerY = CERTIFICATE_HEIGHT - box.y;
  fitted.lines.forEach((line, index) => {
    const width = font.widthOfTextAtSize(line, fitted.size);
    const left = box.x - box.width / 2;
    const x = field.align === 'left' ? left : field.align === 'right' ? left + box.width - width : box.x - width / 2;
    const y = centerY + totalHeight / 2 - (index + 1) * lineHeight + (lineHeight - fitted.size) / 2;
    page.drawText(line, { x, y, size: fitted.size, font, color: colour(field.color) });
  });
}

export async function renderTemplateCertificatePdf(data: CertificateDocumentData, snapshot: CertificateTemplateSnapshot, fetchImage: (url: string) => Promise<Uint8Array>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadCertificateFontBytes(), { subset: true });
  const page = pdf.addPage([CERTIFICATE_WIDTH, CERTIFICATE_HEIGHT]);
  const bytes = await fetchImage(snapshot.backgroundUrl);
  const image = bytes[0] === 0x89 ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const scale = Math.max(CERTIFICATE_WIDTH / image.width, CERTIFICATE_HEIGHT / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, { x: (CERTIFICATE_WIDTH - width) / 2, y: (CERTIFICATE_HEIGHT - height) / 2, width, height });
  for (const field of snapshot.fields) drawField(page, font, field, data);
  if (data.status === 'REVOKED') {
    page.drawRectangle({ x: 0, y: CERTIFICATE_HEIGHT / 2 - 42, width: CERTIFICATE_WIDTH, height: 84, color: rgb(1, 0.9, 0.9), opacity: 0.92 });
    const warning = withFontFallback(shapeArabic('هذه الشهادة مسحوبة وغير سارية'));
    const size = 26;
    page.drawText(warning, { x: (CERTIFICATE_WIDTH - font.widthOfTextAtSize(warning, size)) / 2, y: CERTIFICATE_HEIGHT / 2 - 10, size, font, color: rgb(0.75, 0.08, 0.08) });
  }
  pdf.setTitle(`شهادة ${data.certificateNumber}`);
  return pdf.save();
}
