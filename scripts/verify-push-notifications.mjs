// Visual + behavioural check for 1.90.0 (phone notifications):
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs & PUSH_TEST_URL=http://127.0.0.1:4199 node scripts/verify-push-notifications.mjs
// API fixtures are intercepted in an isolated browser; no real accounts, devices or writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.PUSH_TEST_URL ?? "http://127.0.0.1:4173";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local development server");

const people = [
  { id: "11111111-1111-4111-8111-111111111111", fullName: "أحمد الطالب", email: "ahmed@example.test", role: "STUDENT", status: "ACTIVE" },
  { id: "22222222-2222-4222-8222-222222222222", fullName: "أحمد المرشد", email: "ahmed.mentor@example.test", role: "MENTOR", status: "ACTIVE" },
];
const sent = [];
const out = "output/push-notifications";
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const errors = [];

async function open(width, path) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 900 : 1000 } });
  await context.grantPermissions(["notifications"], { origin });
  await context.addInitScript(() => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem("etra-user", JSON.stringify({ id: "admin-1", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" }));
    localStorage.setItem("etra-role", "admin");
    // Headless Chromium hard-denies notifications even after grantPermissions.
    if (typeof Notification !== "undefined") Object.defineProperty(Notification, "permission", { get: () => "granted" });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${width} ${path}: ${error.message}`));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const api = url.pathname.replace(/^\/api/, "");
    let data = [];
    if (api === "/users") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const items = people.filter((p) => p.fullName.includes(q) || p.email.includes(q));
      data = { items, total: items.length, page: 1, pageSize: 8, totalPages: 1 };
    } else if (api === "/notifications/browser-push" || api === "/notifications/browser-push/status") {
      data = { publicKey: "A".repeat(87), active: true, devices: 2 };
    } else if (api === "/notifications/browser-push/test") {
      data = { devices: 1, delivered: 1, removed: 0, failed: 0 };
    } else if (api === "/notifications/admin/send") {
      sent.push(JSON.parse(route.request().postData() ?? "{}"));
      data = { recipients: 2, skipped: 0, notified: 2, withDevices: 1, emailed: 2, emailFailed: 0 };
    }
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(`${origin}${path}`);
  return { page, context };
}

async function noOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: horizontal overflow ${overflow}px`);
}

try {
  for (const width of [390, 768, 1440]) {
    // Admin: send a direct notification.
    const { page, context } = await open(width, "/admin/send-notification");
    await page.getByRole("heading", { name: "إرسال إشعار" }).first().waitFor();
    await page.getByLabel("ابحث بالاسم أو البريد").fill("أحمد");
    await page.getByRole("button", { name: /أحمد الطالب/ }).click();
    await page.getByLabel("ابحث بالاسم أو البريد").fill("أحمد");
    await page.getByRole("button", { name: /أحمد المرشد/ }).click();
    await page.getByLabel("العنوان").fill("موعد الجلسة تغيّر");
    await page.getByLabel("النص").fill("الجلسة القادمة صارت الساعة ٨ مساءً بدل ٧. نراك هناك!");
    await page.getByLabel("رابط داخل المنصة (اختياري)").fill("/student/bootcamps");
    await page.getByLabel("أرسله بالبريد أيضاً").check();
    await page.screenshot({ path: `${out}/admin-send-${width}.png`, fullPage: true });
    await noOverflow(page, `admin ${width}`);
    await page.getByRole("button", { name: /^أرسل إلى/ }).click();
    await page.getByRole("status").filter({ hasText: "وصل الإشعار داخل المنصة" }).waitFor();
    await page.screenshot({ path: `${out}/admin-sent-${width}.png`, fullPage: true });
    await context.close();

    // Any role: enable/test page.
    const install = await open(width, "/install-app");
    await install.page.getByRole("heading", { name: "إشعارات الجوال" }).waitFor();
    await install.page.waitForTimeout(1500);
    await install.page.screenshot({ path: `${out}/install-before-${width}.png`, fullPage: true });
    await install.page.getByRole("button", { name: "أرسل إشعاراً تجريبياً" }).click();
    await install.page.getByRole("status").filter({ hasText: "أُرسل الإشعار التجريبي" }).waitFor();
    await install.page.screenshot({ path: `${out}/install-${width}.png`, fullPage: true });
    await noOverflow(install.page, `install ${width}`);
    await install.context.close();
  }
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], {
    userIds: people.map((p) => p.id),
    title: "موعد الجلسة تغيّر",
    message: "الجلسة القادمة صارت الساعة ٨ مساءً بدل ٧. نراك هناك!",
    link: "/student/bootcamps",
    sendEmail: true,
  });
  assert.deepEqual(errors, []);
  console.log(`OK — screenshots in ${out}`);
} finally {
  await browser.close();
}
