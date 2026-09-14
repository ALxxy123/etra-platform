import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * عقد تخطيط صفحة تفاصيل المعسكر على الشاشات الكبيرة.
 *
 * تُفحص قواعد CSS الخام لأن الانكسار الذي صلّحته كان بلا اختبار: إطار مفتوح
 * على ١٨٤٠px فوق نصّ محبوس، وثلاث نقاط انكسار متضاربة أظهرت زرَّي شراء في
 * شاشة واحدة. الحارس هنا يمنع عودتها.
 */

const cssFile = resolve(import.meta.dirname, "bootcamps.css");
const css = readFileSync(cssFile, "utf8");

function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `القاعدة ${selector} موجودة`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

describe("تخطيط صفحة التفاصيل", () => {
  it("الإطار مقيَّد أضيق من الإطار التحريري", () => {
    expect(rule(".bootcamp-detail__frame")).toContain(
      "min(var(--etra-public-max), 1320px)",
    );
  });

  it("نقطة انكسار واحدة: لا ١٠٨٠ ولا ٨٢٠ لتخطيط التفاصيل", () => {
    expect(css).not.toContain("1080px");
    expect(css).not.toContain("1081px");
    // ٨٢٠ بقيت لترويسة صفحة القائمة وحدها — بلا مُحدِّد من التفاصيل داخلها
    const at820 = css.match(/@media \(max-width: 820px\) \{[^}]*\}\s*\}/);
    expect(at820?.[0]).not.toContain(".bootcamp-detail");
  });

  it("بطاقة التسجيل تلصق من ١٠٢٤px وشريط الجوال تحتها — لا منطقة وسطى", () => {
    const wide = css.slice(css.indexOf("@media (min-width: 1024px)"));
    expect(wide).toContain("position: sticky");

    const narrow = css.slice(css.indexOf("@media (max-width: 1023px)"));
    expect(narrow).toContain(".bootcamp-detail__mobile-bar");
  });

  it("الحقائق بطاقة auto-fit لا جدول بحدود nth-child", () => {
    expect(rule(".bootcamp-detail__facts")).toContain(
      "repeat(auto-fit, minmax(200px, 1fr))",
    );
    expect(css).not.toContain(".bootcamp-detail__facts > div:nth-child");
  });

  it("السعر بتعريف واحد — كان مكرّراً متناقضاً فيسقط الثاني صامتاً", () => {
    expect(css.match(/\.bootcamp-detail__price \{/g)).toHaveLength(1);
  });

  it("الغلاف صورة قرار صغيرة مربعة لا لافتة تدفع العنوان أسفل الطية", () => {
    const cover = rule(".bootcamp-detail__cover");
    expect(cover).toContain("max-height: 280px");
    expect(cover).toContain("aspect-ratio: 1");
    expect(cover).toContain("object-fit: contain");
    expect(cover).not.toContain("filter:");
  });

  it("يجمع ملخص القرار والغلاف في بطاقة واحدة قبل المحتوى الطويل", () => {
    expect(rule(".bootcamp-detail__overview")).toContain(
      "grid-template-columns: minmax(0, 1fr) minmax(180px, 280px)",
    );
  });
});
