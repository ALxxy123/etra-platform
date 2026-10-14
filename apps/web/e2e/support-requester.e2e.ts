import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

function person(role = "STUDENT") {
  return {
    id: "person-1",
    fullName: "سارة الدعم",
    email: "sara@example.test",
    phone: "+966500000000",
    avatarUrl: null,
    bio: "أتعلم تطوير الويب",
    role,
    status: "ACTIVE",
    createdAt: "2026-01-01T12:00:00Z",
    updatedAt: "2026-10-14T12:00:00Z",
    deletedAt: null,
    lastLoginAt: "2026-10-14T09:00:00Z",
    emailVerifiedAt: "2026-01-01T12:05:00Z",
    studentEmail: "sara@university.test",
    studentUniversity: { id: "university", name: "جامعة التجربة" },
    studentVerifiedAt: "2026-01-01T12:00:00Z",
    studentVerifiedUntil: "2027-01-01T12:00:00Z",
    studentVerificationMethod: "UNIVERSITY_EMAIL",
    assignedMentors: [{ mentor: { id: "mentor", fullName: "مرشد التجربة" } }],
    mentorProfile:
      role === "MENTOR"
        ? {
            title: "مرشد تطوير الويب",
            specialization: "البرمجة",
            expertise: ["React"],
            hiredAt: "2026-01-01T12:00:00Z",
            deletedAt: null,
          }
        : null,
    ambassadorProfile:
      role === "AMBASSADOR"
        ? {
            code: "ETRA123",
            isActive: true,
            totalEarnings: 250,
            commissionPerSubscription: 15,
            payoutAccountName: "سارة الدعم",
            payoutBankName: "بنك التجربة",
            payoutIban: "SA0000000000000000000000",
            deletedAt: null,
            _count: { referrals: 2, sales: 3, payouts: 1 },
          }
        : null,
    wallet:
      role !== "STUDENT"
        ? { balance: 250, currency: "SAR", _count: { transactions: 1 } }
        : null,
    _count: {
      enrollments: 1,
      payments: 11,
      invoices: 1,
      subscriptions: 0,
      submissions: 1,
      quizAttempts: 1,
      certificates: 1,
      lessonProgress: 1,
      supportTickets: 2,
      mentoredEnrollments: 3,
      createdCourses: 1,
    },
  };
}

function ticket(id = "ticket-1") {
  return {
    id,
    subject: id === "ticket-1" ? "مشكلة الوصول إلى المعسكر" : "التذكرة السابقة",
    category: "TECHNICAL",
    priority: "MEDIUM",
    status: "OPEN",
    createdAt: "2026-10-14T12:00:00Z",
    lastReplyAt: "2026-10-14T13:00:00Z",
    closedAt: null,
    user: {
      id: "person-1",
      fullName: "سارة الدعم",
      email: "sara@example.test",
    },
    assignedToId: null as string | null,
    assignedTo: null as { id: string; fullName: string } | null,
    _count: { messages: 1 },
    messages: [
      {
        id: "message",
        body: "أحتاج مساعدة في الوصول إلى المعسكر",
        isStaff: false,
        createdAt: "2026-10-14T12:00:00Z",
        author: { fullName: "سارة الدعم" },
      },
    ],
  };
}

