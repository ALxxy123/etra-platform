import { expect, type Page, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";
import { ambassadorResponse } from "./ambassadorFixtures";

/** يملأ نموذج الانضمام بخطواته الأربع ويقف عند صفحة المراجعة. */
async function fillApplication(page: Page, { email }: { email?: string } = {}) {
  await page.getByLabel("الاسم الكامل").fill("سارة المطيري");
  if (email) await page.getByRole("textbox", { name: "البريد الإلكتروني *" }).fill(email);
  await page.getByLabel("رقم الجوال").fill("0551234567");
  await page.getByLabel("المدينة").fill("الرياض");
  await page.getByLabel("وضعك الحالي").selectOption("CREATOR");
  // خطوة لا تُتجاوز ناقصة
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "أكمل الحقول" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /أؤكد أن عمري/ })).toBeFocused();
  await page.getByText("أؤكد أن عمري ١٨ عاماً أو أكثر").click();
  await page.getByRole("button", { name: "التالي" }).click();

  const platforms = page.getByRole("group", { name: /أين ستشارك رابطك/ });
  await platforms.getByText("إكس (تويتر)").click();
  await platforms.getByText("سيرفرات ديسكورد").click();
  await page.getByLabel("رابط حسابك أو قناتك الرئيسية").fill("https://x.com/sara_dev");
  await page.getByLabel("روابط أخرى (اختياري)").fill("https://example.test/community");
  await page.getByRole("group", { name: /كم عدد من تصل/ }).getByText("٢٬٠٠٠ – ١٠٬٠٠٠").click();
  await page.getByRole("group", { name: /من هم جمهورك/ }).getByText("طلاب الجامعات").click();
  await page.getByRole("group", { name: /عن ماذا يتحدّث/ }).getByText("تطوير الويب").click();
  await page.getByRole("button", { name: "التالي" }).click();

  await page.getByRole("group", { name: /علاقتك بإترا/ }).getByText("درستُ في إترا من قبل").click();
  await page.getByRole("group", { name: /سبق لك العمل سفيراً/ }).getByText("لا", { exact: true }).click();
  await page
    .getByLabel("كيف ستعرّف جمهورك بإترا؟")
    .fill("سلسلة أسبوعية على X عن تعلّم الويب مع رابط المعسكر المناسب، ومشاركة في سيرفر الجامعة قبل كل دفعة.");
  await page.getByLabel("هدفك الشهري التقريبي").selectOption("G10_19");
  await page.getByLabel("الوقت المتاح أسبوعياً").selectOption("H3_5");
  await page
    .getByLabel("لماذا تريد أن تكون سفيراً لإترا؟")
    .fill("أشارك محتوى تقنياً وأثق بمعسكرات إترا وأريد التعريف بها.");
  await page.getByRole("button", { name: "التالي" }).click();
  await expect(page.getByRole("region", { name: "مراجعة: جمهورك وقنواتك" })).toContainText("https://x.com/sara_dev");
  await expect(page.getByRole("region", { name: "مراجعة: جمهورك وقنواتك" })).toContainText("https://example.test/community");
  await page.getByRole("button", { name: /^جمهورك وقنواتك/ }).click();
  await expect(page.getByLabel("رابط حسابك أو قناتك الرئيسية")).toHaveValue("https://x.com/sara_dev");
  await page.getByRole("button", { name: "التالي" }).click();
  await page.getByRole("button", { name: "التالي" }).click();
}

const EXPECTED_ANSWERS = {
  fullName: "سارة المطيري",
  phone: "0551234567",
  city: "الرياض",
  occupation: "CREATOR",
  isAdult: true,
  platforms: ["X", "DISCORD"],
  primaryLink: "https://x.com/sara_dev",
  followersRange: "R2K_10K",
  audienceTypes: ["UNIVERSITY"],
  topics: ["WEB"],
  etraRelation: "STUDIED",
  hasPriorExperience: false,
  monthlyGoal: "G10_19",
  weeklyHours: "H3_5",
  agreedTerms: true,
  agreedHonesty: true,
};

