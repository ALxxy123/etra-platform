// Run against a local server for the web app:
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs & ADMIN_TX_TEST_URL=http://127.0.0.1:4199 node scripts/verify-admin-transactions.mjs
// API fixtures are intercepted in an isolated browser; no real accounts or writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.ADMIN_TX_TEST_URL ?? "http://127.0.0.1:4173";
assert.ok(
  ["localhost", "127.0.0.1"].includes(new URL(origin).hostname),
  "Use a local development server",
);

const now = Date.now();
const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();
const camp = { id: "c1", title: "معسكر إترا لبناء المنتجات الرقمية بالذكاء الاصطناعي", slug: "ai" };
const base = {
  currency: "SAR",
  type: "ONE_TIME",
  refundedAt: null,
  studentDiscountAmount: null,
  offlineReference: null,
  settlementPending: false,
  subscription: null,
  invoice: null,
  coupon: null,
  course: camp,
};
const abdullah = { id: "u1", fullName: "abdullah s", email: "abdullah@example.test", phone: "0551234567" };
const shatha = { id: "u2", fullName: "شذا", email: "shatha@example.test", phone: null };
const payments = [
  { ...base, id: "e97f2503-0000-4000-8000-000000000001", amount: "85.00", originalAmount: "100.00", discountAmount: "15.00", coupon: { code: "ET96" }, status: "PENDING", provider: "STREAMPAY", createdAt: ago(10), paidAt: null, moyasarPaymentId: "link_a", accessGrantedAt: null, user: abdullah },
  { ...base, id: "3f5f1b9a-0000-4000-8000-000000000002", amount: "85.00", originalAmount: "100.00", discountAmount: "15.00", coupon: { code: "ET96" }, status: "PENDING", provider: "STREAMPAY", createdAt: ago(300), paidAt: null, moyasarPaymentId: "link_b", accessGrantedAt: null, user: abdullah },
  { ...base, id: "5c94ce35-0000-4000-8000-000000000003", amount: "68.00", originalAmount: "80.00", discountAmount: null, studentDiscountAmount: "12.00", status: "PENDING", provider: "STREAMPAY", createdAt: ago(900), paidAt: null, moyasarPaymentId: "link_c", accessGrantedAt: null, user: shatha },
  { ...base, id: "9a1d77c0-0000-4000-8000-000000000004", amount: "100.00", originalAmount: "100.00", discountAmount: null, status: "PAID", provider: "STREAMPAY", createdAt: ago(2000), paidAt: ago(1999), moyasarPaymentId: "link_d", accessGrantedAt: ago(1999), invoice: { number: "INV-2026-0042" }, user: { id: "u3", fullName: "غالية الطويرقي", email: "ghalia@example.test", phone: "+966500000000" } },
  { ...base, id: "b21c0f11-0000-4000-8000-000000000005", amount: "100.00", originalAmount: "100.00", discountAmount: null, status: "PAID", provider: "TABBY", createdAt: ago(3000), paidAt: ago(2990), moyasarPaymentId: "tabby_1", accessGrantedAt: ago(2990), user: { id: "u4", fullName: "ريم", email: "reem@example.test", phone: null } },
  { ...base, id: "d0f3aa42-0000-4000-8000-000000000006", amount: "90.00", originalAmount: "90.00", discountAmount: null, status: "FAILED", provider: "STREAMPAY", createdAt: ago(4000), paidAt: null, moyasarPaymentId: "link_f", accessGrantedAt: null, user: { id: "u5", fullName: "سارة", email: "sara@example.test", phone: null } },
  { ...base, id: "f7e6d5c4-0000-4000-8000-000000000007", amount: "100.00", originalAmount: "100.00", discountAmount: null, status: "REFUNDED", provider: "OFFLINE", createdAt: ago(9000), paidAt: ago(9000), refundedAt: ago(5000), moyasarPaymentId: null, offlineReference: "TRX-88812", accessGrantedAt: ago(9000), user: { id: "u6", fullName: "محمد", email: "mohammed@example.test", phone: null } },
];
const requested = [];

function page(url) {
  const status = url.searchParams.get("status");
  const q = (url.searchParams.get("q") ?? "").toLowerCase();
  const inScope = payments.filter(
    (p) => !q || p.user.fullName.toLowerCase().includes(q) || p.user.email.includes(q),
  );
  const items = inScope.filter((p) => !status || p.status === status);
  const counts = { PENDING: 0, PAID: 0, FAILED: 0, REFUNDED: 0 };
  const amounts = { PENDING: 0, PAID: 0, FAILED: 0, REFUNDED: 0 };
  for (const p of inScope) {
    counts[p.status] += 1;
    amounts[p.status] += Number(p.amount);
  }
  return { items, total: items.length, page: 1, pageSize: 50, totalPages: 1, stats: { counts, amounts } };
}

