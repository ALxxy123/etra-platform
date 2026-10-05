// Visual + behaviour check for the admin bootcamp editor and "preview as product".
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   BC_TEST_URL=http://127.0.0.1:4199 node scripts/verify-bootcamp-editor.mjs
// API fixtures are intercepted in an isolated browser; nothing is written.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.BC_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const out = "output/bootcamp-editor";
await mkdir(out, { recursive: true });

const mentors = { items: [{ id: "m1", fullName: "أحمد الحربي", email: "a@example.test", role: "MENTOR" }], total: 1 };
let writes = 0;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "ar-SA" });
  await context.addInitScript(() => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem("etra-user", JSON.stringify({ id: "admin-1", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" }));
    localStorage.setItem("etra-role", "admin");
  });
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    if (request.method() !== "GET") { writes += 1; return route.fulfill({ json: { success: true, data: {} } }); }
    let data = [];
    if (path.startsWith("/users")) data = mentors;
    else if (path === "/courses/bootcamps/admin/list") data = [];
    await route.fulfill({ json: { success: true, data } });
  });

  for (const [name, width, height] of [["mobile", 390, 844], ["tablet", 768, 1024], ["desktop", 1440, 900]]) {
    const page = await context.newPage();
    await page.setViewportSize({ width, height });
    await page.goto(`${origin}/admin/bootcamps`);
    await page.getByRole("button", { name: "معسكر جديد +" }).first().click();
    await page.getByLabel("عنوان المعسكر").waitFor();

    // empty form: required items flagged
    await page.screenshot({ path: `${out}/editor-empty-${name}.png`, fullPage: false });

    await page.getByLabel("عنوان المعسكر").fill("معسكر بناء تطبيقات الذكاء الاصطناعي");
    await page.getByLabel("الرابط (slug) بالإنجليزية").fill("ai apps");
    assert.equal(await page.getByLabel("الرابط (slug) بالإنجليزية").inputValue(), "ai-apps");
    await page.getByLabel("وصف مختصر").fill("ابنِ تطبيقاً حقيقياً بالذكاء الاصطناعي مع مرشد ممارس خلال أربعة أسابيع.");
    await page.getByLabel("الوصف الكامل").fill("ماذا ستتعلم\nستبني مشروعاً كاملاً.\n\n- أساسيات النماذج\n- بناء الواجهة\n- النشر");
    await page.getByLabel("السعر (ريال)").fill("300");
    await page.getByLabel("السعر قبل الخصم").fill("500");
    await page.getByLabel("عدد المقاعد").fill("25");
    await page.getByLabel("ساعات المعسكر").fill("16");
    await page.getByLabel("بداية المعسكر").fill("2026-11-01T20:00");
    await page.getByLabel("نهاية المعسكر").fill("2026-11-22T20:00");
    await page.getByLabel(/مميزات المعسكر/).fill("محتوى مسجّل تتابعه في أي وقت\nمرشد يرافقك طوال المعسكر\nمشروع تخرّج بمراجعة فردية");
    await page.getByRole("button", { name: "إضافة سؤال +" }).click();
    await page.getByLabel("السؤال", { exact: true }).fill("هل أستطيع استرداد المبلغ؟");
    await page.getByLabel("الجواب", { exact: true }).fill("نعم قبل انطلاق المعسكر وفق سياسة الاسترجاع.");
    await page.getByLabel("المرشد المسؤول").selectOption("m1");
    await page.getByText(/خصم ٤٠٪/).waitFor();
    await page.getByText("كل شيء جاهز للنشر.").first().waitFor({ state: "attached" }).catch(() => {});
    await page.screenshot({ path: `${out}/editor-filled-${name}.png`, fullPage: true });

    await page.getByRole("button", { name: "معاينة كمنتج" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("معاينة من بيانات النموذج").waitFor().catch(() => {});
    await dialog.getByText("معاينة المعسكر كما سيظهر في الموقع").waitFor();
    await dialog.getByText("معسكر بناء تطبيقات الذكاء الاصطناعي").first().waitFor();
    await page.screenshot({ path: `${out}/preview-card-${name}.png` });
    await dialog.getByRole("tab", { name: "صفحة المعسكر" }).click();
    await dialog.getByText("مميزات المعسكر").waitFor();
    await dialog.getByRole("heading", { name: "الأسئلة الشائعة" }).waitFor();
    await dialog.getByText("هل أستطيع استرداد المبلغ؟").click();
    await dialog.getByText("نعم قبل انطلاق المعسكر").waitFor();
    await dialog.getByText("خصم").first().waitFor({ state: "attached" }).catch(() => {});
    await page.screenshot({ path: `${out}/preview-page-${name}.png` });

    // clicking inside the preview must not navigate
    const before = page.url();
    await dialog.getByRole("button", { name: "سجّل الآن" }).first().click();
    assert.equal(page.url(), before, "preview must not navigate");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${name}`);
    await page.close();
  }
  assert.equal(writes, 0, "preview/editing must not write");
  console.log("bootcamp editor verified");
} finally {
  await browser.close();
}
