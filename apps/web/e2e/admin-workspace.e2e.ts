import { expect, test } from "@playwright/test";
import {
  bootcampFixture,
  COURSE_ID,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

test("admin navigation and bootcamp filtering retain actions and save through the API", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  const base = bootcampFixture();
  let live = { ...base, course: { ...base.course, status: "PUBLISHED" } };
  const recorded = {
    ...base,
    course: {
      ...base.course,
      id: "recorded-fixture",
      title: "التحليل المسجل",
      slug: "recorded-data",
      status: "DRAFT",
      deliveryMode: "RECORDED",
    },
  };
  const calls = await mockApi(context, ({ method, path, body }) => {
    if (path === "/courses/bootcamps/admin/list") return [live, recorded];
    if (path === "/users")
      return {
        items: [
          {
            id: "mentor-fixture",
            fullName: "مرشد التجربة",
            email: "mentor@example.test",
            role: "MENTOR",
          },
        ],
        total: 1,
      };
    if (path.endsWith("/config"))
      return {
        configured: false,
        enabled: false,
        guildId: "",
        roleId: "",
        liveChannelId: "",
        serverReady: false,
        sync: { PENDING: 0, SYNCED: 0, FAILED: 0 },
      };
    if (method === "PATCH" && path === `/courses/${COURSE_ID}`) {
      live = { ...live, course: { ...live.course, ...(body as object) } };
      return live.course;
    }
    return undefined;
  });
  await page.goto("/admin/bootcamps");
  await expect(
    page.getByRole("heading", { name: "إدارة المعسكرات", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: /معسكر تطوير الويب/ }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("bootcamps.png"),
    fullPage: true,
  });

  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "فتح قائمة التنقل" }).click();
  const nav = page.locator(
    testInfo.project.name === "mobile"
      ? ".dash-drawer__nav"
      : ".dash-sidebar > nav",
  );
  await nav.getByRole("searchbox").fill("التوثيق");
  await expect(nav.getByRole("link")).toHaveCount(1);
  await expect(nav.getByRole("link")).toHaveAttribute(
    "href",
    "/admin/student-verification",
  );
  await nav.getByRole("button", { name: "مسح البحث" }).click();
  // ٣١: «آراء المعسكرات» (1.63.0) أُضيف بعد «الشهادات».
  await expect(nav.getByRole("link")).toHaveCount(31);
  await expect(nav.getByRole("link", { name: "آراء المعسكرات" })).toHaveAttribute("href", "/admin/bootcamp-feedback");
  await nav.getByRole("button", { name: "المالية", exact: true }).click();
  await expect(nav.getByRole("link", { name: "الكوبونات" })).toHaveCount(0);
  await nav.getByRole("button", { name: "المالية", exact: true }).click();
  if (testInfo.project.name === "mobile")
    await page
      .getByRole("button", { name: "إغلاق القائمة", exact: true })
      .click();

  await page.getByLabel("البحث في المعسكرات").fill("غير موجود");
  await expect(
    page.getByRole("heading", { name: "لا توجد معسكرات مطابقة" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "عرض كل المعسكرات" }).click();
  await page
    .getByLabel("نوع المعسكر", { exact: true })
    .selectOption("RECORDED");
  await expect(
    page.getByRole("cell", { name: /معسكر تطوير الويب/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("cell", { name: /التحليل المسجل/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "مسح الفلاتر" }).click();
  const row = page.getByRole("row").filter({ hasText: "معسكر تطوير الويب" });
  await row.getByText("المزيد من الإجراءات", { exact: true }).click();
  for (const name of ["معاينة", "قالب الشهادة", "المسجّلون"])
    await expect(row.getByRole("link", { name, exact: true })).toBeVisible();
  for (const name of ["تعديل", "إخفاء", "حذف"])
    await expect(row.getByRole("button", { name, exact: true })).toBeVisible();
  await row.getByRole("button", { name: "تعديل", exact: true }).click();
  await page
    .getByLabel("عنوان المعسكر", { exact: true })
    .fill("معسكر تطوير الويب المحدّث");
  await page
    .getByRole("button", { name: "حفظ التعديلات", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "حُفظت التعديلات" }),
  ).toBeVisible();
  expect(
    calls.find(
      (call) =>
        call.method === "PATCH" && call.path === `/courses/${COURSE_ID}`,
    )?.body,
  ).toMatchObject({
    title: "معسكر تطوير الويب المحدّث",
    status: "PUBLISHED",
    deliveryMode: "LIVE",
  });
  expect(calls.filter((call) => call.method === "DELETE")).toHaveLength(0);
  await expectNoHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test("failed bootcamp save retains the draft and allows retry", async ({
  page,
  context,
}) => {
  await signIn(context, "ADMIN");
  const base = bootcampFixture();
  await mockApi(context, ({ path }) => {
    if (path === "/courses/bootcamps/admin/list")
      return [{ ...base, course: { ...base.course, status: "DRAFT" } }];
    if (path === "/users") return { items: [], total: 0 };
    if (path.endsWith("/config"))
      return {
        configured: false,
        enabled: false,
        guildId: "",
        roleId: "",
        liveChannelId: "",
        serverReady: false,
        sync: { PENDING: 0, SYNCED: 0, FAILED: 0 },
      };
    return undefined;
  });
  await context.route(`**/api/courses/${COURSE_ID}`, (route) =>
    route.fulfill({
      status: 503,
      json: { message: "تعذّر الحفظ، حاول مجددًا." },
    }),
  );
  await page.goto("/admin/bootcamps");
  await page.getByText("المزيد من الإجراءات", { exact: true }).click();
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  await page.getByLabel("عنوان المعسكر", { exact: true }).fill("مسودة لا تضيع");
  await page
    .getByRole("button", { name: "حفظ التعديلات", exact: true })
    .click();
  await expect(page.getByRole("alert").filter({ hasText: "تعذّر" }).first()).toContainText("تعذّر");
  await expect(page.getByLabel("عنوان المعسكر", { exact: true })).toHaveValue(
    "مسودة لا تضيع",
  );
  await expect(
    page.getByRole("button", { name: "حفظ التعديلات", exact: true }),
  ).toBeEnabled();
});
