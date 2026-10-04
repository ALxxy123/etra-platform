import { BadRequestException } from '@nestjs/common';
import { PDFDocument, PDFName } from 'pdf-lib';

export const MAX_CERTIFICATE_PDF_BYTES = 5 * 1024 * 1024;

export async function sanitizeAttachedCertificate(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  if (
    !bytes.length ||
    bytes.length > MAX_CERTIFICATE_PDF_BYTES ||
    Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-'
  ) {
    throw new BadRequestException('أرفق ملف PDF صالحًا لا يتجاوز 5 ميجابايت');
  }
  try {
    const original = await PDFDocument.load(bytes, {
      throwOnInvalidObject: true,
    });
    if (original.isEncrypted || original.getPageCount() !== 1)
      throw new Error('expected one unencrypted page');
    // A fresh catalog excludes embedded files, JavaScript names, forms and document actions.
    const sanitized = await PDFDocument.create();
    const [page] = await sanitized.copyPages(original, [0]);
    if (!page) throw new Error('missing page');
    for (const key of ['Annots', 'AA', 'A', 'OpenAction', 'PresSteps'])
      page.node.delete(PDFName.of(key));
    sanitized.addPage(page);
    const result = await sanitized.save();
    if (result.length > MAX_CERTIFICATE_PDF_BYTES)
      throw new Error('sanitized PDF is too large');
    return result;
  } catch {
    throw new BadRequestException(
      'الشهادة يجب أن تكون ملف PDF سليمًا من صفحة واحدة وغير محمي بكلمة مرور',
    );
  }
}
