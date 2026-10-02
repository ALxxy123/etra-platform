// فحص بصري وسلوكي للجلسة التعريفية المجانية على API **حقيقي** وقاعدة التطوير المحلية.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-intro.mjs
//
// يستعمل أول أدمن والحسابين التجريبيين `guidance-visual@etra.test` و`guidance-mentor-visual@etra.test`. كل مواعيد
// الفحص برابط `https://meet.test/visual-check` وتُحذف مع حجوزاتها في البداية.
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
const MEETING = "https://meet.test/visual-check";

const newPrisma = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
let prisma = newPrisma();
const student =
  (await prisma.user.findUnique({ where: { email: "guidance-visual@etra.test" } })) ??
  (await prisma.user.create({
    data: { id: randomUUID(), email: "guidance-visual@etra.test", fullName: "طالب الفحص البصري", role: "STUDENT", status: "ACTIVE", emailVerifiedAt: new Date() },
  }));
const mentor =
  (await prisma.user.findUnique({ where: { email: "guidance-mentor-visual@etra.test" } })) ??
  (await prisma.user.create({
    data: { id: randomUUID(), email: "guidance-mentor-visual@etra.test", fullName: "مرشد الفحص البصري", role: "MENTOR", status: "ACTIVE", emailVerifiedAt: new Date() },
  }));
const admin = await prisma.user.findFirst({ where: { role: "ADMIN", deletedAt: null }, orderBy: { createdAt: "asc" } });
assert.ok(admin, "an ADMIN in the dev DB");
const oldSlots = await prisma.guidanceIntroSlot.findMany({ where: { meetingUrl: MEETING }, select: { id: true } });
await prisma.guidanceIntroBooking.deleteMany({ where: { OR: [{ userId: student.id }, { slotId: { in: oldSlots.map((s) => s.id) } }] } });
await prisma.guidanceIntroSlot.deleteMany({ where: { meetingUrl: MEETING } });
await prisma.$disconnect();

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(user, role) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role, fullName: user.fullName, iat: now, exp: now + 900 })}`;
  return `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

const out = "output/guidance-intro";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const apiErrors = [];
let lastPage = null;

async function openContext(width, height, user, role) {
  const token = sign(user, role);
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "ar-SA" });
  await context.addInitScript(
    ([t, u, r]) => {
      sessionStorage.setItem("etra-auth", "1");
      sessionStorage.setItem("etra-access-token", t);
      sessionStorage.setItem("etra-user", JSON.stringify(u));
      localStorage.setItem("etra-role", r);
    },
    [token, { id: user.id, fullName: user.fullName, email: user.email, role }, role.toLowerCase()],
  );
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers: { ...request.headers(), authorization: `Bearer ${token}` } });
    if (response.status() >= 500) apiErrors.push(`${request.method()} ${url.pathname} → ${response.status()}`);
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  lastPage = page;
  page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
  page.on("dialog", (dialog) => dialog.accept(dialog.type() === "prompt" ? "ظرف طارئ للفحص" : undefined));
  return { context, page };
}

async function noHorizontalScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

