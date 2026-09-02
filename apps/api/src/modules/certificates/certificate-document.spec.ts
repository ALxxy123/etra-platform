import { describe, expect, it } from 'vitest';
import {
  CERTIFICATE_SUBJECT_WORD,
  renderCertificateHtml,
  type CertificateDocumentData,
} from './certificate-document';

const sample: CertificateDocumentData = {
  studentName: 'أحمد عبدالله الفنتوخ',
  courseTitle: 'معسكر الذكاء الاصطناعي',
  certificateNumber: 'ETRA-2026-AB12CD34',
  verificationCode: 'a1b2c3d4e5f60718',
  issuedAt: new Date('2026-09-01T12:00:00Z'),
  verifyUrl: 'https://etra.sa/verify/a1b2c3d4e5f60718',
  status: 'ISSUED',
};

describe('صياغة شهادة إترا', () => {
  it('إترا لا تشهد إلا بالمعسكر', () => {
    expect(CERTIFICATE_SUBJECT_WORD).toBe('معسكر');
  });

  it('مستند HTML يعرف المعسكر باسمه', () => {
    const html = renderCertificateHtml(sample);

    expect(html).toContain('شهادة إتمام معسكر');
    expect(html).toContain('قد أتمّ بنجاح متطلبات معسكر');
  });

  /*
   * سقط اختبار «مستند الدورة يبقى دورة» مع حذف الدورات: لا `courseKind` بعد
   * اليوم، والصياغة ثابتة. ما يحرسه الاختباران أعلاه هو أن الصياغة لا تُكتب
   * حرفياً في موضعين فيفترقا — وذاك ما زال قائماً.
   */
});