function detail(id) {
  const p = payments.find((item) => item.id === id);
  const attempts = payments
    .filter((item) => item.user.id === p.user.id)
    .map(({ id, status, provider, amount, createdAt, paidAt }) => ({ id, status, provider, amount, createdAt, paidAt }))
    .reverse();
  return {
    ...p,
    receiptSentAt: p.paidAt,
    accessRevokedAt: null,
    mentorShareAmount: p.status === "PAID" ? "30.00" : null,
    offlineTransferredAt: null,
    user: { ...p.user, createdAt: ago(60 * 24 * 20) },
    coupon: p.coupon ? { ...p.coupon, type: "PERCENT", value: "15" } : null,
    invoice: p.invoice ? { ...p.invoice, issuedAt: p.paidAt, total: p.amount } : null,
    refundAudits: [],
    manualAudits: [],
    attempts,
    diagnosis: {
      code: "ABANDONED",
      tone: "warning",
      title: "لم يُكمل العميل الدفع",
      detail:
        "لم يصل من البوابة إشعار نجاح ولا فشل — في الغالب لم يُرسِل العميل الدفع من نموذج البوابة (أغلق النافذة، أو تعثّر Apple Pay أو التحقّق البنكي)، فلم يُحصَّل مال. حاول العميل مرة أخرى بعدها ولم ينجح.",
    },
  };
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
const errors = [];
const tab = await context.newPage();
tab.on("pageerror", (error) => errors.push(error.message));
await context.addInitScript(() => {
  sessionStorage.setItem("etra-auth", "1");
  sessionStorage.setItem("etra-access-token", "local-test-fixture");
  sessionStorage.setItem(
    "etra-user",
    JSON.stringify({ id: "admin", fullName: "أدمن التجربة", email: "admin@example.test", role: "ADMIN" }),
  );
  localStorage.setItem("etra-role", "admin");
});
await tab.route("**/api/**", async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname.replace(/^\/api/, "");
  let data = [];
  if (path === "/payments/admin/page") {
    requested.push(url.search);
    data = page(url);
  } else if (path.startsWith("/payments/admin/") && path.split("/").length === 4) {
    data = detail(path.split("/")[3]);
  }
  await route.fulfill({ json: { success: true, data } });
});

const out = "output/admin-transactions";
try {
  await mkdir(out, { recursive: true });
  await tab.goto(`${origin}/admin/transactions`);
  await tab.getByRole("heading", { name: "المعاملات", exact: true }).waitFor();
  await tab.getByText("abdullah@example.test").first().waitFor();
  assert.equal(await tab.locator("tbody tr").count(), payments.length);
  assert.equal(await tab.locator(".txn-card").count(), payments.length);
  // الحديثة «قيد الدفع» والقديمة «لم تكتمل»، والمكرّرة معلَّمة.
  await tab.getByText("قيد الدفع").first().waitFor();
  await tab.getByText("محاولتان لنفس المنتج").first().waitFor();

  for (const width of [1440, 768, 390]) {
    await tab.setViewportSize({ width, height: 1000 });
    await tab.screenshot({ path: `${out}/list-${width}.png`, fullPage: true });
    // ما يتجاوز عرض الشاشة خارج حاوية تمرير — العنصر المسؤول لا مجرّد «نعم/لا».
    const offenders = await tab.evaluate(() => {
      const W = window.innerWidth;
      const found = [];
      for (const el of document.querySelectorAll("body *")) {
        const box = el.getBoundingClientRect();
        if (!box.width || (box.left >= -1 && box.right <= W + 1)) continue;
        if (el.closest(".dash-drawer")) continue; // الدرج مطويّ خارج الشاشة عمداً
        let clipped = false;
        for (let a = el.parentElement; a; a = a.parentElement) {
          if (["auto", "scroll", "hidden"].includes(getComputedStyle(a).overflowX)) {
            clipped = a.getBoundingClientRect().right <= W + 1 && a.getBoundingClientRect().left >= -1;
            break;
          }
        }
        if (!clipped) found.push(`${el.tagName}.${el.className} [${Math.round(box.left)},${Math.round(box.right)}]`);
      }
      return found.slice(0, 8);
    });
    assert.deepEqual(offenders, [], `page overflows horizontally at ${width}`);
    const scroll = await tab.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(scroll[0] <= scroll[1], `scrollWidth ${scroll[0]} > viewport ${scroll[1]} at ${width}`);
  }
  await tab.setViewportSize({ width: 1440, height: 1050 });

  // التبويب يُرسل الحالة للخادم.
  await tab.getByRole("tab", { name: /لم تكتمل/ }).click();
  await tab.waitForFunction(() => document.querySelectorAll("tbody tr").length === 3);
  assert.ok(requested.at(-1).includes("status=PENDING"));

  // التفاصيل.
  await tab.getByRole("button", { name: "التفاصيل" }).nth(1).click();
  await tab.getByRole("dialog").getByText("لم يُكمل العميل الدفع").waitFor();
  for (const width of [1440, 768, 390]) {
    await tab.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await tab.screenshot({ path: `${out}/detail-${width}.png` });
  }
  assert.deepEqual(errors, []);
  console.log(`PASS: list, status tab, detail. requests=${requested.length}`);
} finally {
  await browser.close();
}
