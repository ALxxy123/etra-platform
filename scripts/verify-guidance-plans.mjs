// فحص بصري وسلوكي للباقات والاشتراك على API **حقيقي** وقاعدة التطوير المحلية.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 PAYMENT_GATEWAY=mock \
//      WEB_ORIGIN=http://127.0.0.1:4199 API_PUBLIC_URL=http://127.0.0.1:4199/api node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-plans.mjs
//
// الرحلة كاملة عبر البوابة الوهمية: الباقات ← الدفع ← صفحة النتيجة ← «إرشادي»، ثم
// مسار مكتمل وقائمة انتظاره، ولوحة الأدمن (إنشاء باقة ونشرها وأرشفتها). يحتاج
// بذرة `seed-guidance-demo.mjs`. يمسح في البداية اشتراكات طالب الفحص وانتظاره،
// ويعيد سعة المسارين التجريبيين بلا حدّ.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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
const secret = /^JWT_ACCESS_SECRET="?([^"\n]+)"?/m.exec(readFileSync("apps/api/.env", "utf8"))?.[1];
assert.ok(secret, "JWT_ACCESS_SECRET in apps/api/.env");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const student =
  (await prisma.user.findUnique({ where: { email: "guidance-visual@etra.test" } })) ??
  (await prisma.user.create({
    data: { id: randomUUID(), email: "guidance-visual@etra.test", fullName: "طالب الفحص البصري", role: "STUDENT", status: "ACTIVE", emailVerifiedAt: new Date() },
  }));
const admin = await prisma.user.findFirst({ where: { role: "ADMIN", deletedAt: null }, orderBy: { createdAt: "asc" } });
assert.ok(admin, "an ADMIN in the dev DB");
const tracks = await prisma.guidanceTrack.findMany({ where: { slug: { in: ["demo-backend-web", "demo-data-analysis"] } } });
assert.equal(tracks.length, 2, "demo tracks — run seed-guidance-demo.mjs");
const backend = tracks.find((t) => t.slug === "demo-backend-web");
const analysis = tracks.find((t) => t.slug === "demo-data-analysis");

// بداية نظيفة لطالب الفحص.
const mine = (await prisma.guidanceEnrollment.findMany({ where: { userId: student.id }, select: { id: true } })).map((e) => e.id);
await prisma.$transaction([
  prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: { in: mine }, reservationId: { not: null } } }),
  prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: { in: mine } } }),
  prisma.guidanceEntitlementBalance.deleteMany({ where: { enrollmentId: { in: mine } } }),
  prisma.guidanceEnrollmentPayment.deleteMany({ where: { enrollmentId: { in: mine } } }),
  prisma.guidanceEnrollment.deleteMany({ where: { id: { in: mine } } }),
  prisma.guidanceWaitlistEntry.deleteMany({ where: { userId: student.id } }),
  prisma.guidanceTrack.updateMany({ where: { id: { in: tracks.map((t) => t.id) } }, data: { enrollmentCapacity: null } }),
  prisma.guidancePackage.updateMany({ where: { slug: { startsWith: "visual-" }, archivedAt: null }, data: { archivedAt: new Date() } }),
]);
await prisma.$disconnect();

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(user, role) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role, fullName: user.fullName, iat: now, exp: now + 900 })}`;
  return `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

const out = "output/guidance-plans";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const apiErrors = [];
let lastPage = null;

async function openContext(width, height, user, role) {
  const token = user ? sign(user, role) : null;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "ar-SA" });
  if (user) {
    await context.addInitScript(
      ([t, u, r]) => {
        sessionStorage.setItem("etra-auth", "1");
        sessionStorage.setItem("etra-access-token", t);
        sessionStorage.setItem("etra-user", JSON.stringify(u));
        localStorage.setItem("etra-role", r);
      },
      [token, { id: user.id, fullName: user.fullName, email: user.email, role }, role.toLowerCase()],
    );
  }
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { ...request.headers() };
    if (token) headers.authorization = `Bearer ${token}`;
    // التحويلات تعود للمتصفّح (تأكيد البوابة الوهمية ⇒ صفحة النتيجة) لا تُتبع هنا.
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers, maxRedirects: 0 });
    if (response.status() >= 500) apiErrors.push(`${request.method()} ${url.pathname} → ${response.status()}`);
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  lastPage = page;
  page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
  page.on("dialog", (dialog) => dialog.accept(dialog.type() === "prompt" ? "باقة فحص بصري تُؤرشف بعد الفحص" : undefined));
  return { context, page };
}

