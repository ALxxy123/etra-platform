import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// شاشات الأدمن المقسومة حسب الميزة (كانت `adminScreens.tsx` واحداً) — تُقرأ
// كلها من المجلّد، فشاشة تُضاف إليه تدخل الفحص بلا تعديل هنا.
const splitAdminScreens = readdirSync(new URL("./admin/", import.meta.url))
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => `admin/${name}`);

const files = [
  ...splitAdminScreens,
  "adminOperations.tsx",
  "adminMentorRequests.tsx",
  "adminCoupons.tsx",
  "adminCommunity.tsx",
  "adminCategories.tsx",
  "adminBootcamps.tsx",
];
const source = files
  .map((name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8"))
  .join("\n");

describe("admin dashboard data integrity", () => {
  it("does not use the lossy hook or placeholder identity pages", () => {
    expect(source).not.toContain("useBackendData(");
    expect(source).not.toMatch(/طالب #\$\{|مرشد #\$\{|سفير #\$\{/);
  });

  it("does not offer subscription reporting as a current product", () => {
    expect(source).not.toContain("/reports/admin/subscriptions");
    expect(source).not.toContain("خطط الاشتراك");
  });

  it("uses the professional device uploader instead of image URL inputs", () => {
    expect(source).toContain("<ProductImageUploader");
    expect(source).not.toContain('label="رابط صورة الغلاف"');
    expect(source).not.toContain('placeholder="https://…"');
  });
});
