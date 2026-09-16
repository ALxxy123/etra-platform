import { BadRequestException } from '@nestjs/common';

/**
 * وثيقة إثبات الطالب — تُقرأ من محتواها لا من ادّعاء المتصفح.
 *
 * الملف يُحفظ في القاعدة ويُسلَّم للأدمن بالنوع المستنتج هنا، فنوعٌ يكتبه
 * العميل (`text/html` باسم صورة) لا يصل إلى متصفح الأدمن أبداً.
 */
export const STUDENT_PROOF_MAX_BYTES = 8 * 1024 * 1024;

export type StudentProofUpload = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
};

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length &&
  bytes.every((byte, index) => buffer[offset + index] === byte);

const ascii = (text: string) => [...Buffer.from(text, 'ascii')];

function sniff(buffer: Buffer): string | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(buffer, ascii('RIFF')) && startsWith(buffer, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(buffer, ascii('%PDF-'))) return 'application/pdf';
  return null;
}

export function validateStudentProof(
  file: StudentProofUpload | undefined,
): { contentType: string; data: Uint8Array<ArrayBuffer> } {
  if (!file || file.buffer.length === 0) {
    throw new BadRequestException('أرفق صورة البطاقة الجامعية أو وثيقة PDF');
  }
  if (file.buffer.length > STUDENT_PROOF_MAX_BYTES) {
    throw new BadRequestException('حجم الملف يجب ألا يتجاوز 8 ميغابايت');
  }
  const contentType = sniff(file.buffer);
  if (!contentType) {
    throw new BadRequestException('الصيغ المقبولة: JPG أو PNG أو WEBP أو PDF');
  }
  return { contentType, data: Uint8Array.from(file.buffer) };
}
