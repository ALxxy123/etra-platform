// Run against a local server for the web app:
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs & ADMIN_USERS_TEST_URL=http://127.0.0.1:4199 node scripts/verify-admin-users.mjs
// API fixtures are intercepted in an isolated browser; no real accounts or writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.ADMIN_USERS_TEST_URL ?? "http://127.0.0.1:4173";
assert.ok(
  ["localhost", "127.0.0.1"].includes(new URL(origin).hostname),
  "Use a local development server",
);

const ROLES = ["STUDENT", "STUDENT", "STUDENT", "MENTOR", "AMBASSADOR"];
const users = Array.from({ length: 187 }, (_, i) => ({
  id: `user-${i + 1}`,
  fullName: i === 150 ? "مستخدم بعد المئة" : `مستخدم ${i + 1}`,
  email: `user${i + 1}@example.test`,
  role: i === 0 ? "ADMIN" : ROLES[i % ROLES.length],
  status: "ACTIVE",
  loginOtpExemptAt: null,
}));
const requested = [];

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
});
const errors = [];
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
await context.addInitScript(() => {
  sessionStorage.setItem("etra-auth", "1");
  sessionStorage.setItem("etra-access-token", "local-test-fixture");
  sessionStorage.setItem(
    "etra-user",
    JSON.stringify({
      id: "user-1",
      fullName: "أدمن التجربة",
      email: "admin@example.test",
      role: "ADMIN",
    }),
  );
  localStorage.setItem("etra-role", "admin");
  if (location.pathname === "/") history.replaceState(null, "", "/admin/users");
});
await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname.replace(/^\/api/, "");
  let data = [];
  if (path === "/users") {
    requested.push(url.search);
    const p = Number(url.searchParams.get("page") ?? 1);
    const size = Math.min(100, Number(url.searchParams.get("pageSize") ?? 20));
    const role = url.searchParams.get("role");
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const matched = users.filter(
      (u) =>
        (!role || u.role === role) &&
        (!q ||
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)),
    );
    data = {
      items: matched.slice((p - 1) * size, p * size),
      total: matched.length,
      page: p,
      pageSize: size,
      totalPages: Math.ceil(matched.length / size),
    };
  }
  await route.fulfill({ json: { success: true, data } });
});

const rows = () => page.locator("tbody tr");

try {
  await page.goto(`${origin}/admin/users`);
  await mkdir("output/admin-users", { recursive: true });
  await page.getByRole("heading", { name: "جميع المستخدمين" }).waitFor();
  await page.getByText("صفحة ١ من ٤").waitFor();
  assert.equal(await rows().count(), 50);

  await mkdir("output/admin-users", { recursive: true });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({
      path: `output/admin-users/page1-${width}.png`,
      fullPage: false,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1050 });

  // الصفحة الأخيرة تُظهر من كان مخفياً بعد المئة.
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole("button", { name: "التالي" }).click();
  }
  await page.getByText("صفحة ٤ من ٤").waitFor();
  assert.equal(await rows().count(), 37);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.screenshot({ path: "output/admin-users/last-page-1440.png" });
  assert.ok(await page.getByRole("button", { name: "التالي" }).isDisabled());

  // الدور يُرسل للخادم ويعيد الترقيم للصفحة الأولى.
  await page.getByRole("button", { name: "المرشدون" }).click();
  await page.getByText("user4@example.test").waitFor();
  assert.ok(requested.at(-1).includes("role=MENTOR"));
  assert.ok(requested.at(-1).includes("page=1"));
  assert.equal(
    await page.getByRole("navigation", { name: "صفحات المستخدمين" }).count(),
    0,
  );

  // البحث يجد مستخدماً بعد المئة الأولى.
  await page.getByRole("button", { name: "الكل" }).click();
  await page.getByLabel("بحث بالاسم أو البريد").fill("بعد المئة");
  await page.getByRole("button", { name: "بحث", exact: true }).click();
  await page.getByText("user151@example.test").waitFor();
  assert.equal(await rows().count(), 1);
  await page.screenshot({ path: "output/admin-users/search-1440.png" });
  await page.getByRole("button", { name: "مسح البحث" }).click();
  await page.getByText("صفحة ١ من ٤").waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  assert.deepEqual(errors, []);
  console.log(
    `PASS: 187 users across 4 pages, role filter + search hit the server, last page reachable. mobile page overflow=${overflow}`,
  );
} finally {
  await browser.close();
}