async function agreeAndSubmit(page: Page) {
  await page.getByText(/وأوافق عليها/).click();
  await page.getByText(/أتعهد بالترويج الصادق/).click();
  await page.getByRole("button", { name: "أرسل طلب الانضمام" }).click();
}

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

test("a visitor applies from the public page without an account", async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page);
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === "/ambassador-program") return PROGRAM;
    if (method === "POST" && path === "/ambassador-program/applications")
      return { id: "9f8e7d6c-0000-4000-8000-000000000001", status: "PENDING" };
    return undefined;
  });
  await page.goto("/ambassador-join");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("شارك ما تؤمن به");
  const ladder = page.getByRole("list", { name: "شرائح العمولة الشهرية" });
  await expect(ladder.getByRole("listitem")).toHaveCount(4);
  await expect(ladder).toContainText("٣٠ عملية فأكثر");
  await expect(page.getByRole("link", { name: "قدّم طلب الانضمام" })).toHaveAttribute("href", "#ambassador-apply");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "انضم كسفير" })).toBeVisible();

  await page.getByRole("link", { name: "قدّم طلب الانضمام" }).click();
  await expect(page.getByRole("heading", { name: "عرّفنا بك وبجمهورك" })).toBeVisible();
  await expect(page.getByRole("list", { name: "خطوات الطلب" }).getByText("خبرتك وخطتك")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("join-form.png") });
  await fillApplication(page, { email: "Sara@Example.test" });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("join-review.png"), fullPage: true });
  await agreeAndSubmit(page);
  await expect(page.getByRole("heading", { name: /وصلنا طلبك/ })).toBeVisible();
  await expect(page.getByText("9F8E7D6C")).toBeVisible();
  const body = calls.find((c) => c.path === "/ambassador-program/applications")?.body;
  expect(body).toMatchObject({ ...EXPECTED_ANSWERS, email: "Sara@Example.test" });
  // المسودّة تُمحى بعد الإرسال
  expect(await page.evaluate(() => localStorage.getItem("etra-ambassador-application-draft"))).toBeNull();
  expect(errors).toEqual([]);
});

test("a closed gate hides the form, the CTA and the footer link", async ({ page, context }, testInfo) => {
  await mockApi(context, ({ path }) => {
    if (path === "/ambassador-program") return { ...PROGRAM, open: false };
    if (path === "/settings/public")
      return { "registration.ambassadorOpen": false, "registration.ambassadorClosedNote": "نفتح الدفعة القادمة في نوفمبر." };
    return undefined;
  });
  await page.goto("/ambassador-join");
  const notice = page.getByRole("status", { name: "أُغلق استقبال طلبات السفراء مؤقتاً" });
  await expect(notice).toContainText("نفتح الدفعة القادمة في نوفمبر.");
  await expect(page.getByLabel("الاسم الكامل")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "قدّم طلب الانضمام" })).toHaveCount(0);
  await expect(page.getByText("استقبال الطلبات متوقف مؤقتاً")).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "انضم كسفير" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("join-closed.png"), fullPage: true });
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
  // البريد من الحساب — للقراءة فقط
  await expect(page.getByRole("textbox", { name: "البريد الإلكتروني" })).toHaveAttribute("readonly", "");
  await fillApplication(page);
  await agreeAndSubmit(page);
  await expect(page.getByRole("heading", { name: "طلبك قيد المراجعة" })).toBeVisible();
  const body = calls.find((c) => c.path === "/ambassadors/applications")?.body as Record<string, unknown>;
  expect(body).toMatchObject(EXPECTED_ANSWERS);
  expect(body).not.toHaveProperty("email");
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
  await page.getByLabel("رقم الآيبان (IBAN)").fill("SA04 8000 0000 6080 1016 7519");
  await expect(page.getByRole("button", { name: "حفظ بيانات الصرف" })).toBeDisabled();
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

