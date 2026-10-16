import { expect, test } from "@playwright/test";
import { collectPageErrors, mockApi, signIn } from "./fixtures";

test("admin can find a student registration, filter bootcamps and clear empty results", async ({
  page,
  context,
}) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  const courses = [
    { id: "camp-1", title: "معسكر المنتجات" },
    { id: "camp-2", title: "معسكر التصميم" },
  ];
  const calls = await mockApi(context, ({ path, request }) => {
    if (path !== "/courses/bootcamps/admin/enrollments") return undefined;
    const params = new URL(request.url()).searchParams;
    const empty =
      params.get("q") === "غير موجود" || params.get("courseId") === "camp-2";
    return {
      items: empty
        ? []
        : [
            {
              id: "registration-1",
              status: "ACTIVE",
              enrolledAt: "2026-10-01T12:00:00Z",
              hasAccess: true,
              accessExpired: false,
              student: {
                id: "student-1",
                fullName: "سارة التجربة",
                email: "sara@example.test",
              },
              course: { ...courses[0], deletedAt: null },
            },
          ],
      total: empty ? 0 : 1,
      page: 1,
      pageSize: 50,
      courses,
    };
  });
  await page.goto("/admin/bootcamps/enrollments");
  await expect(
    page.getByRole("heading", { name: "مسجّلو المعسكرات", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "سارة التجربة", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "مسجّل — وصول فعّال", exact: true }),
  ).toBeVisible();
  await page.getByLabel("بحث باسم الطالب أو بريده").fill("sara@example.test");
  await page.getByRole("button", { name: "بحث", exact: true }).click();
  await expect
    .poll(() =>
      calls.some(
        (call) =>
          new URL(call.request.url()).searchParams.get("q") ===
          "sara@example.test",
      ),
    )
    .toBe(true);
  await page.getByLabel("المعسكر", { exact: true }).selectOption("camp-2");
  await expect(
    page.getByText("لا توجد تسجيلات تطابق البحث والفلاتر الحالية.", {
      exact: false,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "مسح الفلاتر" }).click();
  await expect(
    page.getByRole("link", { name: "سارة التجربة", exact: true }),
  ).toHaveAttribute("href", "/admin/users/students/student-1");
  await expect(
    page.getByRole("link", { name: "معسكر المنتجات", exact: true }),
  ).toHaveAttribute("href", "/admin/bootcamps/camp-1");
  expect(errors).toEqual([]);
});
