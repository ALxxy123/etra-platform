import { describe, expect, it } from 'vitest';
import {
  CERTIFICATE_SUBJECT_WORD,
  certificateIssuerLine,
  certificatePartnershipLine,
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

describe('شهادة معسكر بالشراكة', () => {
  const partnered: CertificateDocumentData = {
    ...sample,
    partners: [
      { name: 'جامعة أ', type: 'PARTNERSHIP', logoUrl: 'https://files.etra.sa/partner-logos/a.png' },
      { name: 'بنك <ب>', type: 'SPONSORSHIP', logoUrl: 'javascript:alert(1)' },
    ],
  };

  it('سطر الجهة المُصدِرة يجمع إترا والشركاء', () => {
    expect(certificateIssuerLine(partnered.partners)).toBe('منصة إترا التعليمية × جامعة أ وبنك <ب>');
    expect(certificateIssuerLine(null)).toBe('منصة إترا التعليمية');
  });

  it('صياغة كل نوع كما هو — الراعي ليس شريكاً', () => {
    expect(certificatePartnershipLine(partnered.partners)).toBe('بالشراكة مع جامعة أ · برعاية بنك <ب>');
    expect(certificatePartnershipLine([])).toBe('');
  });

  it('المستند يعرض الشراكة ويهرب الأسماء ولا يقبل شعاراً بغير https', () => {
    const html = renderCertificateHtml(partnered);

    expect(html).toContain('بالشراكة مع جامعة أ · برعاية بنك &lt;ب&gt;');
    expect(html).not.toContain('<ب>');
    expect(html).toContain('src="https://files.etra.sa/partner-logos/a.png"');
    expect(html).not.toContain('javascript:');
  });

  it('شهادة بلا شركاء لا تُظهر سطر شراكة', () => {
    expect(renderCertificateHtml(sample)).not.toContain('class="partnership"');
  });
});