test("support workspace combines person details, paginated history, filtering and ticket management", async ({
  context,
  page,
}, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  let current = ticket();
  const calls = await mockApi(context, ({ path, method, body, request }) => {
    if (path === "/support/admin/summary")
      return { open: 2, pending: 0, resolved: 0, closed: 0 };
    if (path === "/support/admin/staff")
      return [{ id: "staff-1", fullName: "مسؤول الدعم" }];
    if (path === "/support/admin/tickets")
      return { items: [current], total: 21, page: 1, pageSize: 20 };
    if (path === "/support/tickets/ticket-1") return current;
    if (path === "/support/tickets/ticket-old") return ticket("ticket-old");
    if (path === "/support/admin/tickets/ticket-1" && method === "PATCH") {
      current = { ...current, ...(body as object) };
      if (current.assignedToId)
        current.assignedTo = {
          id: current.assignedToId,
          fullName: "مسؤول الدعم",
        };
      return current;
    }
    if (path === "/support/tickets/ticket-1/messages") return { id: "reply" };
    if (path.endsWith("/requester")) return person();
    if (path.endsWith("/requester/payments")) {
      const second = new URL(request.url()).searchParams.get("page") === "2";
      return {
        items: [
          {
            id: second ? "refunded-payment" : "paid-payment",
            amount: second ? 100 : 350,
            currency: "SAR",
            status: second ? "REFUNDED" : "PAID",
            createdAt: "2026-10-14T12:00:00Z",
            provider: "OFFLINE",
            discountAmount: 0,
            studentDiscountAmount: 0,
          },
        ],
        total: 11,
        totalPages: 2,
      };
    }
    if (path.endsWith("/requester/enrollments"))
      return {
        items: [
          {
            id: "enrollment",
            course: { id: "camp-1", title: "معسكر البرمجة", kind: "BOOTCAMP" },
            status: "ACTIVE",
            accessState: "EXPIRED",
            hasAccess: false,
            progressPercent: 45,
            enrolledAt: "2026-01-01T12:00:00Z",
            expiresAt: "2026-03-01T12:00:00Z",
            mentor: { fullName: "مرشد التجربة" },
          },
        ],
        total: 1,
        totalPages: 1,
      };
    if (path.endsWith("/requester/tickets"))
      return { items: [ticket("ticket-old")], total: 1, totalPages: 1 };
    if (path.includes("/requester/"))
      return { items: [], total: 0, totalPages: 0 };
    return undefined;
  });
  await page.goto("/admin/support");
  await page.getByRole("button", { name: "فتح", exact: true }).click();
  await expect(page.getByText("جامعة التجربة", { exact: true })).toBeVisible();
  await expect(page.getByText("+966500000000", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "فتح إدارة الحساب" }),
  ).toHaveAttribute("href", "/admin/users/students/person-1");
  await page.getByRole("button", { name: /^المعسكرات/ }).click();
  await expect(page.getByText("منتهي", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "فتح المعسكر" })).toHaveAttribute(
    "href",
    "/admin/bootcamps/camp-1",
  );
  await page.getByRole("button", { name: /^المدفوعات/ }).click();
  await expect(page.getByText("مدفوعة", { exact: true })).toBeVisible();
  await page
    .locator(".support-person .support-pagination")
    .getByRole("button", { name: "التالي" })
    .click();
  await expect(page.getByText("مستردة", { exact: true })).toBeVisible();
  await page.getByLabel("المسؤول عن التذكرة").selectOption("staff-1");
  await expect(page.getByLabel("المسؤول عن التذكرة")).toHaveValue("staff-1");
  await page.getByLabel("تغيير الأولوية").selectOption("HIGH");
  await expect(page.getByLabel("تغيير الأولوية")).toHaveValue("HIGH");
  await page
    .getByRole("button", { name: "إغلاق التذكرة", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "إعادة فتح التذكرة" }),
  ).toBeVisible();
  await expect(page.getByLabel("ردّك")).toHaveCount(0);
  await page.getByRole("button", { name: "إعادة فتح التذكرة" }).click();
  await expect(page.getByLabel("ردّك")).toBeVisible();
  await page.getByLabel("ردّك").fill("أعدنا تفعيل الوصول، جرّب الآن.");
  await page.getByRole("button", { name: "إرسال الرد", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "تم إرسال الرد" }),
  ).toBeVisible();
  expect(calls.find((call) => call.path.endsWith("/messages"))?.body).toEqual({
    body: "أعدنا تفعيل الوصول، جرّب الآن.",
  });
  await page.getByLabel("البحث في التذاكر").fill("sara@example.test");
  await page.getByLabel("تصنيف التذكرة").selectOption("BILLING");
  await page.getByLabel("أولوية التذكرة").selectOption("HIGH");
  await expect
    .poll(() =>
      calls.some((call) => {
        const params = new URL(call.request.url()).searchParams;
        return (
          params.get("search") === "sara@example.test" &&
          params.get("category") === "BILLING" &&
          params.get("priority") === "HIGH"
        );
      }),
    )
    .toBe(true);
  await page.getByRole("button", { name: /^سجل الدعم/ }).click();
  await page.getByRole("button", { name: "فتح هذه التذكرة" }).click();
  await expect(page.locator(".support-ticket__heading h2")).toHaveText(
    "التذكرة السابقة",
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("support-person.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("rapid ticket selection never replaces the newest person with an older response", async ({
  context,
  page,
}) => {
  await signIn(context, "ADMIN");
  await mockApi(context, ({ path }) => {
    if (path === "/support/admin/tickets")
      return { items: [ticket(), ticket("ticket-old")], total: 2 };
    if (path === "/support/admin/staff") return [];
    if (path === "/support/admin/summary")
      return { open: 2, pending: 0, resolved: 0, closed: 0 };
    if (path === "/support/tickets/ticket-old") return ticket("ticket-old");
    if (path.endsWith("/requester")) return person();
    return undefined;
  });
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  await context.route("**/api/support/tickets/ticket-1", async (route) => {
    requested = true;
    await delayed;
    await route.fulfill({
      status: 200,
      json: { success: true, data: ticket() },
    });
  });
  try {
    await page.goto("/admin/support");
    await page
      .getByRole("row")
      .filter({ hasText: "مشكلة الوصول إلى المعسكر" })
      .getByRole("button", { name: "فتح", exact: true })
      .click();
    await expect.poll(() => requested).toBe(true);
    await page
      .getByRole("row")
      .filter({ hasText: "التذكرة السابقة" })
      .getByRole("button", { name: "فتح", exact: true })
      .click();
    await expect(page.locator(".support-ticket__heading h2")).toHaveText(
      "التذكرة السابقة",
    );
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/support/tickets/ticket-1",
    );
    release();
    await response;
    await page.waitForTimeout(100);
    await expect(page.locator(".support-ticket__heading h2")).toHaveText(
      "التذكرة السابقة",
    );
  } finally {
    release();
  }
});

