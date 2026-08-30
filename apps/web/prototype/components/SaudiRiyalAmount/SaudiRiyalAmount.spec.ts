import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { formatArCurrencyText } from "../../lib/formatAr";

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
  expect(component).toContain("if (amount === 0)");
  expect(component).toContain("formatArNumber(amount");
  expect(component).toContain("saudi-riyal-amount__symbol");
  expect(component).toContain("maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`");
});

it("keeps halalas on financial amounts by default", () => {
  expect(component).toContain("fractionDigits = 2");
  expect(formatArCurrencyText(49.5, 2)).toContain("٤٩٫٥٠");
});
