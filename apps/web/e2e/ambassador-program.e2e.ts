import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";
import { ambassadorResponse } from "./ambassadorFixtures";

const PROGRAM = {
  open: true,
  minPayout: 100,
  refundWindowDays: 3,
  tiers: [
    { minSales: 5, amount: 75 },
    { minSales: 10, amount: 150 },
    { minSales: 20, amount: 300 },
    { minSales: 30, amount: 450 },
  ],
};

const DASHBOARD = {
  code: "ETRA7F3A21",
  isActive: true,
  tiers: PROGRAM.tiers,
  minPayout: 100,
  refundWindowDays: 3,
  currentPeriod: {
    period: "2026-10",
    qualifiedSales: 7,
    tierAmount: 75,
    nextTier: { minSales: 10, amount: 150, remaining: 3 },
    settlesAt: "2026-11-03T21:00:00.000Z",
  },
  pendingPeriod: {
    period: "2026-09",
    qualifiedSales: 12,
    tierAmount: 150,
    settlesAt: "2026-10-03T21:00:00.000Z",
  },
  totals: { activeSales: 31, voidedSales: 1, legacyReferrals: 0 },
  balance: { earned: 525, paid: 300, inFlight: 0, available: 225 },
  bank: { accountName: null, bankName: null, iban: null, complete: false },
};

test("public program page shows live tiers and leads to applying", async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page);
  await mockApi(context, ({ path }) => (path === "/ambassador-program" ? PROGRAM : undefined));
  await page.goto("/ambassador-join");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("شارك ما تؤمن به");
  const ladder = page.getByRole("list", { name: "شرائح العمولة الشهرية" });
  await expect(ladder.getByRole("listitem")).toHaveCount(4);
  await expect(ladder).toContainText("٣٠ عملية فأكثر");
  await expect(page.getByRole("link", { name: "انضم كسفير الآن" })).toHaveAttribute(
    "href",
    `/register?next=${encodeURIComponent("/student/ambassador")}`,
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("join.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("a referral link is remembered until checkout", async ({ page, context }) => {
  await mockApi(context, () => undefined);
  await page.goto("/?ref=etra7f3a21");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("etra-ref")))
    .toContain("ETRA7F3A21");
});

test("a student applies, then sees the review state", async ({ page, context }) => {
  await signIn(context, "STUDENT");
  let applied = false;
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === "/ambassadors/me")
      return {
        isAmbassador: false,
        suspended: false,
        code: null,
        programOpen: true,
        application: applied
          ? { id: "a1", status: "PENDING", reviewNote: null, createdAt: "2026-10-04T09:00:00Z" }
          : null,
      };
    if (method === "POST" && path === "/ambassadors/applications") {
      applied = true;
      return { id: "a1" };
    }
    return undefined;
  });
  await page.goto("/student/ambassador");
  await page.getByLabel("أين ستشارك رابطك؟").fill("حسابي على X ومجتمع ديسكورد للمطوّرين");
  await page
    .getByLabel("لماذا تريد أن تكون سفيراً لإترا؟")
    .fill("أشارك محتوى تقنياً وأثق بمعسكرات إترا وأريد التعريف بها.");
  await page.getByLabel("الاسم الكامل").fill("طالبة التجربة");
  await page.getByRole("button", { name: "أرسل طلب الانضمام" }).click();
  await expect(page.getByRole("heading", { name: "طلبك قيد المراجعة" })).toBeVisible();
  expect(calls.find((c) => c.path === "/ambassadors/applications")?.body).toMatchObject({
    fullName: "طالبة التجربة",
    channels: "حسابي على X ومجتمع ديسكورد للمطوّرين",
  });
});

