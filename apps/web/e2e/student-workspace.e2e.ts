import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";
import { studentResponse } from "./studentFixtures";

function mockStudent(context: Parameters<typeof mockApi>[0]) {
  return mockApi(context, ({ path }) => studentResponse(path));
}

test("student home greets the learner with a clear next step", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "STUDENT");
  const errors = collectPageErrors(page);
  await mockStudent(context);
  await page.goto("/student");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/صباح الخير|مساء الخير/);
  await expect(page.locator(".dash-shell")).toHaveClass(/student-workspace/);
  await expect(page.getByText("معسكر تطوير الويب").first()).toBeVisible();
  // الحلقة تُخفى على الجوال لتتسع البطاقة للخطوة والزر.
  if (testInfo.project.name === "desktop")
    await expect(
      page.getByRole("img", { name: /أنجزت ٦٤٪ من المعسكر/ }),
    ).toBeVisible();
  await expect(page.getByText("٥ من ٥ مراحل")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /شهاداتي/ }).first(),
  ).toHaveAttribute("href", "/student/certificates");
  await expect(page.getByRole("heading", { name: "معسكراتك" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("student-home.png"),
    fullPage: true,
  });
  const tabbar = page.getByRole("navigation", { name: "التنقل السريع" });
  if (testInfo.project.name === "mobile") {
    await expect(tabbar.getByRole("link", { name: "الرئيسية" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await tabbar.getByRole("button", { name: "المزيد" }).click();
    // «المزيد» يفتح القائمة الكاملة — كل الأقسام باقية فيها.
    await expect(
      page.locator(".dash-drawer__nav").getByRole("link", { name: "الدعم الفني" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "إغلاق القائمة", exact: true }).click();
    await tabbar.getByRole("link", { name: "معسكراتي" }).click();
    await expect(page).toHaveURL(/\/student\/bootcamps$/);
    await expect(
      page.getByRole("heading", { name: "معسكراتي", level: 1 }),
    ).toBeVisible();
  } else {
    await expect(tabbar).toBeHidden();
  }
  expect(errors).toEqual([]);
});