for (const role of ["MENTOR", "AMBASSADOR"]) {
  test(`shows ${role} account fields in the requester profile`, async ({
    context,
    page,
  }) => {
    await signIn(context, "ADMIN");
    await mockApi(context, ({ path }) => {
      if (path === "/support/admin/tickets")
        return { items: [ticket()], total: 1 };
      if (path === "/support/admin/staff") return [];
      if (path === "/support/admin/summary")
        return { open: 1, pending: 0, resolved: 0, closed: 0 };
      if (path === "/support/tickets/ticket-1") return ticket();
      if (path.endsWith("/requester")) return person(role);
      return undefined;
    });
    await page.goto("/admin/support");
    await page.getByRole("button", { name: "فتح", exact: true }).click();
    await expect(
      page.getByText(role === "MENTOR" ? "مرشد تطوير الويب" : "بنك التجربة", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "فتح إدارة الحساب" }),
    ).toHaveAttribute(
      "href",
      `/admin/users/${role === "MENTOR" ? "mentors" : "ambassadors"}/person-1`,
    );
    await expectNoHorizontalOverflow(page);
  });
}

test("requester loading failures preserve the conversation and allow retry", async ({
  context,
  page,
}) => {
  await signIn(context, "ADMIN");
  await mockApi(context, ({ path }) => {
    if (path === "/support/admin/tickets")
      return { items: [ticket()], total: 1 };
    if (path === "/support/admin/staff") return [];
    if (path === "/support/admin/summary")
      return { open: 1, pending: 0, resolved: 0, closed: 0 };
    if (path === "/support/tickets/ticket-1") return ticket();
    if (path.endsWith("/requester")) return person();
    return undefined;
  });
  let fail = true;
  await context.route(
    "**/api/support/admin/tickets/ticket-1/requester",
    (route) =>
      fail
        ? route.fulfill({
            status: 503,
            json: { message: "تعذّر تحميل ملف صاحب التذكرة." },
          })
        : route.fallback(),
  );
  await page.goto("/admin/support");
  await page.getByRole("button", { name: "فتح", exact: true }).click();
  await expect(
    page.getByText("أحتاج مساعدة في الوصول إلى المعسكر"),
  ).toBeVisible();
  await expect(page.getByLabel("ردّك")).toBeVisible();
  fail = false;
  await page
    .locator(".support-person")
    .getByRole("button", { name: /إعادة المحاولة/ })
    .click();
  await expect(page.getByText("جامعة التجربة", { exact: true })).toBeVisible();
});
