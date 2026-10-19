import { expect, test, type BrowserContext } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

const campaignId = "11111111-1111-4111-8111-111111111111";
type Status = "FAILED" | "SENT" | "SKIPPED" | "PENDING" | "SENDING";
async function setup(context: BrowserContext) {
  await signIn(context, "ADMIN");
  const deliveries = [
    {
      id: "22222222-2222-4222-8222-222222222222",
      email: "failed@example.test",
      name: "المستلم المتعذّر",
      status: "FAILED" as Status,
      attempts: 3,
      lastError: "تعذّر تأكيد قبول الرسالة؛ قد تكون وصلت إلى المزوّد.",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      email: "other@example.test",
      name: "مستلم آخر",
      status: "FAILED" as Status,
      attempts: 3,
      lastError: "رفض مزوّد البريد المحاولة.",
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      email: "sent@example.test",
      name: "مستلم مقبول",
      status: "SENT" as Status,
      attempts: 1,
      lastError: null,
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      email: "skip@example.test",
      name: "مستلم مستبعد",
      status: "SKIPPED" as Status,
      attempts: 1,
      lastError: "ألغى المستلم الاشتراك.",
    },
  ].map((row) => ({
    ...row,
    updatedAt: "2026-10-19T09:00:00Z",
    sentAt: row.status === "SENT" ? "2026-10-19T09:00:00Z" : null,
  }));
  const counts = () =>
    Object.fromEntries(
      ["FAILED", "SENT", "SKIPPED", "PENDING", "SENDING"].map((status) => [
        status,
        deliveries.filter((row) => row.status === status).length,
      ]),
    );
  const calls = await mockApi(context, ({ path, method, body, request }) => {
    const announcement = {
      id: campaignId,
      title: "حملة احترافية",
      body: "محتوى الإعلان",
      audience: "ALL",
      isPublished: true,
      scheduledAt: null,
      publishedAt: "2026-10-19T09:00:00Z",
      expiresAt: null,
      imageUrls: [],
      notifyInApp: false,
      sendEmail: true,
      personalize: true,
      excludeEnrolled: true,
      ctaLabel: null,
      ctaUrl: null,
      emailSubject: null,
      preheader: null,
      featuredCourseId: null,
      lastTestSentAt: null,
      updatedAt: "2026-10-19T09:00:00Z",
      state: counts().PENDING ? "SENDING" : "SENT",
      pendingDeliveries: counts().PENDING,
      notifiedCount: 0,
      emailQueuedCount: 4,
      emailedCount: counts().SENT,
      emailFailedCount: counts().FAILED,
    };
    if (path === "/announcements/admin") return [announcement];
    if (path === `/announcements/admin/${campaignId}`) return announcement;
    if (path.endsWith("/deliveries")) {
      const params = new URL(request.url()).searchParams;
      const status = params.get("status") ?? "FAILED";
      const search = params.get("search") ?? "";
      const items = deliveries.filter(
        (row) =>
          (status === "ALL" || row.status === status) &&
          `${row.email} ${row.name}`.includes(search),
      );
      return {
        items: items.slice(
          (Number(params.get("page") ?? 1) - 1) * 50,
          Number(params.get("page") ?? 1) * 50,
        ),
        total: items.length,
        page: Number(params.get("page") ?? 1),
        pageSize: 50,
        counts: counts(),
      };
    }
    if (path.endsWith("/retry-deliveries") && method === "POST") {
      const payload = body as { deliveryIds?: string[] };
      let queued = 0;
      for (const row of deliveries)
        if (
          row.status === "FAILED" &&
          (!payload.deliveryIds || payload.deliveryIds.includes(row.id))
        ) {
          row.status = "PENDING";
          queued++;
        }
      return { queued };
    }
    return undefined;
  });
  return { calls, deliveries };
}

