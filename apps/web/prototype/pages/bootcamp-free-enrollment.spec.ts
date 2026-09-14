import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * المعسكر المجاني — **مسار تسجيل لا مسار دفع**.
 *
 * كان زرّ «سجّل الآن» في صفحة المعسكر ينادي `/payments/course` مهما كان
 * السعر. والباكند يرفض المجاني صراحةً (`pricing.service.ts`:
 * «هذه الدورة مجانية — سجّل مباشرة»)، فتلتقط الواجهة الرفض وتعرضه في
 * `role="alert"` أحمر تحت الزرّ: الطالب يضغط ليسجّل في معسكر مجاني فيُقال
 * له إنّه مجاني — ولا يُسجَّل، ولا يُذكر له ماذا يفعل.
 *
 * المجاني الآن يمرّ على `/enrollments` مباشرةً كما في المتجر تماماً.
 */

const screen = readFileSync(
  resolve(import.meta.dirname, "bootcampScreens.tsx"),
  "utf8",
);

describe("تسجيل المعسكر المجاني", () => {
  it("يسلك `/enrollments` لا بوابة الدفع", () => {
    expect(screen).toContain('"/enrollments"');
  });

  it("يفرّع على المجانية قبل نداء `/payments/course`", () => {
    const pay = screen.indexOf('"/payments/course"');
    expect(pay).toBeGreaterThan(-1);
    // التفريعة والخروج المبكّر كلاهما فوق نداء الدفع في `buyNow`.
    expect(screen.slice(0, pay)).toContain('"/enrollments"');
  });

  it("يعامل ٤٠٩ وصولاً قائماً لا فشلاً", () => {
    expect(screen).toContain("409");
  });

  it("يسوق المسجَّل إلى صفحة المعسكر الذي أصبح متاحاً له", () => {
    expect(screen).toContain("`/student/bootcamps/${course.id}`");
  });

  it("الزرّ يقول «سجّل مجاناً» فلا يُنتظر تحويل لدفع لن يقع", () => {
    expect(screen).toContain("سجّل مجاناً");
  });
});

describe("سياسة الاسترجاع في بطاقة المعسكر", () => {
  it("يفصل مدة وصول المسجّل عن مدة وصول المعسكر المباشر", () => {
    expect(screen).toContain("شهران تقويميان من تفعيل تسجيلك.");
    expect(screen).toContain(
      "شهران تقويميان من بدء المعسكر أو تفعيل تسجيلك، أيهما أحدث.",
    );
  });

  it("لا جملة قاطعة تنفي الاسترداد — السياسة المنشورة هي المرجع", () => {
    expect(screen).not.toContain("لا استرداد بعد الانطلاق");
  });

  it("تُحيل إلى صفحة السياسة بدل أن تنوب عنها", () => {
    expect(screen).toContain("/refund-policy");
  });

  it("المجاني لا يعرض شرط استرداد لمبلغ لم يُدفع", () => {
    expect(screen).toContain('pricing.kind === "free" ? null : (');
  });
});
