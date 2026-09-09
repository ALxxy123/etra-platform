import { BadRequestException } from "@nestjs/common";
import { PDFDocument } from "pdf-lib";

export const MENTOR_CV_MAX_BYTES = 2 * 1024 * 1024;
export type MentorCvFile = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
};
export async function validateMentorCv(file?: MentorCvFile) {
  if (
    !file ||
    !file.buffer.length ||
    file.buffer.length > MENTOR_CV_MAX_BYTES
  ) {
    throw new BadRequestException(
      "أرفق سيرة ذاتية PDF بحجم لا يتجاوز ٢ ميغابايت",
    );
  }
  if (
    file.mimetype !== "application/pdf" ||
    !file.originalname.toLowerCase().endsWith(".pdf") ||
    file.buffer.subarray(0, 5).toString() !== "%PDF-"
  ) {
    throw new BadRequestException("السيرة الذاتية يجب أن تكون ملف PDF صالحاً");
  }
  try {
    const doc = await PDFDocument.load(file.buffer, { updateMetadata: false });
    if (doc.getPageCount() < 1 || doc.getPageCount() > 30)
      throw new Error("pages");
  } catch {
    throw new BadRequestException(
      "تعذّر قراءة PDF — أرفق ملفاً غير محمي بكلمة مرور من ١ إلى ٣٠ صفحة",
    );
  }
  return { name: "CV.pdf", data: new Uint8Array(file.buffer) };
}
