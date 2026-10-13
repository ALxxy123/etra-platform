import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";
import { ENROLLMENTS, studentResponse } from "./studentFixtures";

/**
 * مشكلتان أبلغ عنهما المستخدم:
 * ١. حذف الأدمن لمعسكر كان صامتاً عند الطالب — يختفي من «معسكراتي» ويبقى في
 *    اللوحة كأنه قائم.
 * ٢. الطالب لا يستطيع مراسلة مرشد معسكره حتى يبدأ المرشد.
 */

const REMOVED_AT = "2026-10-01T09:00:00.000Z";
const REMOVED = {
  courseId: "course-removed",
  title: "معسكر الذكاء الاصطناعي",
  enrolledAt: "2026-09-01T09:00:00.000Z",
  removedAt: REMOVED_AT,
};

function removedResponse(path: string): unknown {
  if (path === "/enrollments/my-courses")
    return [
      ...ENROLLMENTS,
      {
        id: "en-removed",
        courseId: REMOVED.courseId,
        progressPercent: 20,
        status: "ACTIVE",
        hasAccess: false,
        courseRemovedAt: REMOVED_AT,
        course: { title: REMOVED.title, deliveryMode: "LIVE" },
      },
    ];
  if (path === "/courses/bootcamps/mine/removed") return [REMOVED];
  return studentResponse(path);
}

test("a bootcamp removed by admin is explained to the student, not hidden", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "STUDENT");
  const errors = collectPageErrors(page);
  await mockApi(context, ({ path }) => removedResponse(path));

  await page.goto("/student");
  const notice = page.getByRole("status").filter({ hasText: "أزالت الإدارة" });
  await expect(notice).toContainText(REMOVED.title);
  await expect(notice.getByRole("link", { name: "التفاصيل" })).toHaveAttribute(
    "href",
    `/student/bootcamps/${REMOVED.courseId}`,
  );

  await page.goto("/student/bootcamps");
  await expect(
    page.getByRole("heading", { name: "معسكرات أزالتها الإدارة" }),
  ).toBeVisible();
  await expect(page.getByText(REMOVED.title)).toBeVisible();
  await expect(page.getByText("لا معسكر نشط في حسابك الآن")).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("student-bootcamps-removed.png"),
    fullPage: true,
  });

  await page.getByRole("link", { name: new RegExp(REMOVED.title) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(REMOVED.title);
  await expect(page.getByText(/أزالت إدارة إترا هذا المعسكر/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "تواصل مع الدعم" }),
  ).toHaveAttribute("href", "/student/support");
  await page.screenshot({
    path: testInfo.outputPath("student-bootcamp-removed-detail.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

const MENTOR = {
  userId: "mentor-1",
  fullName: "رهف العتيبي",
  avatarUrl: null,
  bootcamps: ["معسكر تطوير الويب"],
};

test("a student starts a conversation with their bootcamp mentor", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "STUDENT");
  const errors = collectPageErrors(page);
  let started = false;
  const conversation = {
    id: "conv-1",
    participants: [
      { userId: "student-fixture", user: { id: "student-fixture", fullName: "طالبة التجربة", avatarUrl: null } },
      { userId: MENTOR.userId, user: { id: MENTOR.userId, fullName: MENTOR.fullName, avatarUrl: null } },
    ],
    messages: [],
    unreadCount: 0,
    canSend: true,
  };
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === "/chat/contacts") return [MENTOR];
    if (path === "/chat/conversations" && method === "POST") {
      started = true;
      return conversation;
    }
    if (path === "/chat/conversations") return started ? [conversation] : [];
    return studentResponse(path);
  });

  await page.goto("/student/chat");
  const contact = page.getByRole("button", { name: new RegExp(MENTOR.fullName) });
  await expect(contact).toContainText("مرشد معسكر تطوير الويب");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("student-chat-contacts.png"),
    fullPage: true,
  });

  await contact.click();
  await expect(page.getByRole("textbox", { name: `رسالة إلى ${MENTOR.fullName}` })).toBeVisible();
  const post = calls.find((c) => c.method === "POST" && c.path === "/chat/conversations");
  expect(post?.body).toEqual({ userId: MENTOR.userId });
  // بعد بدء المحادثة يختفي المرشد من «ابدأ محادثة» — لا نسخة ثانية.
  await expect(page.getByText("ابدأ محادثة مع مرشدك")).toBeHidden();
  expect(errors).toEqual([]);
});
