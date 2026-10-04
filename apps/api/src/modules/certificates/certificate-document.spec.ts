import { describe, expect, it } from "vitest";
import { sourceHash } from "../../config/security-headers";
import {
  CERTIFICATE_SUBJECT_WORD,
  certificateCompletionText,
  certificateDocumentCsp,
  certificateIssuerLine,
  certificatePartnershipLine,
  renderCertificateHtml,
  type CertificateDocumentData,
} from "./certificate-document";

const sample: CertificateDocumentData = {
  studentName: "أحمد عبدالله الفنتوخ",
  courseTitle: "معسكر الذكاء الاصطناعي",
  certificateNumber: "ETRA-2026-AB12CD34",
  verificationCode: "a1b2c3d4e5f60718",
  issuedAt: new Date("2026-09-01T12:00:00Z"),
  verifyUrl: "https://etra.sa/verify/a1b2c3d4e5f60718",
  status: "ISSUED",
};

describe("صياغة شهادة إترا", () => {
  it("combines verified hours into the professional paragraph without inventing missing hours", () => {
    expect(certificateCompletionText(sample)).toBe(
      "بعد استيفاء المتطلبات التدريبية وإكمال الأنشطة والتطبيقات المقررة.",
    );
    expect(
      certificateCompletionText({ ...sample, trainingHours: 25 }),
    ).toContain("، بإجمالي 25 ساعة تدريبية.");
    expect(
      certificateCompletionText({ ...sample, trainingHours: 0 }),
    ).not.toContain("ساعة");
    expect(
      certificateCompletionText({ ...sample, trainingHours: NaN }),
    ).not.toContain("NaN");
  });

  it("uses the supplied completion design, centered fields and an encoded verification QR", () => {
    const html = renderCertificateHtml({
      ...sample,
      trainingHours: 25,
      startsAt: new Date("2026-08-01"),
      endsAt: new Date("2026-08-20"),
    });
    expect(html).toContain("data:image/jpeg;base64,");
    expect(html).toContain('class="certificate-name"');
    expect(html).toContain('class="certificate-course"');
    expect(html).toContain("data:image/svg+xml;base64,");
    expect(html).toContain("25 ساعة تدريبية");
    expect(html).toContain("أغسطس");
  });

  it("only claims a successful final project when its reviewed outcome is known", () => {
    expect(renderCertificateHtml(sample)).not.toContain(
      "واجتاز المشروع النهائي بنجاح",
    );
    expect(
      renderCertificateHtml({ ...sample, projectCompleted: true }),
    ).toContain("واجتاز المشروع النهائي بنجاح");
  });

  it("fits long student and camp names in bounded multiline areas and safely escapes markup", () => {
    const html = renderCertificateHtml({
      ...sample,
      studentName: "<script>أحمد</script>",
      courseTitle: "تطوير التطبيقات ".repeat(12),
    });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("overflow-wrap:anywhere");
  });
  it("إترا لا تشهد إلا بالمعسكر", () => {
    expect(CERTIFICATE_SUBJECT_WORD).toBe("معسكر");
  });

  it("مستند HTML يعرف المعسكر باسمه", () => {
    const html = renderCertificateHtml(sample);

    expect(html).toContain("شهادة إتمام معسكر");
    expect(html).toContain("قد أتمّ بنجاح متطلبات معسكر");
  });

  /*
   * سقط اختبار «مستند الدورة يبقى دورة» مع حذف الدورات: لا `courseKind` بعد
   * اليوم، والصياغة ثابتة. ما يحرسه الاختباران أعلاه هو أن الصياغة لا تُكتب
   * حرفياً في موضعين فيفترقا — وذاك ما زال قائماً.
   */
});

describe("شهادة معسكر بالشراكة", () => {
  const partnered: CertificateDocumentData = {
    ...sample,
    partners: [
      {
        name: "جامعة أ",
        type: "PARTNERSHIP",
        logoUrl: "https://files.etra.sa/partner-logos/a.png",
      },
      { name: "بنك <ب>", type: "SPONSORSHIP", logoUrl: "javascript:alert(1)" },
    ],
  };

  it("سطر الجهة المُصدِرة يجمع إترا والشركاء", () => {
    expect(certificateIssuerLine(partnered.partners)).toBe(
      "منصة إترا التعليمية × جامعة أ وبنك <ب>",
    );
    expect(certificateIssuerLine(null)).toBe("منصة إترا التعليمية");
  });

  it("صياغة كل نوع كما هو — الراعي ليس شريكاً", () => {
    expect(certificatePartnershipLine(partnered.partners)).toBe(
      "بالشراكة مع جامعة أ · برعاية بنك <ب>",
    );
    expect(certificatePartnershipLine([])).toBe("");
  });

  it("المستند يعرض الشراكة ويهرب الأسماء ولا يقبل شعاراً بغير https", () => {
    const html = renderCertificateHtml(partnered);

    expect(html).toContain("بالشراكة مع جامعة أ · برعاية بنك &lt;ب&gt;");
    expect(html).not.toContain("<ب>");
    expect(html).toContain('src="https://files.etra.sa/partner-logos/a.png"');
    expect(html).not.toContain("javascript:");
  });

  it("شهادة بلا شركاء لا تُظهر سطر شراكة", () => {
    expect(renderCertificateHtml(sample)).not.toContain('class="partnership"');
  });
});

/**
 * ⚠️ صفحة الشهادة كانت تُخدم بسياسة الـAPI (`style-src 'self'` و
 * `script-src-attr 'none'`) فتُحجب أنماطها الداخلية وزرّ الطباعة. سياستها
 * الخاصة تسمح بهما **بالهاش** — بلا `unsafe-inline` ولا مصادر مفتوحة.
 */
describe("certificateDocumentCsp", () => {
  const html = renderCertificateHtml({
    certificateNumber: "ETRA-1",
    verificationCode: "abc",
    verifyUrl: "https://etra.sa/verify/abc",
    studentName: "طالب",
    courseTitle: "معسكر",
    issuedAt: new Date("2026-09-01"),
    status: "ISSUED",
  } as never);
  const csp = certificateDocumentCsp(html, ["https://files.etra.sa"]);

  it("يسمح بالأنماط وزرّ الطباعة بهاشاتها وحدها", () => {
    expect(csp).toContain(
      `style-src ${sourceHash(html.match(/<style>([\s\S]*?)<\/style>/)![1]!)}`,
    );
    expect(csp).toContain(
      `script-src-attr 'unsafe-hashes' ${sourceHash("window.print()")}`,
    );
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("لا مصادر فضفاضة ولا unsafe-inline", () => {
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toMatch(/\shttps:(\s|;|$)/);
    expect(csp).not.toContain("*");
    expect(csp).toContain("img-src 'self' data: https://files.etra.sa");
  });
});
