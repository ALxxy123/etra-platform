// فحص بصري وسلوكي للوحة كتالوج «إرشاد إترا» على خادم API **حقيقي** وقاعدة تطوير محلية.
//
//   1) API محلي بمعاينة معزولة:  GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) الواجهة المصدَّرة:          WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-catalog.mjs
//
// يصدر رمز وصول محلياً لأول أدمن في قاعدة التطوير بسرّ `apps/api/.env` (محلي فقط)،
// ويمرّر طلبات `/api` من المتصفّح إلى الـAPI الحقيقي. يرفض أي مضيف غير محلي.
// يكتب في قاعدة التطوير: ينشئ إصداراً جديداً لمسار demo-backend-web ويحرّره.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { chromium } from "playwright";

const require = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const origin = process.env.WEB_TEST_URL ?? "http://127.0.0.1:4199";
const api = process.env.GUIDANCE_API ?? "http://127.0.0.1:4615";
const dbUrl = process.env.DATABASE_URL;
for (const url of [origin, api, dbUrl]) {
  assert.ok(url, "WEB_TEST_URL / GUIDANCE_API / DATABASE_URL");
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname), `local only: ${url}`);
}

const env = readFileSync("apps/api/.env", "utf8");
const secret = /^JWT_ACCESS_SECRET="?([^"\n]+)"?/m.exec(env)?.[1];
assert.ok(secret, "JWT_ACCESS_SECRET in apps/api/.env");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const admin = await prisma.user.findFirst({
  where: { role: "ADMIN", deletedAt: null },
  orderBy: { createdAt: "asc" },
  select: { id: true, email: true, fullName: true, sessionVersion: true },
});
assert.ok(admin, "an ADMIN user in the dev DB");
const backend = await prisma.guidanceTrack.findFirst({ where: { slug: "demo-backend-web", deletedAt: null }, select: { id: true } });
assert.ok(backend, "run apps/api/scripts/seed-guidance-demo.mjs first");
// بداية نظيفة في كل تشغيل: تُحذف مسودة الفحص السابقة للمسار التجريبي وحده، فيُنشأ
// الإصدار التالي من المنشور المكتمل. (قاعدة تطوير محلية فقط — انظر الحارس أعلاه.)
await prisma.guidanceTrackVersion.deleteMany({
  where: { trackId: backend.id, status: { in: ["DRAFT", "IN_REVIEW", "CHANGES_REQUESTED", "APPROVED"] } },
});
await prisma.$disconnect();

// HS256 بلا مكتبة: الترويسة والحمولة base64url ثم HMAC — كما يتحقق منه JwtStrategy.
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ ...{ sub: admin.id, sessionVersion: admin.sessionVersion, email: admin.email, role: "ADMIN", fullName: admin.fullName }, iat: now, exp: now + 900 })}`;
const token = `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;

const out = "output/guidance-catalog";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const apiErrors = [];

