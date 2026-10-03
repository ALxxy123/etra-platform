import { describe, expect, it } from "vitest";
import { shapeArabic, toLatinDigits } from "./arabic-text";
import { renderCertificatePdf, withFontFallback } from "./certificate-pdf";
import { PDFDocument } from "pdf-lib";

const sample = {
  studentName: "أحمد عبدالله الفنتوخ",
  courseTitle: "أساسيات تطوير الويب",
  certificateNumber: "ETRA-2026-AB12CD34",
  verificationCode: "a1b2c3d4e5f60718",
  issuedAt: new Date("2026-08-03T12:00:00Z"),
  verifyUrl: "https://etra.sa/api/certificates/verify/a1b2c3d4e5f60718",
  status: "ISSUED" as const,
};

describe("تشكيل العربية للرسم في PDF", () => {
  it("يستبدل الحروف بأشكالها السياقية", () => {
    const shaped = shapeArabic("علم");

    // بلا تشكيل تبقى المحارف الأساسية كما هي وتخرج مفكّكة في الملف
    expect(shaped).not.toBe("علم");
    // كل المحارف صارت من كتلة الأشكال العربية FE70–FEFF
    for (const char of shaped) {
      expect(char.codePointAt(0)).toBeGreaterThanOrEqual(0xfe70);
    }
  });

  it("يعكس ترتيب العربية ويُبقي اللاتينية بترتيبها", () => {
    const shaped = shapeArabic("دورة React");

    // «React» تبقى مقروءة داخل جملة عربية — هذا ما تفعله خوارزمية BiDi
    expect(shaped).toContain("React");
    expect(shaped).not.toContain("tcaeR");
  });

  it("يحوّل الأرقام العربية-الهندية إلى لاتينية", () => {
    expect(toLatinDigits("رقم ٢٠٢٦")).toBe("رقم 2026");
  });
});

describe("renderCertificatePdf", () => {
  it("preserves the supplied 4:3 artwork without cropping and embeds the verification graphic", async () => {
    const bytes = await renderCertificatePdf(sample);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPages()[0]!;
    expect(page.getWidth() / page.getHeight()).toBeCloseTo(4 / 3, 3);
    expect(Buffer.from(bytes).toString("latin1")).toContain("/Subtype /Image");
  });
  it("ينتج ملف PDF صالحاً بخطّ مضمّن", async () => {
    const bytes = await renderCertificatePdf(sample);

    // ترويسة PDF القياسية
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    // Inspect decompressed dictionaries: PDF object streams hide font descriptors.
    const doc = await PDFDocument.load(bytes);
    const objects = doc.context
      .enumerateIndirectObjects()
      .map(([, object]) => String(object));
    expect(
      objects.some((object) => object.includes("/Subtype /CIDFontType2")),
    ).toBe(true);
    expect(objects.some((object) => object.includes("/FontFile2"))).toBe(true);
  });

  it("لا يرسم أي محرف بلا رسم في الخطّ", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const fontkit = (await import("@pdf-lib/fontkit")).default;

    const font = fontkit.create(
      readFileSync(
        resolve(
          process.cwd(),
          "apps/api/assets/fonts/NotoSansArabic-Regular.ttf",
        ),
      ),
    );

    // خطّ إترا تنقصه أشكال مثل الألف المنفصلة (U+FE8D)، ومحرف بلا رسم يُطبع
    // مربّعاً فارغاً في الشهادة. `withFontFallback` يعيده لحرفه الأساسي —
    // وهذا الاختبار يحرس ذلك عند أي تغيير للخط أو لمنطق التشكيل.
    const drawn = withFontFallback(
      shapeArabic(`${sample.studentName} ${sample.courseTitle} أ ا و`),
    );

    for (const char of drawn) {
      const glyph = font.glyphForCodePoint(char.codePointAt(0)!);
      expect(glyph?.id, `لا رسم للمحرف ${char}`).toBeGreaterThan(0);
    }
  });

  it("يُخرج ملفاً مختلفاً للشهادة المسحوبة", async () => {
    const issued = await renderCertificatePdf(sample);
    const revoked = await renderCertificatePdf({
      ...sample,
      status: "REVOKED",
    });

    // النسخة المحفوظة لدى الطالب يجب أن تُظهر السحب، لا صفحة التحقق وحدها
    expect(revoked.byteLength).not.toBe(issued.byteLength);
  });

  /*
   * سقط اختبار «معسكر لا دورة» مع حذف الدورات: كان يقارن حجم ملفّين بصياغتين،
   * ولم تبقَ إلا صياغة واحدة. تغطية الصياغة نفسها في
   * `certificate-document.spec.ts` حيث تُقرأ نصّاً لا بايتات.
   */
});

describe("renderCertificatePdf — الشركاء", () => {
  // PNG صالح ١×١ — يكفي لإثبات التضمين دون ملف على القرص.
  const PNG_1PX = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  const partnered = {
    ...sample,
    partners: [
      {
        name: "جامعة الملك سعود",
        type: "PARTNERSHIP" as const,
        logoUrl: "https://files.etra.sa/a.png",
      },
      {
        name: "بنك",
        type: "SPONSORSHIP" as const,
        logoUrl: "https://files.etra.sa/b.png",
      },
    ],
  };

  it("شهادة بالشراكة تختلف عن شهادة بلا شريك", async () => {
    const plain = await renderCertificatePdf(sample);
    const withPartners = await renderCertificatePdf(partnered);

    expect(withPartners.byteLength).not.toBe(plain.byteLength);
  });

  it("يضمّن الشعار حين يُجلب", async () => {
    const bytes = await renderCertificatePdf(partnered, async () => PNG_1PX);

    expect(Buffer.from(bytes).toString("latin1")).toContain("/Subtype /Image");
  });

  it("فشل جلب الشعار أو صيغة غير مدعومة لا يُسقط الشهادة", async () => {
    const failing = await renderCertificatePdf(partnered, async (url) => {
      if (url.endsWith("a.png")) throw new Error("network");
      return new Uint8Array([0x52, 0x49, 0x46, 0x46]); // WEBP/RIFF
    });

    expect(Buffer.from(failing.subarray(0, 5)).toString()).toBe("%PDF-");
    // The original artwork is always present; failed optional logos add no images.
    expect(
      Buffer.from(failing)
        .toString("latin1")
        .match(/\/Subtype \/Image/g),
    ).toHaveLength(1);
  });
});
