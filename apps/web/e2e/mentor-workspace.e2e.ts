import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

const inHours = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString();

const STUDENTS = [
  {
    id: "student-a",
    name: "سارة المطيري",
    email: "sara@example.test",
    track: "تطوير الويب",
    progress: 72,
    lastActive: inHours(-5),
    status: "ACTIVE",
  },
  {
    id: "student-b",
    name: "خالد العتيبي",
    email: "khaled@example.test",
    track: "تحليل البيانات",
    progress: 18,
    lastActive: null,
    status: "INACTIVE",
  },
];

async function mockMentor(context: Parameters<typeof mockApi>[0]) {
  return mockApi(context, ({ path }) => {
    if (path === "/users/mentor/dashboard")
      return {
        totalStudents: 2,
        pendingSubmissions: 5,
        reviewedSubmissions: 12,
        recentStudents: [],
      };
    if (path === "/users/mentor/students") return STUDENTS;
    if (path.startsWith("/assignments/submissions/pending"))
      return {
        items: [
          {
            id: "sub-1",
            status: "SUBMITTED",
            submittedAt: inHours(-2),
            student: { fullName: "سارة المطيري" },
            assignment: { title: "مشروع صفحة الهبوط" },
          },
        ],
        total: 5,
        page: 1,
        pageSize: 20,
        totalPages: 1,
      };
    if (path.startsWith("/sessions/mine"))
      return [
        { id: "s2", title: "مراجعة المشروع", status: "SCHEDULED", startAt: inHours(30) },
        { id: "s1", title: "جلسة متابعة أسبوعية", status: "SCHEDULED", startAt: inHours(3) },
      ];
    if (path === "/reports/mentor/earnings")
      return {
        monthAmount: 1250,
        totalAmount: 5400,
        sharePct: 70,
        series: [],
        rows: [],
        total: 0,
        page: 1,
        pageSize: 20,
        totalPages: 0,
      };
    return undefined;
  });
}

test("mentor workspace shares the admin identity and surfaces the work queue", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "MENTOR");
  const errors = collectPageErrors(page);
  await mockMentor(context);

  await page.goto("/mentor");
  await expect(page.locator(".dash-shell")).toHaveClass(/mentor-workspace/);
  await expect(
    page.getByRole("heading", { name: "مرحباً، حساب", exact: true }),
  ).toBeVisible();
  const queue = page.getByRole("region", { name: "متابعة العمل" });
  await expect(
    queue.getByRole("link", { name: /التسليمات · ٥ بانتظار التقييم/ }),
  ).toHaveAttribute("href", "/mentor/assignments");
  await expect(
    queue.getByRole("link", { name: /الجلسات القادمة · ٢/ }),
  ).toBeVisible();
  const next = page.getByLabel("الجلسة التالية");
  await expect(next).toContainText("جلسة متابعة أسبوعية");
  await expect(next).toContainText("خلال ٣ ساعات");
  await expect(page.getByText("SCHEDULED")).toHaveCount(0);
  await expect(page.getByText("و٤ غيرها في طابور المراجعة", { exact: false })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("mentor-home.png"),
    fullPage: true,
  });

  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "فتح قائمة التنقل" }).click();
  const nav = page.locator(
    testInfo.project.name === "mobile"
      ? ".dash-drawer__nav"
      : ".dash-sidebar > nav",
  );
  await nav.getByRole("searchbox", { name: "ابحث في أقسام المرشد" }).fill("محفظ");
  await expect(nav.getByRole("link")).toHaveCount(1);
  await nav.getByRole("button", { name: "مسح البحث" }).click();
  await nav.getByRole("link", { name: "طلابي", exact: true }).click();

  await expect(page).toHaveURL(/\/mentor\/students$/);
  const trail = page.getByRole("navigation", { name: "مسار الصفحة" });
  if (testInfo.project.name === "desktop")
    await expect(trail).toContainText("طلابي");
  await expect(page.getByRole("status").filter({ hasText: "٢ طالب" })).toBeVisible();
  await page.getByLabel("الحالة", { exact: true }).selectOption("inactive");
  await expect(page.getByRole("cell", { name: /خالد العتيبي/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /سارة المطيري/ })).toHaveCount(0);
  await page.getByLabel("بحث", { exact: true }).fill("غير موجود");
  await page.getByRole("button", { name: "مسح الفلاتر" }).click();
  await expect(page.getByRole("cell", { name: /سارة المطيري/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("mentor-students.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test("a failed earnings report no longer hides the mentor summary", async ({
  page,
  context,
}) => {
  await signIn(context, "MENTOR");
  await mockMentor(context);
  await context.route("**/api/reports/mentor/earnings", (route) =>
    route.fulfill({ status: 503, json: { message: "الخدمة غير متاحة" } }),
  );
  await page.goto("/mentor");
  await expect(page.getByText("إجمالي الطلاب")).toBeVisible();
  await expect(page.getByLabel("الجلسة التالية")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /إعادة المحاولة/ }).first(),
  ).toBeVisible();
});