async function noHorizontalScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

try {
  // ─── الزائر يرى الباقات: المفعّل وحده (AC-16) ───
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height, null);
    await page.goto(`${origin}/guidance/plans`);
    await page.getByRole("heading", { name: "اختر الباقة التي تناسب هدفك ووقتك" }).waitFor();
    await page.locator(".guidance-plan").nth(2).waitFor();
    assert.equal(await page.locator(".guidance-plan").count(), 3);
    const text = await page.locator(".guidance-plans").innerText();
    assert.ok(!/لاب|مقابلة تجريبية|Portfolio/.test(text), "plans show inactive features");
    await page.getByText("سجّل الدخول").first().waitFor();
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `plans ${width}`);
    await page.screenshot({ path: `${out}/plans-visitor-${width}.png`, fullPage: true });
    await context.close();
  }

  // ─── الطالب يشترك في Pro عبر البوابة الوهمية ───
  {
    const { context, page } = await openContext(1440, 1000, student, "STUDENT");
    await page.goto(`${origin}/guidance/plans`);
    await page.getByLabel(/تطوير Backend للويب/).check();
    await page.getByRole("button", { name: "اشترك في Pro" }).click();
    await page.getByRole("heading", { name: "بوابة الدفع التجريبية" }).waitFor();
    await page.screenshot({ path: `${out}/mock-gateway-1440.png` });
    await page.getByRole("button", { name: "تأكيد الدفع" }).click();
    await page.waitForURL(/\/guidance\/checkout\/result/);
    await page.getByRole("heading", { name: "تأكّد اشتراكك" }).waitFor();
    await page.screenshot({ path: `${out}/checkout-result-1440.png`, fullPage: true });
    await page.getByRole("link", { name: "افتح «إرشادي»" }).click();
    await page.getByRole("heading", { name: "إرشادي" }).waitFor();
    await page.getByText("بانتظار تعيين المرشد").first().waitFor();
    await page.getByText("٤ من ٤").waitFor();
    await noHorizontalScroll(page, "student 1440");
    await page.screenshot({ path: `${out}/student-guidance-1440.png`, fullPage: true });
    // مشترك فعلاً ⇒ محاولة ثانية على المسار نفسه تُرفض برسالة.
    await page.goto(`${origin}/guidance/plans`);
    await page.getByLabel(/تطوير Backend للويب/).check();
    await page.getByRole("button", { name: "اشترك في Basic" }).click();
    await page.getByText("أنت مشترك في هذا المسار بالفعل").waitFor();
    await context.close();
  }

  // ─── مسار مكتمل ⇒ قائمة الانتظار بدل الدفع (AC-03) ───
  {
    const { context, page } = await openContext(1440, 1000, admin, "ADMIN");
    await page.goto(`${origin}/admin/guidance/packages`);
    await page.getByRole("tab", { name: "السعة والانتظار" }).click();
    await page.getByLabel("السعة").nth(1).waitFor();
    const analysisCard = page.locator(".guidance-editor__section", { hasText: analysis.title });
    await analysisCard.getByLabel("السعة").fill("0");
    await analysisCard.getByRole("button", { name: "حفظ السعة" }).click();
    await page.getByText(`حُدّثت سعة ${analysis.title}.`).waitFor();
    await analysisCard.getByText("المقاعد مكتملة — قائمة انتظار").waitFor();
    await page.screenshot({ path: `${out}/admin-capacity-1440.png`, fullPage: true });
    await context.close();
  }
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await openContext(width, height, student, "STUDENT");
    await page.goto(`${origin}/guidance/plans`);
    await page.getByLabel(/تحليل البيانات/).check();
    if (width === 1440) {
      await page.getByRole("button", { name: "انضم لقائمة الانتظار" }).first().click();
      await page.getByText(/أُضفت إلى قائمة انتظار/).waitFor();
    }
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `plans-full ${width}`);
    await page.screenshot({ path: `${out}/plans-full-${width}.png`, fullPage: true });
    await context.close();
  }
  for (const [width, height] of [[768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height, student, "STUDENT");
    await page.goto(`${origin}/student/guidance`);
    await page.getByText("بانتظار مقعد").waitFor();
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `student ${width}`);
    await page.screenshot({ path: `${out}/student-guidance-${width}.png`, fullPage: true });
    await context.close();
  }

  // ─── الأدمن: باقة جديدة ← إصدار ← نشر ← أرشفة ───
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await openContext(width, height, admin, "ADMIN");
    await page.goto(`${origin}/admin/guidance/packages`);
    await page.getByRole("heading", { name: "باقات الإرشاد والاشتراكات" }).waitFor();
    await page.locator(".guidance-editor__section").first().waitFor();
    if (width === 1440) {
      const slug = `visual-${Date.now().toString(36)}`;
      await page.getByLabel("المعرّف").fill(slug);
      await page.getByLabel("الاسم").fill("باقة الفحص");
      await page.getByRole("button", { name: "أنشئ الباقة" }).click();
      await page.getByText("أُنشئت الباقة").waitFor();
      const card = page.locator(".guidance-editor__section", { hasText: slug });
      await card.getByRole("button", { name: "أنشئ الإصدار الأول" }).click();
      await page.getByRole("heading", { name: /تحرير مسودة الإصدار/ }).waitFor();
      await page.getByText("— غير مفعّلة في هذا الإصدار").first().waitFor();
      await page.getByLabel("السعر الأساسي (ريال)").fill("199");
      await page.getByLabel("تحليل البيانات", { exact: true }).fill("249");
      await page.getByLabel("ما تقدّمه الباقة").fill("باقة قصيرة لفحص مسار النشر من لوحة الأدمن.");
      await page.getByLabel("المخرج المتوقع").fill("إصدار منشور ثم مؤرشف");
      await page.screenshot({ path: `${out}/admin-editor-1440.png`, fullPage: true });
      await page.getByRole("button", { name: "حفظ ونشر" }).click();
      await page.getByText("نُشر الإصدار ١.").waitFor();
      await card.getByText("منشور").waitFor();
      await card.getByText("سعر خاص في ١ مجال").waitFor();
      // صفحة الباقات: «يبدأ من» قبل اختيار المسار، ثم سعر مجال المسار المختار.
      await page.goto(`${origin}/guidance/plans`);
      const offer = page.locator(".guidance-plan", { hasText: "باقة الفحص" });
      await offer.getByText("يبدأ من").waitFor();
      await page.getByLabel(/تحليل البيانات/).check();
      await offer.getByText("٢٤٩").waitFor();
      await page.screenshot({ path: `${out}/plans-domain-price-1440.png`, fullPage: true });
      await page.getByLabel(/تطوير Backend/).check();
      await offer.getByText("١٩٩").waitFor();
      await page.goto(`${origin}/admin/guidance/packages`);
      await card.waitFor();
      await card.getByRole("button", { name: "أرشفة" }).click();
      await page.getByText("أُرشفت الباقة.").waitFor();
      await page.getByRole("tab", { name: "الاشتراكات" }).click();
      await page.getByText("طالب الفحص البصري").first().waitFor();
      await page.screenshot({ path: `${out}/admin-enrollments-1440.png`, fullPage: true });
    } else {
      await page.waitForTimeout(300);
      await noHorizontalScroll(page, `admin ${width}`);
      await page.screenshot({ path: `${out}/admin-packages-${width}.png`, fullPage: true });
    }
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
  assert.deepEqual(apiErrors, [], `API 5xx:\n${apiErrors.join("\n")}`);
  console.log(`✔ guidance plans verified — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