const STRUCTURED_APPLICATION = {
  id: "11111111-2222-4333-8444-555555555555",
  fullName: "سارة المطيري",
  email: "sara@example.test",
  phone: "0551234567",
  city: "الرياض",
  isAdult: true,
  occupation: "CREATOR",
  platforms: ["X", "DISCORD", "YOUTUBE"],
  primaryLink: "https://x.com/sara_dev",
  otherLinks: "https://youtube.com/@sara",
  followersRange: "R10K_50K",
  audienceTypes: ["UNIVERSITY", "CAREER_SHIFT"],
  topics: ["WEB", "DATA"],
  etraRelation: "STUDIED",
  hasPriorExperience: true,
  priorExperience: "سفيرة لمنصة تعليمية لستة أشهر",
  promotionPlan: "سلسلة أسبوعية على X عن تعلّم الويب مع رابط المعسكر المناسب، ومقاطع قصيرة على يوتيوب.",
  monthlyGoal: "G10_19",
  weeklyHours: "H6_10",
  agreedTerms: true,
  channels: "https://x.com/sara_dev\nhttps://youtube.com/@sara",
  audienceSize: null,
  motivation: "أشارك يومياً محتوى عن تطوير الويب وأوصي بمعسكرات عملية.",
  status: "PENDING",
  reviewNote: null,
  shortlisted: false,
  rating: 0,
  internalNote: null,
  createdAt: "2026-10-03T09:00:00Z",
  user: null,
};

test("admin reviews a structured application: fit, triage, gate and approval", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  let gateOpen = true;
  const calls = await mockApi(context, ({ method, path, body }) => {
    if (path === "/ambassadors/admin/applications")
      return [
        STRUCTURED_APPLICATION,
        { ...STRUCTURED_APPLICATION, id: "legacy-1", fullName: "خالد العتيبي", email: "khaled@example.test",
          primaryLink: null, followersRange: null, platforms: [], audienceTypes: [], topics: [], occupation: null,
          channels: "حساب تقني على X", audienceSize: "٣٠٠٠", createdAt: "2026-09-01T09:00:00Z",
          user: { email: "khaled@example.test", role: "STUDENT", status: "ACTIVE", fullName: "خالد العتيبي" } },
      ];
    if (path === "/settings/admin" && method === "GET")
      return [
        { key: "registration.ambassadorOpen", value: gateOpen },
        { key: "registration.ambassadorClosedNote", value: "" },
      ];
    if (path === "/settings/admin" && method === "PATCH") {
      gateOpen = (body as Record<string, boolean>)["registration.ambassadorOpen"] ?? gateOpen;
      return [];
    }
    if (method === "PATCH" && path.endsWith("/triage")) return { ok: true };
    return undefined;
  });
  await page.goto("/admin/ambassadors");
  await expect(page.getByRole("button", { name: /طلبات الانضمام/ })).toContainText("٢");
  await page.getByRole("button", { name: /طلبات الانضمام/ }).first().click();

  const card = page.getByRole("article", { name: "طلب سارة المطيري" });
  await expect(card).toContainText("لا حساب بهذا البريد");
  await expect(card.locator(".aap-fit")).toContainText("ملاءمة عالية");
  await expect(card.getByRole("link", { name: "https://x.com/sara_dev" })).toHaveAttribute("rel", /noopener/);
  await card.getByText("كامل الإجابات ومؤشر الملاءمة").click();
  await expect(card).toContainText("سفيرة لمنصة تعليمية لستة أشهر");
  await expect(card).toContainText("موظفون يريدون التحوّل للتقنية");
  await expect(page.getByRole("article", { name: "طلب خالد العتيبي" })).toContainText("نموذج قديم");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("admin-applications.png"), fullPage: true });

  // التقييم الداخلي
  await card.getByRole("button", { name: "٤ من ٥" }).click();
  await card.getByRole("button", { name: "رشّح للقبول" }).click();
  await expect(card.getByRole("button", { name: "مرشّح" })).toHaveAttribute("aria-pressed", "true");
  const triage = calls.filter((c) => c.path.endsWith("/triage")).map((c) => c.body);
  expect(triage).toEqual([{ rating: 4 }, { shortlisted: true }]);

  await page.getByLabel("الترتيب").selectOption("oldest");
  await expect(page.getByRole("article").first()).toHaveAttribute("aria-label", "طلب خالد العتيبي");
  await page.getByLabel("الملاءمة").selectOption("HIGH");
  await expect(page.getByRole("article")).toHaveCount(1);

  // فتح النموذج وإغلاقه من مكان المراجعة نفسه
  const gate = page.getByRole("region", { name: "حالة نموذج الانضمام" });
  await expect(gate).toContainText("نموذج الانضمام مفتوح");
  await gate.getByLabel("رسالة الإغلاق").fill("نفتح الدفعة القادمة في نوفمبر.");
  await gate.getByRole("button", { name: "إغلاق النموذج" }).click();
  await expect(gate).toContainText("نموذج الانضمام مغلق");
  expect(calls.find((c) => c.path === "/settings/admin" && c.method === "PATCH")?.body).toEqual({
    "registration.ambassadorOpen": false,
    "registration.ambassadorClosedNote": "نفتح الدفعة القادمة في نوفمبر.",
  });

  await expect(card.getByRole("button", { name: "اعتذار" })).toBeDisabled();
  await card.getByRole("button", { name: "قبول سفيراً" }).click();
  await expect
    .poll(() => calls.find((c) => c.method === "PATCH" && c.path === `/ambassadors/admin/applications/${STRUCTURED_APPLICATION.id}`)?.body)
    .toEqual({ decision: "APPROVED" });
  expect(errors).toEqual([]);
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