test("an accepted ambassador sees progress, shares, and adds bank details", async ({ page, context }, testInfo) => {
  await signIn(context, "STUDENT");
  const errors = collectPageErrors(page);
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === "/ambassadors/me")
      return { isAmbassador: true, suspended: false, code: DASHBOARD.code, programOpen: true, application: null };
    if (path === "/ambassadors/dashboard") return DASHBOARD;
    if (method === "PUT" && path === "/ambassadors/bank-details") return { saved: true };
    return undefined;
  });
  await page.goto("/student/ambassador");
  await expect(page.getByRole("textbox", { name: "نسخ الرابط" })).toHaveValue(/\?ref=ETRA7F3A21$/);
  await expect(page.getByText(/لتصل إلى عمولة/)).toContainText("٣ عمليات");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
  await expect(page.getByText("شريحتك الآن")).toBeVisible();
  await expect(page.getByRole("button", { name: "اطلب صرف رصيدي" })).toBeDisabled();
  await expect(page.getByText("أضف بيانات حسابك البنكي أولاً.")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("ambassador-overview.png"), fullPage: true });

  await page.getByRole("button", { name: "أضف حسابك البنكي" }).click();
  await page.getByLabel("اسم صاحب الحساب كما في البنك").fill("طالبة التجربة");
  await page.getByLabel("اسم البنك").fill("الراجحي");
  await page.getByLabel("رقم الآيبان (IBAN)").fill("SA12");
  await expect(page.getByText("رقم الآيبان غير مكتمل أو غير صحيح")).toBeVisible();
  await page.getByLabel("رقم الآيبان (IBAN)").fill("SA03 8000 0000 6080 1016 7519");
  await page.getByRole("button", { name: "حفظ بيانات الصرف" }).click();
  await expect(page.getByRole("status").filter({ hasText: "حُفظت" })).toBeVisible();
  expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
    iban: "SA03 8000 0000 6080 1016 7519",
    bankName: "الراجحي",
  });
  await expectNoHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test("admin approves an application from the program screen", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  const calls = await mockApi(context, ({ path }) => {
    if (path === "/ambassadors/admin/applications")
      return [
        {
          id: "11111111-2222-4333-8444-555555555555",
          fullName: "سارة المطيري",
          phone: "0551234567",
          city: "الرياض",
          channels: "حساب تقني على X (١٢ ألف متابع)",
          audienceSize: "١٢٠٠٠",
          motivation: "أشارك يومياً محتوى عن تطوير الويب وأوصي بمعسكرات عملية.",
          status: "PENDING",
          reviewNote: null,
          createdAt: "2026-10-03T09:00:00Z",
          user: { email: "sara@example.test", role: "STUDENT", fullName: "سارة المطيري" },
        },
      ];
    return undefined;
  });
  await page.goto("/admin/ambassadors");
  await expect(page.getByRole("heading", { name: "سارة المطيري" })).toBeVisible();
  await expect(page.getByRole("button", { name: "اعتذار" })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("admin.png"), fullPage: true });
  await page.getByRole("button", { name: "قبول وإنشاء رمز" }).click();
  await expect
    .poll(() => calls.find((c) => c.method === "PATCH")?.body)
    .toEqual({ decision: "APPROVED" });
});

test("an ambassador account gets the full workspace with charts, filters and a tab bar", async ({ page, context }, testInfo) => {
  await signIn(context, "AMBASSADOR");
  const errors = collectPageErrors(page);
  await mockApi(context, ({ path, method }) => ambassadorResponse(path, method));
  await page.goto("/ambassador");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/مرحباً/);
  await expect(page.getByRole("img", { name: /العمليات شهرياً/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "أحدث العمليات" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByText(/يوماً على نهاية الشهر|اليوم الأخير/)).toBeVisible();
  // كل الخطوات الأولى منجزة في البيانات — لا لوحة بداية
  await expect(page.getByRole("region", { name: "خطوات البداية" })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  if (testInfo.project.name === "mobile") {
    const bar = page.getByRole("navigation", { name: "التنقل السريع" });
    await bar.getByRole("link", { name: "العمولات" }).click();
  } else {
    await page.locator(".dash-sidebar > nav").getByRole("link", { name: "العمولات والصرف" }).click();
  }
  await expect(page).toHaveURL(/\/ambassador\/earnings$/);
  await expect(page.getByRole("button", { name: /عرض المزيد/ })).toBeVisible();
  await page.getByLabel("تصفية العمليات بالشهر").selectOption("2026-09");
  await expect(page.getByRole("status").filter({ hasText: "سبتمبر" })).toContainText("١١ عملية محتسبة");
  await expect(page.getByRole("button", { name: /عرض المزيد/ })).toBeVisible();
  await page.goto("/ambassador/links");
  await expect(page.getByRole("button", { name: /نسخ رسالة/ })).toHaveCount(3);
  await expect(page.getByRole("link", { name: /مشاركة .* عبر واتساب/ })).toHaveAttribute("href", /wa\.me/);
  await expectNoHorizontalOverflow(page);
  expect(errors).toEqual([]);
});
