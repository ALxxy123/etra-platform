import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

test("mentor writes, tests and sends an email to bootcamp students", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "MENTOR");
  const errors = collectPageErrors(page);
  const history: unknown[] = [];
  const calls = await mockApi(context, ({ method, path, body }) => {
    if (path === "/mentor/messages/bootcamps")
      return [
        {
          id: COURSE_ID,
          title: "معسكر الأمن السيبراني",
          status: "PUBLISHED",
          startsAt: null,
          enrolledCount: 24,
          reachableCount: 22,
        },
      ];
    if (method === "GET" && path === "/mentor/messages") return history;
    if (method === "POST" && path === `/mentor/messages/bootcamps/${COURSE_ID}/test`)
      return { sentTo: "mentor@example.test" };
    if (method === "POST" && path === `/mentor/messages/bootcamps/${COURSE_ID}`) {
      const content = body as { subject: string; body: string };
      history.push({
        id: "m1",
        course: { id: COURSE_ID, title: "معسكر الأمن السيبراني" },
        ...content,
        recipientCount: 22,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        pendingCount: 22,
        createdAt: new Date().toISOString(),
        state: "SENDING",
      });
      return { id: "m1", recipientCount: 22, state: "SENDING" };
    }
    return undefined;
  });

  await page.goto("/mentor/messages");
  await expect(page.getByRole("heading", { name: "مراسلة طلابي" })).toBeVisible();
  await expect(page.getByText("بلا بريد مؤكَّد", { exact: false })).toBeVisible();

  const send = page.getByRole("button", { name: "إرسال للطلاب" });
  await expect(send).toBeDisabled();
  await page.getByLabel("عنوان الرسالة").fill("تذكير بموعد الجلسة القادمة");
  await page
    .getByLabel("نص الرسالة")
    .fill("أهلاً بالجميع\n\n- راجعوا الدرس الثالث\n- جهّزوا أسئلتكم\n\nالجلسة **الخميس** الساعة ٨ مساءً.");
  await expect(page.locator(".mbm__email")).toContainText("جهّزوا أسئلتكم");

  await page.getByRole("button", { name: "إرسال تجربة إلى بريدي" }).click();
  await expect(page.getByRole("status")).toContainText("mentor@example.test");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("mentor-messages-compose.png"), fullPage: true });

  await send.click();
  await expect(page.getByRole("alertdialog")).toContainText("٢٢");
  await page.getByRole("button", { name: "تأكيد الإرسال" }).click();
  await expect(page.getByRole("status")).toContainText("بدأ إرسال رسالتك");
  await expect(page.locator(".mbm__history")).toContainText("تذكير بموعد الجلسة القادمة");
  await expect(page.locator(".mbm__history")).toContainText("جارٍ الإرسال");
  await expect(page.getByLabel("عنوان الرسالة")).toHaveValue("");

  const sent = calls.find((call) => call.method === "POST" && call.path === `/mentor/messages/bootcamps/${COURSE_ID}`);
  expect(sent?.body).toMatchObject({ subject: "تذكير بموعد الجلسة القادمة" });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("mentor-messages-sent.png"), fullPage: true });
  expect(errors).toEqual([]);
});
