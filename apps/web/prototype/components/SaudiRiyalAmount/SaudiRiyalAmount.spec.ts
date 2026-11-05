import { readdirSync, readFileSync } from "node:fs";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { formatArCurrencyText } from "../../lib/formatAr";
import { SaudiRiyalAmount } from "./SaudiRiyalAmount";

;(globalThis as typeof globalThis & { React: typeof React }).React = React;

const component = readFileSync(
  new URL("./SaudiRiyalAmount.tsx", import.meta.url),
  "utf8",
);

it("uses the local official asset and preserves text for assistive technology", () => {
  expect(component).toMatch(/["']\/saudi-riyal-symbol\.svg["']/);
  expect(component).toContain("formatArCurrencyText(amount, fractionDigits)");
  expect(component).toContain('className="visually-hidden"');
  expect(component).toContain('aria-hidden="true"');
});

it("renders a number, official mark, and free state through explicit branches", () => {
  expect(component).toContain("if (amount === 0 && freeLabel)");
  expect(component).toContain("formatArNumber(amount");
  expect(component).toContain("saudi-riyal-amount__symbol");
  expect(component).toContain("maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`");
});

it("keeps halalas on financial amounts by default", () => {
  expect(component).toContain("fractionDigits = 2");
  expect(formatArCurrencyText(49.5, 2)).toContain("٤٩٫٥٠");
});

it("uses western digits visually for the struck old price", () => {
  const markup = renderToStaticMarkup(
    createElement(SaudiRiyalAmount, {
      amount: 249,
      fractionDigits: 0,
      struck: true,
    }),
  );

  expect(markup).toContain(">249<");
  expect(markup).not.toContain(">٢٤٩<");
  expect(markup).toContain("السعر قبل الخصم ٢٤٩ ريال سعودي");
});

it("retains exact integer halalas beyond Number precision using the official symbol", () => {
  const markup = renderToStaticMarkup(createElement(SaudiRiyalAmount, { amountMinor: '900719925474099301' }));
  const exact = new Intl.NumberFormat('ar-SA', { numberingSystem: 'latn' }).format(9007199254740993n) + '.01';
  expect(markup).toContain(exact);
  expect(markup).toContain('ريال سعودي');
  expect(markup).toContain('saudi-riyal-amount__symbol');
  expect(markup).not.toContain('مجاناً');
});

/**
 * «مجاناً» وصف سعر، والصفر في تقرير مالي رقم.
 *
 * كان المكوّن يعرض «مجاناً» لكل صفر، فكانت لوحة الأدمن تقول «إيراد اليوم:
 * مجاناً» و«حصة المرشد: مجاناً» — وهي جملة بلا معنى: الصفر هناك يعني «لم
 * يُبَع شيء» لا «بلا مقابل». فصار الرقم هو الأصل، و«مجاناً» اختياراً صريحاً.
 */
it("لا يعرض «مجاناً» إلا حين يُطلب صراحةً", () => {
  expect(component).toContain("freeLabel = false");
  expect(component).toContain("if (amount === 0 && freeLabel)");
});

it("أسعار المنتجات وحدها تطلب «مجاناً» — لا أي مبلغ في لوحة الأدمن", () => {
  /*
   * سقطت `storePublicPages.tsx` من القائمة: صفحة المتجر لم تعد تعرض سعراً
   * بنفسها بعد حذف الدورات — البطاقة تعرضه، والشراء انتقل كلّه إلى صفحة
   * المعسكر. والسطحان الباقيان هما كل ما يطبع سعر منتج اليوم.
   */
  const priceSurfaces = [
    "../CourseCard/CourseCard.tsx",
    "../../pages/bootcampScreens.tsx",
  ];
  for (const path of priceSurfaces) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    /*
     * المطلوب أن يظهر «مجاناً» للسعر صفراً، لا أن تُستعمل خاصّية بعينها.
     * وصفحة المعسكر تعرضه من فرع صريح في `bootcampPricing` بدل الخاصّية،
     * لأنها تميّز الصفر عن **السعر غير المضبوط** — والخاصّية وحدها تخلط
     * بينهما فتعلن «مجاناً» عن معسكر لم يُسعَّر بعد.
     */
    expect(source, path).toMatch(/freeLabel|مجاناً/);
  }

  // لوحة الأدمن تعرض مبالغ لا أسعاراً: إيرادات وحصصاً ومعاملات.
  const adminSurfaces = [
    ...readdirSync(new URL("../../pages/admin/", import.meta.url))
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `../../pages/admin/${name}`),
    "../../pages/adminCoupons.tsx",
  ];
  for (const path of adminSurfaces) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    expect(source, path).not.toContain("freeLabel");
  }
});

it("shows halalas on a whole-riyal price slot instead of rounding the price up", () => {
  const markup = renderToStaticMarkup(createElement(SaudiRiyalAmount, { amount: 299.5, fractionDigits: 0 }));
  expect(markup).toContain("٢٩٩٫٥٠");
  expect(markup).not.toContain("٣٠٠");
  const whole = renderToStaticMarkup(createElement(SaudiRiyalAmount, { amount: 300, fractionDigits: 0 }));
  expect(whole).toContain("٣٠٠<");
  expect(whole).not.toContain("٣٠٠٫٠٠");
});
