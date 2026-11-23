// تحقّق متصفّح حقيقي من شاشة «مقاطع الدروس» — الأدمن يرفع نيابةً عن المرشد (1.89.0).
//
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   BOOTCAMP_VIDEOS_TEST_URL=http://127.0.0.1:4199 node scripts/verify-admin-bootcamp-videos.mjs
//
// الـAPI مُعترَض بـpage.route: لا حسابات ولا كتابة. يثبت التخطيط على 390/768/1440،
// والتصفية، وفتح الرافع بوضع الأدمن ونصوصه، وأن صفحة المعسكر تدلّ على الشاشة.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.BOOTCAMP_VIDEOS_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const outDir = "output/admin-bootcamp-videos";
await mkdir(outDir, { recursive: true });

const courseId = "22222222-2222-4222-8222-222222222222";
const L = (n) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const mentor = { id: "mentor-1", name: "سارة العتيبي" };
const admin = { id: "admin-1", name: "أدمن التجربة" };

const lesson = (n, title, extra = {}) => ({
  id: L(n),
  title,
  type: "VIDEO",
  order: n,
  source: "NONE",
  hasLink: false,
  current: null,
  pending: [],
  ...extra,
});

const overview = {
  course: { id: courseId, title: "معسكر تحليل البيانات بلغة بايثون", kind: "BOOTCAMP", mentor },
  modules: [
    {
      id: "m1",
      title: "الأسبوع الأول: الأساسيات",
      order: 0,
      lessons: [
        lesson(1, "مقدمة المعسكر وتجهيز البيئة", {
          source: "UPLOAD",
          current: { uploadId: "u1", fileName: "intro-week1.mp4", uploadedBy: mentor, byAdmin: false },
        }),
        lesson(2, "المتغيّرات وأنواع البيانات", {
          source: "UPLOAD",
          current: { uploadId: "u2", fileName: "variables-final-edit.mp4", uploadedBy: admin, byAdmin: true },
        }),
        lesson(3, "الشروط والحلقات التكرارية مع أمثلة عملية من سوق العمل السعودي"),
        lesson(4, "ملخص الأسبوع", { type: "TEXT" }),
      ],
    },
    {
      id: "m2",
      title: "الأسبوع الثاني: مكتبة Pandas",
      order: 1,
      lessons: [
        lesson(5, "قراءة الملفات", { source: "LINK", hasLink: true }),
        lesson(6, "تنظيف البيانات", {
          pending: [
            {
              uploadId: "u6",
              fileName: "cleaning.mov",
              uploadedBy: mentor,
              byAdmin: false,
              complete: true,
              processingStatus: "READY",
              processingProgress: null,
            },
          ],
        }),
        lesson(7, "التجميع والدمج"),
      ],
    },
    { id: "m3", title: "الأسبوع الثالث: المشروع", order: 2, lessons: [] },
  ],
  summary: { lessons: 7, videoLessons: 6, withVideo: 3, missing: 3, awaitingReview: 1 },
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const errors = [];
await context.addInitScript(() => {
  sessionStorage.setItem("etra-auth", "1");
  sessionStorage.setItem("etra-access-token", "local-test-fixture");
  sessionStorage.setItem(
    "etra-user",
    JSON.stringify({ id: "admin-1", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" }),
  );
  localStorage.setItem("etra-role", "admin");
});
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/api/**", async (route) => {
  const path = new URL(route.request().url()).pathname.replace(/^\/api/, "");
  let data = [];
  if (path === `/lesson-videos/admin/courses/${courseId}`) data = overview;
  else if (path === "/lesson-videos/availability")
    data = {
      enabled: true,
      provider: "CRANL",
      processingMode: "hls",
      maxUploadMb: 2048,
      quota: null,
      used: 0,
      maxOpenUploads: 3,
    };
  else if (/^\/lesson-videos\/lessons\/.+\/current$/.test(path))
    data = path.includes(L(1))
      ? { current: { uploadId: "u1", fileName: "intro-week1.mp4", uploadedByName: mentor.name, byAdmin: false, mine: false } }
      : { current: null };
  else if (path === "/auth/me" || path === "/users/me")
    data = { id: "admin-1", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" };
  await route.fulfill({ json: { success: true, data } });
});

const shoot = async (name) => {
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${width} (${name})`);
    await page.screenshot({ path: `${outDir}/${name}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
};

try {
  await page.goto(`${origin}/admin/bootcamps/${courseId}/videos`);
  await page.getByRole("heading", { name: "مقاطع الدروس" }).waitFor({ timeout: 20_000 });
  await page.getByText("المرشد: سارة العتيبي").waitFor();
  // لا فقرة شرح عند فتح الصفحة (طلب المستخدم 1.90.2).
  assert.equal(await page.locator(".abv-intro").count(), 0);
  assert.ok(await page.getByText("رفعه أدمن التجربة").first().isVisible());
  assert.ok(await page.getByText("مقطع المرشد بانتظار مراجعتك").isVisible());
  assert.equal(await page.getByRole("button", { name: "رفع مقطع" }).count(), 4);
  // كل درس يقبل مقطعاً — ومنها درس النص (1.90.2).
  assert.equal(await page.getByRole("button", { name: "استبدال المقطع" }).count(), 3);
  await shoot("overview");

  // التصفية: «بلا مقطع» يخفي الوحدات الخالية ودرس النص.
  await page.getByRole("tab", { name: /بلا مقطع/ }).click();
  assert.equal(await page.locator(".abv-lesson").count(), 3);
  assert.equal(await page.getByText("الأسبوع الثالث: المشروع").count(), 0);
  await page.getByRole("tab", { name: /بانتظار المراجعة/ }).click();
  assert.equal(await page.locator(".abv-lesson").count(), 1);
  await page.getByRole("link", { name: "راجع مقطع المرشد" }).waitFor();
  await page.getByRole("tab", { name: /كل الدروس/ }).click();

  // فتح الرافع بوضع الأدمن على درسٍ مقطعه من المرشد.
  await page.getByRole("button", { name: "استبدال المقطع" }).first().click();
  await page.getByText("ارفع المقطع نيابةً عن سارة العتيبي").waitFor();
  await page.getByText("يُعتمد تلقائياً بعد المعالجة ويُبلَّغ المرشد").waitFor();
  await page.getByText(/المقطع الحالي «intro-week1\.mp4» رفعه سارة العتيبي/).waitFor();
  await shoot("uploader-open");

  // درسٌ للمرشد فيه مقطع ينتظر: تحذيرٌ قبل الرفع فوقه.
  await page.getByRole("button", { name: "إغلاق" }).click();
  await page.locator(".abv-lesson", { hasText: "تنظيف البيانات" }).getByRole("button", { name: "رفع مقطع" }).click();
  await page.getByText("للمرشد مقطع لهذا الدرس ينتظر مراجعتك").waitFor();
  await page.getByRole("button", { name: "إغلاق" }).click();
  // درس النص: الرافع متاح، ويُقال أين يظهر المقطع.
  await page.locator(".abv-lesson", { hasText: "ملخص الأسبوع" }).getByRole("button", { name: "رفع مقطع" }).click();
  await page.getByText("المقطع يظهر للطلاب فوق نص الدرس.").waitFor();
  await page.getByText("ارفع المقطع نيابةً عن سارة العتيبي").waitFor();
  await page.screenshot({ path: `${outDir}/pending-warning-1440.png`, fullPage: true });

  assert.deepEqual(errors, [], `page errors: ${errors.join(" | ")}`);
  console.log(`ok — screenshots in ${outDir}`);
} finally {
  await browser.close();
}
