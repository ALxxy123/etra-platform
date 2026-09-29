// Visual + behaviour check for the announcement studio (v1.20.0).
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   STUDIO_TEST_URL=http://127.0.0.1:4199 node scripts/verify-announcement-studio.mjs
// API fixtures are intercepted in an isolated browser; no real accounts, writes or emails.
// The preview iframe is fed the real template output (output/announcement-studio/preview.html).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.STUDIO_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const previewFile = "output/announcement-studio/preview.html";
assert.ok(existsSync(previewFile), `Render ${previewFile} first`);
const previewHtml = readFileSync(previewFile, "utf8");
const out = "output/announcement-studio";
await mkdir(out, { recursive: true });

const now = Date.now();
const iso = (offset) => new Date(now + offset).toISOString();
const img = (name) => `https://etra.sa/editorial/${name}`;
const base = {
  audience: "ALL",
  expiresAt: null,
  lastTestSentAt: null,
  notifyInApp: true,
  sendEmail: true,
  ctaLabel: null,
  ctaUrl: null,
  emailSubject: null,
  preheader: null,
  personalize: true,
  featuredCourseId: null,
  excludeEnrolled: true,
  notifiedCount: 0,
  emailQueuedCount: 0,
  emailedCount: 0,
  emailFailedCount: 0,
  pendingDeliveries: 0,
  featuredCourse: null,
  createdBy: { fullName: "أدمن التجربة" },
};
const rows = [
  {
    ...base,
    id: "a1",
    title: "التسجيل مفتوح: معسكر الأمن السيبراني",
    body: "ستة أسابيع مباشرة.\n\n- جلسات أسبوعية\n- مشاريع عملية",
    isPublished: false,
    publishedAt: null,
    scheduledAt: null,
    updatedAt: iso(-60_000),
    imageUrls: [img("etra-workshop-hero.webp"), img("etra-security-fallback.webp")],
    ctaLabel: "احجز مقعدك",
    ctaUrl: "/bootcamps/cyber",
    featuredCourseId: "c1",
    featuredCourse: { id: "c1", title: "معسكر الأمن السيبراني", slug: "cyber" },
    state: "DRAFT",
  },
  {
    ...base,
    id: "a2",
    title: "خصم نهاية الأسبوع على معسكر تحليل البيانات",
    body: "خصم ٣٠٪ حتى الأحد.",
    isPublished: false,
    publishedAt: null,
    scheduledAt: iso(2 * 86_400_000),
    updatedAt: iso(-3_600_000),
    imageUrls: [img("etra-data-fallback.webp")],
    notifyInApp: false,
    state: "SCHEDULED",
  },
  {
    ...base,
    id: "a3",
    title: "إطلاق مسار تطوير الواجهات",
    body: "مسار جديد متاح الآن.",
    isPublished: true,
    publishedAt: iso(-20 * 60_000),
    scheduledAt: null,
    updatedAt: iso(-20 * 60_000),
    imageUrls: [img("etra-interface-fallback.webp")],
    notifiedCount: 1204,
    emailQueuedCount: 980,
    emailedCount: 540,
    pendingDeliveries: 440,
    state: "SENDING",
  },
  {
    ...base,
    id: "a4",
    title: "صيانة مجدولة للمنصة ليلة الخميس",
    body: "توقّف قصير.",
    isPublished: true,
    publishedAt: iso(-5 * 86_400_000),
    scheduledAt: null,
    updatedAt: iso(-5 * 86_400_000),
    imageUrls: [],
    sendEmail: false,
    notifiedCount: 1190,
    state: "SENT",
  },
];

const calls = [];
const browser = await chromium.launch({ headless: true });
const errors = [];

async function openContext(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    // يعمل في كل الإطارات — وإطار المعاينة معزول بلا تخزين، وهذا المقصود.
    if (window.top !== window) return;
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem(
      "etra-user",
      JSON.stringify({ id: "admin-1", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" }),
    );
    localStorage.setItem("etra-role", "admin");
  });
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method();
    calls.push(`${method} ${path}`);
    if (path.startsWith("/announcements/preview/")) {
      return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: previewHtml });
    }
    let data = [];
    const body = request.postDataJSON?.() ?? null;
    if (path === "/announcements/admin" && method === "GET") data = rows;
    else if (path === "/announcements/admin" && method === "POST") data = { ...base, ...body, id: "new-1", isPublished: false, publishedAt: null, scheduledAt: null, updatedAt: new Date().toISOString(), state: "DRAFT" };
    else if (/^\/announcements\/admin\/[^/]+$/.test(path) && method === "PATCH") {
      const id = path.split("/").pop();
      data = { ...rows.find((r) => r.id === id), ...body, updatedAt: new Date().toISOString() };
    } else if (/^\/announcements\/admin\/[^/]+$/.test(path) && method === "GET") {
      data = rows.find((r) => r.id === path.split("/").pop()) ?? rows[0];
    } else if (path === "/announcements/admin/audience-preview") {
      data = { recipients: 1204, emailable: 980, optedOut: 150, unverified: 74, mailConfigured: true };
    } else if (path.endsWith("/preview-link")) data = { token: `t-${Date.now()}`, expiresAt: iso(1_800_000) };
    else if (path.endsWith("/test")) data = { sent: 1, failed: [] };
    else if (path === "/courses/bootcamps") {
      data = [
        { course: { id: "c1", title: "معسكر الأمن السيبراني", slug: "cyber" } },
        { course: { id: "c2", title: "معسكر تحليل البيانات", slug: "data" } },
      ];
    } else if (path === "/announcements/active") data = [];
    await route.fulfill({ json: { success: true, data } });
  });
  // صور etra.sa من البناء المحلي بترويسة الإنتاج بعد الإصلاح (CORP: cross-origin)؛
  // المعاينة معزولة، ومتصفّح التجربة يحجب طلباتها إلى عناوين loopback.
  await context.route("https://etra.sa/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = `apps/web/public${decodeURIComponent(path)}`;
    if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
    const type = file.endsWith(".png") ? "image/png" : file.endsWith(".webp") ? "image/webp" : "application/octet-stream";
    await route.fulfill({ status: 200, contentType: type, headers: { "Cross-Origin-Resource-Policy": "cross-origin" }, body: readFileSync(file) });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
  return { context, page };
}

