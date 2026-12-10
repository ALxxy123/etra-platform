import { expect, test, type Page } from "@playwright/test";
import {
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

const TITLES = [
  "معسكر تطوير البرمجيات",
  "معسكر التصميم الجرافيكي",
  "معسكر أساسيات الشبكات",
  "معسكر قواعد البيانات",
];

function camps() {
  return TITLES.map((title, index) => {
    const base = bootcampFixture();
    return {
      ...base,
      course: {
        ...base.course,
        id: `00000000-0000-4000-8000-00000000000${index + 1}`,
        slug: `camp-${index + 1}`,
        title,
        status: "PUBLISHED",
        catalogPosition: null as number | null,
      },
    };
  });
}

const rowTitles = (page: Page) =>
  page.locator(".bco-row .bco-row__body strong").allTextContents();

test("admin reorders published bootcamps by drag, keyboard and saves the order", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  let rows = camps();

  const calls = await mockApi(context, ({ method, path, body }) => {
    if (path === "/courses/bootcamps/admin/list") return rows;
    if (path === "/courses/bootcamps" && method === "GET") return rows;
    if (path === "/users") return { items: [], total: 0 };
    if (path === "/courses/bootcamps/admin/catalog-order" && method === "PUT") {
      const ids = (body as { ids: string[] }).ids;
      rows = ids.map((id, index) => {
        const row = rows.find((r) => r.course.id === id)!;
        return { ...row, course: { ...row.course, catalogPosition: index + 1 } };
      });
      return rows;
    }
    return undefined;
  });

  await page.goto("/admin/bootcamps");
  await page.getByRole("button", { name: "ترتيب العرض" }).click();
  const dialog = page.getByRole("dialog", { name: "ترتيب المعسكرات في الواجهة" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => rowTitles(page)).toEqual(TITLES);
  await expect(dialog.getByRole("button", { name: "حفظ الترتيب" })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("order-open.png") });

  // سحب الأخير إلى الأعلى من المقبض.
  const handles = dialog.locator("[data-order-handle]");
  await handles.nth(3).scrollIntoViewIfNeeded();
  const last = await handles.nth(3).boundingBox();
  const first = await handles.nth(0).boundingBox();
  if (!last || !first) throw new Error("handles not laid out");
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2, first.y - 10, { steps: 18 });
  await page.screenshot({ path: testInfo.outputPath("order-dragging.png") });
  await page.mouse.up();
  await expect
    .poll(() => rowTitles(page))
    .toEqual([TITLES[3], TITLES[0], TITLES[1], TITLES[2]]);

  // لوحة المفاتيح: السهم للأسفل على مقبض الثاني.
  await handles.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await expect
    .poll(() => rowTitles(page))
    .toEqual([TITLES[3], TITLES[1], TITLES[0], TITLES[2]]);
  await expect(handles.nth(2)).toBeFocused();

  // زر «إلى الأعلى».
  await dialog.getByRole("button", { name: "إلى الأعلى" }).nth(3).click();
  await expect
    .poll(() => rowTitles(page))
    .toEqual([TITLES[2], TITLES[3], TITLES[1], TITLES[0]]);

  await expectNoHorizontalOverflow(page);
  await dialog.getByRole("button", { name: "حفظ الترتيب" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "حُفظ الترتيب" })).toBeVisible();

  const put = calls.find(
    (c) => c.method === "PUT" && c.path === "/courses/bootcamps/admin/catalog-order",
  );
  expect((put?.body as { ids: string[] }).ids).toEqual([
    rows[0]!.course.id,
    rows[1]!.course.id,
    rows[2]!.course.id,
    rows[3]!.course.id,
  ]);
  expect(rows.map((r) => r.course.title)).toEqual([
    TITLES[2],
    TITLES[3],
    TITLES[1],
    TITLES[0],
  ]);
  await expect(dialog.getByRole("button", { name: "حفظ الترتيب" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "الترتيب التلقائي" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("order-saved.png") });
  if (testInfo.project.name === "desktop") {
    await page.setViewportSize({ width: 768, height: 1024 });
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("order-tablet.png") });
  }
  expect(errors).toEqual([]);
});