async function openContext(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "ar-SA" });
  await context.addInitScript(
    ([t, user]) => {
      sessionStorage.setItem("etra-auth", "1");
      sessionStorage.setItem("etra-access-token", t);
      sessionStorage.setItem("etra-user", JSON.stringify(user));
      localStorage.setItem("etra-role", "admin");
    },
    [token, { id: admin.id, fullName: admin.fullName, email: admin.email, role: "ADMIN" }],
  );
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const response = await route.fetch({
      url: `${api}${url.pathname}${url.search}`,
      headers: { ...request.headers(), authorization: `Bearer ${token}` },
    });
    if (response.status() >= 500) apiErrors.push(`${request.method()} ${url.pathname} → ${response.status()}`);
    await route.fulfill({ response });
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

    await page.goto(`${origin}/admin/guidance`);
    await page.getByRole("heading", { name: "كتالوج الإرشاد" }).waitFor();
    await page.getByText("تطوير Backend للويب").first().waitFor();
    await page.waitForTimeout(500);
    await noHorizontalScroll(page, `catalog ${width}`);
    await page.screenshot({ path: `${out}/catalog-${width}.png`, fullPage: true });

    await page.getByRole("tab", { name: "المهارات" }).click();
    await page.getByText("HTTP وبروتوكولات الويب").waitFor();
    await noHorizontalScroll(page, `skills ${width}`);
    await page.screenshot({ path: `${out}/skills-${width}.png`, fullPage: true });

    await page.goto(`${origin}/admin/guidance/tracks/${backend.id}`);
    await page.getByRole("heading", { name: "تطوير Backend للويب" }).waitFor();
    await page.waitForTimeout(400);
    await noHorizontalScroll(page, `track ${width}`);
    await page.screenshot({ path: `${out}/track-${width}.png`, fullPage: true });

    // الإصدار المنشور: للقراءة فقط
    await page.getByRole("link", { name: "فتح" }).last().click();
    await page.getByText("هذا الإصدار للقراءة فقط").waitFor();
    assert.ok(await page.getByLabel("ملاحظة الإصدار (ما الذي تغيّر؟)").isDisabled(), "published is read-only");
    await page.waitForTimeout(400);
    await noHorizontalScroll(page, `version-readonly ${width}`);
    await page.screenshot({ path: `${out}/version-published-${width}.png`, fullPage: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${out}/version-published-${width}-top.png` });

    if (width === 1440) {
      // إصدار جديد ← تحرير ← حفظ ← إرسال للمراجعة
      await page.goto(`${origin}/admin/guidance/tracks/${backend.id}`);
      const next = page.getByRole("button", { name: "إصدار جديد" });
      await next.waitFor();
      if (await next.isEnabled()) {
        await next.click();
      } else {
        await page.getByRole("link", { name: "فتح" }).first().click();
      }
      await page.getByRole("button", { name: "حفظ الإصدار" }).waitFor();
      await page.getByLabel("ملاحظة الإصدار (ما الذي تغيّر؟)").fill(`فحص بصري ${new Date().toISOString()}`);
      await page.getByText("تعديلات غير محفوظة", { exact: true }).waitFor();
      // وزن ناقص يظهر فوراً قبل الحفظ
      const weight = page.getByLabel("الوزن ٪").first();
      await weight.fill("30");
      await page.getByText("مجموع الأوزان 95٪").waitFor();
      await weight.fill("35");
      await page.getByText("مجموع الأوزان 100٪").waitFor();
      await page.getByRole("button", { name: "حفظ الإصدار" }).click();
      await page.getByText("المحتوى مكتمل للمراجعة").waitFor({ timeout: 10_000 });
      await page.screenshot({ path: `${out}/version-draft-1440.png`, fullPage: true });

      // حذف كل المستويات ثم الحفظ ثم الإرسال ⇒ يرفض الخادم ويعرض النواقص
      const levelRows = page.locator('.guidance-editor__row:has(input[id^="level-"][id$="-key"])');
      while ((await levelRows.count()) > 0) {
        await levelRows.first().getByRole("button", { name: "حذف" }).click();
      }
      await page.getByRole("button", { name: "حفظ الإصدار" }).click();
      await page.getByText("أضف مستوى واحداً على الأقل").waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: "إرسال للمراجعة" }).click();
      await page.getByText("الإصدار غير مكتمل للمراجعة").waitFor({ timeout: 10_000 });
      await page.screenshot({ path: `${out}/version-issues-1440.png`, fullPage: true });
    }
    await context.close();
  }

  // المفتاح يُخفي الرابط: عنصر القائمة ظاهر والمعاينة مفعّلة
  const { context, page } = await openContext(1440, 900);
  await page.goto(`${origin}/admin`);
  await page.getByRole("link", { name: "المسارات والمحتوى" }).waitFor();
  await context.close();

  assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
  assert.deepEqual(apiErrors, [], `API 5xx:\n${apiErrors.join("\n")}`);
  console.log(`✔ guidance catalog verified — screenshots in ${out}/`);
} finally {
  await browser.close();
}