// تاريخ بعد يومين بتوقيت الرياض لفتح المواعيد.
const day = new Date(Date.now() + 2 * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

try {
  // ─── المرشد يفتح المواعيد ───
  {
    const { context, page } = await openContext(1440, 1000, mentor, "MENTOR");
    await page.goto(`${origin}/mentor/guidance/intro`);
    await page.getByRole("heading", { name: "الجلسات التعريفية المجانية" }).waitFor();
    await page.getByLabel("التاريخ").fill(day);
    await page.getByLabel("الأوقات بتوقيت الرياض").fill("25:00");
    await page.getByLabel("رابط الاجتماع").fill(MEETING);
    await page.getByRole("button", { name: "افتح المواعيد" }).click();
    await page.getByText("وقت غير صالح: 25:00").waitFor();
    await page.getByLabel("الأوقات بتوقيت الرياض").fill("10:00، 10:30، 11:00");
    await page.getByRole("button", { name: "افتح المواعيد" }).click();
    await page.getByText(/فُتحت/).waitFor();
    await page.getByText("متاح").first().waitFor();
    await context.close();
  }

  // ─── الطالب يحجز ───
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height, student, "STUDENT");
    await page.goto(`${origin}/guidance/intro`);
    await page.getByRole("heading", { name: "ربع ساعة مع مرشد قبل أن تقرّر" }).waitFor();
    if (width === 1440) {
      await page.locator(".guidance-choice input").first().waitFor();
      await noHorizontalScroll(page, `intro-slots ${width}`);
      await page.screenshot({ path: `${out}/student-slots-${width}.png`, fullPage: true });
      await page.locator(".guidance-choice input").first().check();
      await page.getByLabel("ما الذي تريد مناقشته؟").fill("أريد معرفة الباقة الأنسب لهدفي في تطوير الخوادم");
      await page.getByRole("button", { name: "احجز الجلسة" }).click();
      await page.getByRole("heading", { name: "جلستك المحجوزة" }).waitFor();
      await page.getByText(MEETING).waitFor();
    } else {
      await page.getByRole("heading", { name: "جلستك المحجوزة" }).waitFor();
    }
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `intro-booked ${width}`);
    await page.screenshot({ path: `${out}/student-booked-${width}.png`, fullPage: true });
    await context.close();
  }

  // ─── المرشد يرى الحجز وتفاصيله ───
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await openContext(width, height, mentor, "MENTOR");
    await page.goto(`${origin}/mentor/guidance/intro`);
    await page.getByText("محجوزة").first().waitFor();
    if (width < 1440) await page.screenshot({ path: `${out}/mentor-top-${width}.png` });
    await page.getByRole("button", { name: "التفاصيل" }).first().click();
    await page.getByText("ما يريد مناقشته:").waitFor();
    await page.getByText("تُسجَّل النتيجة بعد بدء الموعد.").waitFor();
    await page.waitForTimeout(300);
    await noHorizontalScroll(page, `mentor ${width}`);
    await page.screenshot({ path: `${out}/mentor-${width}.png`, fullPage: true });
    await context.close();
  }

  // ─── بعد الموعد: النتيجة ثم أثرها عند الطالب ───
  prisma = newPrisma();
  const booking = await prisma.guidanceIntroBooking.findFirstOrThrow({ where: { userId: student.id, status: "BOOKED" }, include: { slot: true } });
  const past = new Date(Date.now() - 3_600_000);
  await prisma.guidanceIntroSlot.update({ where: { id: booking.slotId }, data: { startAt: past, endAt: new Date(past.getTime() + 900_000) } });
  await prisma.$disconnect();
  {
    const { context, page } = await openContext(1440, 1000, mentor, "MENTOR");
    await page.goto(`${origin}/mentor/guidance/intro`);
    await page.getByRole("button", { name: "التفاصيل" }).first().click();
    await page.getByLabel("النتيجة").selectOption("INTERESTED");
    await page.getByLabel("ملاحظات داخلية (لا يراها الطالب)").fill("يميل لباقة Pro — فحص بصري");
    await page.getByRole("button", { name: "حفظ النتيجة" }).click();
    await page.getByText("مهتم بالاشتراك").first().waitFor();
    await page.screenshot({ path: `${out}/mentor-outcome-1440.png`, fullPage: true });
    await context.close();
  }
  {
    const { context, page } = await openContext(1440, 1000, student, "STUDENT");
    await page.goto(`${origin}/guidance/intro`);
    await page.getByText("استفدت من جلستك التعريفية المجانية").waitFor();
    await page.screenshot({ path: `${out}/student-used-1440.png`, fullPage: true });
    await context.close();
  }

  // ─── الأدمن يرى كل المواعيد بأسماء المضيفين ───
  {
    const { context, page } = await openContext(1440, 1000, admin, "ADMIN");
    await page.goto(`${origin}/admin/guidance/intro`);
    await page.getByText(mentor.fullName).first().waitFor();
    await noHorizontalScroll(page, "admin 1440");
    await page.screenshot({ path: `${out}/admin-1440.png`, fullPage: true });
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors:\n${errors.join("\n")}`);
  assert.deepEqual(apiErrors, [], `API 5xx:\n${apiErrors.join("\n")}`);
  console.log(`✔ guidance intro verified — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
