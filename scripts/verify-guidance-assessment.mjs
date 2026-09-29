// فحص بصري وسلوكي لرحلة التقييم والتقرير المجاني وبنك الأسئلة على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-assessment.mjs
//
// يعمل على قاعدة التطوير المحلية وحدها (يرفض غيرها): يستعمل طالباً تجريبياً
// `guidance-visual@etra.test` وأول أدمن، ويصدر رموز الوصول محلياً بسرّ `apps/api/.env`.
// يحذف محاولات ذلك الطالب التجريبي في البداية فيبدأ من الصفر كل مرة.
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

const newPrisma = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const prisma = newPrisma();
const STUDENT_EMAIL = "guidance-visual@etra.test";
const student =
  (await prisma.user.findUnique({ where: { email: STUDENT_EMAIL } })) ??
  (await prisma.user.create({
    data: { id: randomUUID(), email: STUDENT_EMAIL, fullName: "طالب الفحص البصري", role: "STUDENT", status: "ACTIVE", emailVerifiedAt: new Date() },
  }));
const admin = await prisma.user.findFirst({ where: { role: "ADMIN", deletedAt: null }, orderBy: { createdAt: "asc" } });
assert.ok(admin, "an ADMIN user in the dev DB");
await prisma.guidanceAssessmentAttempt.deleteMany({ where: { userId: student.id } });
await prisma.$disconnect();

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(user, role) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role, fullName: user.fullName, iat: now, exp: now + 900 })}`;
  return `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

const out = "output/guidance-assessment";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
let lastPage = null;
const apiErrors = [];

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
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers });
    if (response.status() >= 500) apiErrors.push(`${request.method()} ${url.pathname} → ${response.status()}`);
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  lastPage = page;
  page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
  return { context, page };
}

async function noHorizontalScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

/** زرّ «التالي/تخطَّ»: آخر أزرار شريط التنقّل (الاسم يتبدّل بحسب الإجابة). */
const nextButton = (page) => page.locator(".guidance-quiz__nav").getByRole("button").last();

/** يختار أول خيار وينتظر تأكيد الحفظ من الخادم. */
async function answerFirst(page) {
  await page.locator(".guidance-choice input").first().check();
  await page.getByText("حُفظت إجابتك.").waitFor();
}

try {
  // ─── التعريف للزائر بلا حساب ───
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height, null);
    await page.goto(`${origin}/guidance`);
    await page.getByText("تطوير Backend للويب").first().waitFor();
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `landing ${width}`);
    await page.screenshot({ path: `${out}/landing-${width}.png`, fullPage: true });
    await page.goto(`${origin}/guidance/start`);
    await page.getByRole("heading", { name: "سجّل الدخول لتبدأ" }).waitFor();
    await context.close();
  }

  // ─── الرحلة كاملة للطالب («لا أعرف» ⇒ توصية ⇒ مهارات ⇒ تقرير) ───
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await openContext(width, height, student, "STUDENT");
    await page.goto(`${origin}/guidance/start`);
    await page.getByLabel("ما هدفك؟").fill("أريد أن أعمل في تطوير الخوادم خلال سنة وأبني مشاريع حقيقية");
    await page.getByLabel("طالب جامعي").check();
    await page.getByLabel("٦–١٠ ساعات أسبوعياً").check();
    await page.getByLabel(/لا أعرف بعد/).check();
    await noHorizontalScroll(page, `start ${width}`);
    await page.screenshot({ path: `${out}/start-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "ابدأ التقييم" }).click();
    await page.waitForURL(/\/guidance\/assessment\//);
    // الصفحة تعرض «جارٍ التحميل» لحظة قبل السؤال — الحلقة تبدأ بعد ظهوره.
    await page.locator(".guidance-quiz__nav").waitFor();

    // أسئلة الاستكشاف: الخيار الأول دائماً
    for (let i = 0; i < 12; i += 1) {
      if (!(await nextButton(page).isVisible().catch(() => false))) break;
      await answerFirst(page);
      if (i === 0) {
        await noHorizontalScroll(page, `question ${width}`);
        await page.screenshot({ path: `${out}/question-${width}.png`, fullPage: true });
      }
      await nextButton(page).click();
    }
    await page.getByRole("heading", { name: /نقترح عليك هذا المسار|اختر المسار/ }).waitFor();
    await page.screenshot({ path: `${out}/recommendation-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "تابع لقياس مهارات المسار" }).click();
    await page.getByText(/قياس المهارات/).waitFor();
    await page.locator(".guidance-quiz__nav").waitFor();

    // الاستئناف (AC-01): إجابة ثم مغادرة ثم عودة
    await answerFirst(page);
    await page.goto(`${origin}/guidance/start`);
    await page.getByRole("heading", { name: "لديك تقييم لم يكتمل" }).waitFor();
    await page.getByRole("link", { name: "أكمل من حيث توقّفت" }).click();
    await page.getByText(/سؤال ٢ من/).waitFor();

    // أجب عن نصف الأسئلة وتخطَّ الباقي ⇒ مهارات «غير مقاسة»
    for (let i = 0; i < 40; i += 1) {
      const next = nextButton(page);
      if (!(await next.isVisible().catch(() => false))) break;
      if (i % 2 === 0) await answerFirst(page);
      await next.click();
    }
    await page.getByRole("heading", { name: "جاهز لإصدار تقريرك" }).waitFor();
    await page.screenshot({ path: `${out}/review-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "أصدر تقريري" }).click();
    await page.waitForURL(/\/guidance\/result\//);
    await page.getByText("تقريرك المجاني · Guidance Brief").waitFor();
    await page.getByText("ما تحتاجه للبدء:").waitFor();
    await page.waitForTimeout(400);
    await noHorizontalScroll(page, `report ${width}`);
    await page.screenshot({ path: `${out}/report-${width}.png`, fullPage: true });
    assert.ok(!/"correct"|trackWeights/.test(await page.content()), "no answer keys in the DOM");
    await context.close();

    const cleanup = newPrisma();
    await cleanup.guidanceAssessmentAttempt.deleteMany({ where: { userId: student.id } });
    await cleanup.$disconnect();
  }

  // ─── بنك الأسئلة للأدمن ───
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await openContext(width, height, admin, "ADMIN");
    await page.goto(`${origin}/admin/guidance/questions`);
    await page.getByRole("heading", { name: "بنك أسئلة التقييم" }).waitFor();
    await page.getByText("لم يُعرض بعد").first().waitFor();
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `questions ${width}`);
    await page.screenshot({ path: `${out}/questions-${width}.png`, fullPage: true });
    if (width === 1440) {
      await page.getByRole("button", { name: "سؤال جديد +" }).click();
      await page.getByRole("button", { name: "إضافة السؤال" }).click();
      await page.getByText("اختر المهارة").first().waitFor();
      await page.screenshot({ path: `${out}/question-form-1440.png`, fullPage: true });
    }
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
  assert.deepEqual(apiErrors, [], `API 5xx:\n${apiErrors.join("\n")}`);
  console.log(`✔ guidance assessment verified — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
