import { describe, expect, it } from 'vitest';
import {
  certificateSubjectWord,
  renderCertificateHtml,
  type CertificateDocumentData,
} from './certificate-document';

const sample: CertificateDocumentData = {
  studentName: 'أحمد عبدالله الفنتوخ',
  courseTitle: 'معسكر الذكاء الاصطناعي',
  courseKind: 'BOOTCAMP',
  certificateNumber: 'ETRA-2026-AB12CD34',
  verificationCode: 'a1b2c3d4e5f60718',
  issuedAt: new Date('2026-09-01T12:00:00Z'),
  verifyUrl: 'https://etra.sa/verify/a1b2c3d4e5f60718',
  status: 'ISSUED',
};

describe('صياغة شهادة إترا', () => {
  it('«معسكر» لمعسكرات إترا و«دورة» لبقية المحتوى', () => {
    expect(certificateSubjectWord('BOOTCAMP')).toBe('معسكر');
    expect(certificateSubjectWord('COURSE')).toBe('دورة');
  });

  it('مستند HTML يعرف المعسكر باسمه', () => {
    const html = renderCertificateHtml(sample);

    expect(html).toContain('شهادة إتمام معسكر');
    expect(html).toContain('قد أتمّ بنجاح متطلبات معسكر');
    expect(html).not.toContain('متطلبات دورة');
  });

  it('مستند الدورة يبقى «دورة» لا يقلب كل شيء معسكراً', () => {
    const html = renderCertificateHtml({
      ...sample,
      courseKind: 'COURSE',
      courseTitle: 'أساسيات تطوير الويب',
    });

    expect(html).toContain('شهادة إتمام دورة');
    expect(html).not.toContain('متطلبات معسكر');
  });
});