async function noHorizontalScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

try {
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height);

    // القائمة
    await page.goto(`${origin}/admin/announcements`);
    await page.getByRole("heading", { name: "الإعلانات", exact: true }).waitFor();
    await page.getByText("إطلاق مسار تطوير الواجهات").waitFor();
    await page.waitForTimeout(600);
    await noHorizontalScroll(page, `list ${width}`);
    await page.screenshot({ path: `${out}/list-${width}.png`, fullPage: true });

    // المحرّر بمسودّة فيها صور ومعسكر وزرّ
    await page.getByRole("button", { name: "تعديل" }).first().click();
    await page.getByRole("heading", { name: "تحرير الإعلان" }).waitFor();
    const frame = page.frameLocator('iframe[title="معاينة رسالة البريد"]');
    await frame.getByText("التسجيل مفتوح: معسكر الأمن السيبراني").first().waitFor();
    await page.getByText("يصل إلى").waitFor();
    await page.waitForTimeout(800);
    await noHorizontalScroll(page, `editor ${width}`);
    await page.screenshot({ path: `${out}/editor-${width}.png`, fullPage: true });

    if (width === 1440) {
      // المعاينة بوضع الجوال
      await page.getByRole("button", { name: "جوال" }).click();
      await page.waitForTimeout(400);
      await page.locator(".ann-editor__preview").screenshot({ path: `${out}/preview-mobile-frame.png` });

      // الحفظ التلقائي يرسل PATCH بعد الكتابة
      const title = page.getByLabel("العنوان");
      await title.fill("التسجيل مفتوح: معسكر الأمن السيبراني — آخر أسبوع");
      await page.getByText("حُفظت المسودّة").waitFor({ timeout: 5000 });
      assert.ok(calls.some((c) => c === "PATCH /announcements/admin/a1"), "autosave PATCH");

      // زرّ ناقص يُظهر خطأً ويعطّل الإرسال
      await page.getByLabel("رابط الزرّ").fill("");
      await page.getByText("أكمل نصّ الزرّ ورابطه معاً").first().waitFor();
      assert.ok(await page.getByRole("button", { name: "إرسال الآن" }).isDisabled(), "send disabled on half CTA");
      await page.getByLabel("رابط الزرّ").fill("/bootcamps/cyber");

      // إرسال تجربة
      await page.getByRole("button", { name: "إرسال تجربة" }).click();
      await page.getByRole("dialog").getByText("[تجربة]").waitFor();
      await page.screenshot({ path: `${out}/test-dialog-${width}.png` });
      await page.getByRole("button", { name: "أرسل التجربة" }).click();
      await page.getByText("أُرسلت التجربة إلى admin@example.test").waitFor();
      assert.ok(calls.some((c) => c === "POST /announcements/admin/a1/test"), "test send call");

      // تأكيد الإرسال: العدد والتحذير
      await page.getByRole("button", { name: "إرسال الآن" }).click();
      await page.getByRole("dialog").getByText("٩٨٠ رسالة بريد").first().waitFor();
      const sendNow = page.getByRole("dialog").getByRole("button", { name: /أرسل الآن إلى/ });
      console.log("send button enabled:", await sendNow.isEnabled(), await sendNow.evaluate((el) => getComputedStyle(el).opacity + " " + getComputedStyle(el).backgroundColor));
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/send-dialog-${width}.png` });
      await page.getByRole("button", { name: "رجوع" }).click();

      // الجدولة
      await page.getByRole("button", { name: "جدولة" }).click();
      await page.getByLabel("الموعد (بتوقيت الرياض)").waitFor();
      await page.screenshot({ path: `${out}/schedule-dialog-${width}.png` });
      await page.getByRole("button", { name: "رجوع" }).click();
    }

    if (width === 390) {
      await page.locator(".ann-editor__preview").scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await page.locator(".ann-editor__preview").screenshot({ path: `${out}/preview-390.png` });
      const box = await page.locator(".ann-preview__inbox").boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 391, `inbox row inside viewport: ${JSON.stringify(box)}`);
      await page.getByRole("button", { name: "إرسال الآن" }).click();
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(300);
      await noHorizontalScroll(page, "send dialog 390");
      await page.screenshot({ path: `${out}/send-dialog-390.png` });
    }

    await context.close();
  }
  assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  console.log("✓ announcement studio verified at 1440/768/390 —", calls.length, "intercepted calls");
} finally {
  await browser.close();
}