test("admin runs the program from one screen: summary, filters, export and confirmed payouts", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  const now = new Date().toISOString();
  const calls = await mockApi(context, ({ path }) => {
    if (path === "/ambassadors/admin/applications")
      return [
        { id: "a1", fullName: "نورة القحطاني", phone: null, city: "جدة", channels: "قناة يوتيوب تقنية", audienceSize: null,
          motivation: "أقدّم شروحات برمجة وأحب أوصي بمعسكرات عملية.", status: "PENDING", reviewNote: null, createdAt: now,
          user: { email: "noura@example.test", role: "STUDENT", fullName: "نورة القحطاني" } },
      ];
    if (path === "/ambassadors/admin/overview")
      return [
        { id: "p1", code: "ETRA7F3A21", isActive: true, createdAt: now, user: { fullName: "سارة المطيري", email: "sara@example.test", role: "STUDENT" },
          monthSales: 12, monthTierAmount: 150, totalSales: 31, earned: 525, paid: 300, available: 225, bankComplete: true },
        { id: "p2", code: "ETRA11AA22", isActive: false, createdAt: now, user: { fullName: "خالد العتيبي", email: "khaled@example.test", role: "MENTOR" },
          monthSales: 3, monthTierAmount: 0, totalSales: 3, earned: 0, paid: 0, available: 0, bankComplete: false },
      ];
    if (path === "/ambassadors/admin/sales")
      return [
        { id: "s1", period: now.slice(0, 7), paidAt: now, amount: 400, status: "ACTIVE", courseTitle: "معسكر تطوير الويب",
          ambassador: { code: "ETRA7F3A21", user: { fullName: "سارة المطيري" } }, buyer: { fullName: "فهد السبيعي", email: "fahad@example.test" } },
        { id: "s2", period: now.slice(0, 7), paidAt: now, amount: 300, status: "VOIDED", courseTitle: "معسكر تحليل البيانات",
          ambassador: { code: "ETRA11AA22", user: { fullName: "خالد العتيبي" } }, buyer: { fullName: "ريم الحربي", email: "reem@example.test" } },
      ];
    if (path === "/ambassadors/admin/payouts")
      return [
        { id: "11111111-2222-4333-8444-666666666666", amount: "225.00", status: "PENDING", reference: null, note: null,
          accountName: "سارة المطيري", bankName: "الراجحي", iban: "SA0380000000608010167519", createdAt: now,
          ambassador: { code: "ETRA7F3A21", user: { fullName: "سارة المطيري", email: "sara@example.test" } } },
      ];
    return undefined;
  });
  await page.goto("/admin/ambassadors");
  const kpis = page.getByRole("region", { name: "ملخص البرنامج" });
  await expect(kpis.getByRole("button", { name: /سفراء نشطون/ })).toContainText("١");
  await expect(kpis.getByRole("button", { name: /طلبات صرف مفتوحة/ })).toContainText("٢٢٥");
  await expect(page.getByRole("region", { name: "يحتاج إجراءً" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "متصدرو الشهر" })).toContainText("سارة المطيري");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("admin-overview.png"), fullPage: true });

  await kpis.getByRole("button", { name: /سفراء نشطون/ }).click();
  await page.getByLabel("حالة السفير").selectOption("suspended");
  await expect(page.getByRole("status").filter({ hasText: "سفير" })).toContainText("١");
  await expect(page.getByRole("cell", { name: /^خالد العتيبي/ })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "تصدير" }).click();
  expect((await download).suggestedFilename()).toMatch(/^etra-ambassadors-/);

  await page.getByRole("button", { name: /^العمليات/ }).click();
  await page.getByLabel("حالة العملية").selectOption("VOIDED");
  await expect(page.getByRole("cell", { name: /ريم الحربي/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /فهد السبيعي/ })).toHaveCount(0);

  await page.getByRole("button", { name: /طلبات الصرف/ }).first().click();
  await expect(page.getByText("SA0380000000608010167519")).toBeVisible();
  await page.getByLabel(/مرجع أو سبب لطلب/).fill("TRX-777");
  await page.getByRole("button", { name: "تم التحويل" }).click();
  // خطوة تأكيد قبل الإرسال — لا تحويل بنقرة واحدة
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  await page.getByRole("button", { name: /تأكيد: حُوّل بمرجع TRX-777/ }).click();
  await expect
    .poll(() => calls.find((c) => c.method === "PATCH")?.path)
    .toBe("/ambassadors/admin/payouts/11111111-2222-4333-8444-666666666666/paid");
  expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ reference: "TRX-777" });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("admin-payouts.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("admin distinguishes an accepted mentor membership from the account role", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  await mockApi(context, ({ path }) => {
    if (path === "/ambassadors/admin/overview")
      return [
        {
          id: "member-mentor",
          code: "ETRATEST123",
          isActive: true,
          createdAt: "2026-10-04T09:00:00Z",
          user: {
            fullName: "أحمد مباركي",
            email: "mentor@example.test",
            role: "MENTOR",
          },
          membershipSource: "APPLICATION",
          approvedAt: "2026-10-04T09:00:00Z",
          monthSales: 0,
          monthTierAmount: 0,
          totalSales: 0,
          earned: 0,
          paid: 0,
          available: 0,
          bankComplete: false,
        },
      ];
    return undefined;
  });
  await page.goto("/admin/ambassadors");
  await page.getByRole("button", { name: /^السفراء/ }).click();
  await expect(
    page.getByRole("columnheader", { name: "دور الحساب الأساسي" }),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "اعتماد العضوية" }),
  ).toBeVisible();
  await expect(page.getByText("طلب مقبول", { exact: true })).toBeVisible();
  await expect(
    page.getByText("mentor@example.test", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "مرشد", exact: true }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("admin-membership.png"), fullPage: true });
});