test("تقرير المتعذّر والبحث والحالات وإعادة إرسال المحدد بتأكيد واضح", async ({
  context,
  page,
}, info) => {
  const { calls, deliveries } = await setup(context);
  await page.goto("/admin/announcements");
  await page.getByRole("button", { name: "عرض", exact: true }).click();
  await page.getByRole("button", { name: "المستلمون وإعادة الإرسال" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("failed@example.test", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("sent@example.test", { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: `output/announcement-deliveries-${info.project.name}.png`,
    fullPage: true,
  });
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("failed@");
  await expect(
    dialog.getByText("other@example.test", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByLabel("تحديد failed@example.test", { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("تحديد failed@example.test", { exact: true }).check();
  await dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }).click();
  const submit = dialog.getByRole("button", {
    name: "تأكيد وإعادة الإرسال",
    exact: true,
  });
  await expect(submit).toBeDisabled();
  await expect(
    dialog.getByLabel("أفهم احتمال وصول رسالة مكررة وأوافق على إعادة المحاولة"),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await dialog.getByRole("button", { name: "إلغاء", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }).click();
  await dialog
    .getByLabel("أفهم احتمال وصول رسالة مكررة وأوافق على إعادة المحاولة")
    .check();
  await submit.click();
  await expect(
    dialog.getByRole("status").filter({ hasText: "أُعيدت جدولة" }),
  ).toBeVisible();
  const retry = calls.find((call) => call.path.endsWith("/retry-deliveries"));
  expect(retry?.body).toEqual({
    deliveryIds: [deliveries[0]!.id],
    acknowledgePossibleDuplicates: true,
  });
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("");
  await dialog.getByLabel("حالة الإرسال").selectOption("SENT");
  await expect(
    dialog.getByText("sent@example.test", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }),
  ).toBeDisabled();
  await dialog.getByLabel("حالة الإرسال").selectOption("SKIPPED");
  await expect(dialog.getByText("ألغى المستلم الاشتراك.")).toBeVisible();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
});

test("تغيير الصفحة يلغي التحديد والعودة السريعة للبحث لا تعلق التحميل", async ({
  context,
  page,
}) => {
  const { deliveries } = await setup(context);
  for (let index = 0; index < 50; index++)
    deliveries.push({
      ...deliveries[0]!,
      id: `extra-${index}`,
      email: `extra${index}@example.test`,
    });
  await page.goto("/admin/announcements");
  await page.getByRole("button", { name: "المستلمون وإعادة الإرسال" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("تحديد failed@example.test", { exact: true }).check();
  await dialog.getByRole("button", { name: "التالي", exact: true }).click();
  await expect(
    dialog.getByText("extra49@example.test", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "السابق", exact: true }).click();
  await expect(
    dialog.getByLabel("تحديد failed@example.test", { exact: true }),
  ).not.toBeChecked();
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("temp");
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("");
  await expect(
    dialog.getByRole("button", { name: "تحديث التقرير", exact: true }),
  ).toBeEnabled();
  await expect(
    dialog.getByText("failed@example.test", { exact: true }),
  ).toBeVisible();
});

test("إغلاق التقرير بعد المحاولة يبقي عدادات البطاقة محدثة حتى اكتمال الإرسال", async ({
  context,
  page,
}) => {
  const { deliveries } = await setup(context);
  await page.goto("/admin/announcements");
  await page.getByRole("button", { name: "المستلمون وإعادة الإرسال" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("تحديد failed@example.test", { exact: true }).check();
  await dialog.getByRole("button", { name: /إعادة إرسال المحدد/ }).click();
  await dialog
    .getByLabel("أفهم احتمال وصول رسالة مكررة وأوافق على إعادة المحاولة")
    .check();
  await dialog
    .getByRole("button", { name: "تأكيد وإعادة الإرسال", exact: true })
    .click();
  await expect(
    dialog.getByRole("status").filter({ hasText: "أُعيدت جدولة" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "إغلاق", exact: true }).click();
  await expect(page.getByText("يُرسَل الآن", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "المستلمون وإعادة الإرسال" }),
  ).toBeFocused();
  deliveries[0]!.status = "SENT";
  await expect(page.getByText("أُرسل", { exact: true })).toBeVisible({
    timeout: 12000,
  });
  await expect(page.locator(".ann-card__stat")).toContainText("٢ من ٤ بريد");
});

test("إعادة كل المتعذّر تشمل الحملة خارج البحث وتظهر أخطاء المحاولة والتحديث", async ({
  context,
  page,
}) => {
  const { calls } = await setup(context);
  let reject = true;
  let failReload = false;
  await context.route(
    "**/api/announcements/admin/*/retry-deliveries",
    async (route) => {
      if (reject)
        return route.fulfill({
          status: 503,
          json: { error: { message: "المزوّد غير متاح حالياً" } },
        });
      return route.fallback();
    },
  );
  await context.route(
    "**/api/announcements/admin/*/deliveries?*",
    async (route) => {
      if (failReload)
        return route.fulfill({
          status: 503,
          json: { error: { message: "تعذّر تحديث التقرير" } },
        });
      return route.fallback();
    },
  );
  await page.goto("/admin/announcements");
  await page.getByRole("button", { name: "المستلمون وإعادة الإرسال" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("failed@example.test", { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("failed@");
  await expect(
    dialog.getByText("other@example.test", { exact: true }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", {
      name: "إعادة إرسال كل المتعذّر في الحملة",
      exact: true,
    })
    .click();
  await expect(dialog.getByText(/خارج البحث والصفحة الحالية/)).toBeVisible();
  await dialog
    .getByLabel("أفهم احتمال وصول رسالة مكررة وأوافق على إعادة المحاولة")
    .check();
  await dialog
    .getByRole("button", { name: "تأكيد وإعادة الإرسال", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "المزوّد غير متاح حالياً",
  );
  reject = false;
  failReload = true;
  await dialog
    .getByRole("button", { name: "تأكيد وإعادة الإرسال", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("تعذّر تحديث التقرير");
  expect(
    calls.find((call) => call.path.endsWith("/retry-deliveries"))?.body,
  ).toEqual({ acknowledgePossibleDuplicates: true });
  failReload = false;
  await dialog
    .getByRole("button", { name: "إعادة تحميل المستلمين", exact: true })
    .click();
  await expect(
    dialog.getByText("لا يوجد مستلمون بهذه الحالة أو بعبارة البحث الحالية."),
  ).toBeVisible();
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("temp");
  await dialog.getByLabel("البحث بالبريد أو الاسم").fill("failed@");
  await expect(
    dialog.getByRole("button", { name: "تحديث التقرير", exact: true }),
  ).toBeEnabled();
});
