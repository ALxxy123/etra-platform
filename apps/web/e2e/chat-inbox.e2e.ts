import { expect, test } from "@playwright/test";
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from "./fixtures";
import { studentResponse } from "./studentFixtures";

/**
 * واجهة المحادثات بلوحتين (1.50.0): صندوق مراقبة الأدمن، ومحادثات الطالب.
 * والصور الشخصية تُفتح مكبّرة بالنقر (1.51.0).
 * على الجوال لوحة واحدة في كل مرة — القائمة، ثم السجلّ بزرّ عودة.
 */

const STUDENT = { id: "student-fixture", fullName: "طالبة التجربة", role: "STUDENT", avatarUrl: null };
const PHOTO = "/mentors/hadeel-alhazmi.webp";
const MENTOR = { id: "mentor-1", fullName: "معاذ الشنقيطي", role: "MENTOR", avatarUrl: PHOTO };
const OTHER = { id: "student-2", fullName: "هديل سعود", role: "STUDENT", avatarUrl: null };

const at = (daysAgo: number, hour: number) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 15, 0, 0);
  return date.toISOString();
};

const LAST_BODY = "ابد أسألي الي ودك، وبالتوفيق 🌟";
const THREAD = [
  { id: "m1", sender: STUDENT, body: "السلام عليكم، عندي سؤال عن الواجب الثالث", createdAt: at(1, 18), deletedAt: null },
  { id: "m2", sender: STUDENT, body: "هل التسليم يكون ملف واحد أو رابط مستودع؟", createdAt: at(1, 18), deletedAt: null },
  { id: "m3", sender: MENTOR, body: "وعليكم السلام، رابط المستودع يكفي مع ملف README يشرح طريقة التشغيل.", createdAt: at(1, 19), deletedAt: null },
  { id: "m4", sender: STUDENT, body: "رسالة حذفها الطالب", createdAt: at(0, 9), deletedAt: at(0, 10) },
  { id: "m5", sender: MENTOR, body: LAST_BODY, createdAt: at(0, 11), deletedAt: null },
];

const SUMMARIES = [
  {
    id: "c1", subject: null, deletedAt: null, lastMessageAt: at(0, 11),
    participants: [{ user: STUDENT }, { user: MENTOR }], _count: { messages: 5 },
    messages: [{ body: LAST_BODY, deletedAt: null }],
  },
  {
    id: "c2", subject: null, deletedAt: at(3, 9), lastMessageAt: at(4, 20),
    participants: [{ user: OTHER }, { user: MENTOR }], _count: { messages: 12 },
    messages: [{ body: "اهلا وسهلا المعسكرات المجانية (اللي بالشراكة) غير مسجلة بالمنصة ولا تحفظ بالمنصة اللي تظهر بالمنصة", deletedAt: null }],
  },
  {
    id: "c3", subject: null, deletedAt: null, lastMessageAt: null,
    participants: [{ user: OTHER }, { user: STUDENT }], _count: { messages: 0 }, messages: [],
  },
];

for (const width of [390, 768, 1440]) {
  test(`admin monitor reads a conversation at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await signIn(context, "ADMIN");
    const errors = collectPageErrors(page);
    const calls = await mockApi(context, ({ path }) => {
      if (path === "/chat/admin/conversations") return { items: SUMMARIES, total: 3, page: 1, totalPages: 1 };
      if (path === "/chat/admin/conversations/c1")
        return { conversation: SUMMARIES[0], items: THREAD, total: 5, page: 1, totalPages: 1 };
      return undefined;
    });

    await page.goto("/admin/chat");
    const row = page.getByRole("button", { name: /طالبة التجربة ↔ معاذ الشنقيطي/ });
    await expect(row).toBeVisible();
    await expect(page.getByText("3 محادثة").or(page.getByText("٣ محادثة"))).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`admin-chat-list-${width}.png`) });

    await page.getByRole("button", { name: "المحذوفة", exact: true }).click();
    await expect.poll(() => calls.some((c) => c.request.url().includes("status=deleted"))).toBe(true);
    await page.getByRole("button", { name: "الكل", exact: true }).click();

    await row.click();
    const thread = page.getByRole("region", { name: "سجل المحادثة" });
    await expect(thread.getByText("رابط المستودع يكفي")).toBeVisible();
    // الصورة في رأس السجلّ تُفتح مكبّرة، وEsc يغلقها.
    await thread.getByRole("button", { name: `عرض صورة ${MENTOR.fullName}` }).first().click();
    const viewer = page.getByRole("dialog", { name: `صورة ${MENTOR.fullName}` });
    await expect(viewer.getByRole("img")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`admin-chat-photo-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(thread.getByText("حذفها المرسل — ظاهرة للإدارة فقط")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`admin-chat-thread-${width}.png`) });

    if (width < 900) {
      await expect(row).toBeHidden();
      await page.getByRole("button", { name: "العودة إلى القائمة" }).click();
      await expect(row).toBeVisible();
    } else {
      await expect(row).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test(`student chat shows list and thread at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await signIn(context, "STUDENT");
    const errors = collectPageErrors(page);
    const conversation = {
      id: "c1", lastMessageAt: at(0, 11), unreadCount: 2, canSend: true,
      participants: [
        { userId: STUDENT.id, user: STUDENT },
        { userId: MENTOR.id, user: MENTOR },
      ],
      messages: [{ id: "m5", body: LAST_BODY, createdAt: at(0, 11), sender: MENTOR }],
    };
    const readonly = {
      ...conversation, id: "c2", unreadCount: 0, canSend: false, lastMessageAt: at(5, 10),
      participants: [{ userId: STUDENT.id, user: STUDENT }, { userId: OTHER.id, user: { ...OTHER, role: "MENTOR" } }],
      messages: [{ id: "x", body: "شكراً لك", createdAt: at(5, 10), sender: STUDENT }],
    };
    const calls = await mockApi(context, ({ path, method }) => {
      if (path === "/chat/contacts") return [];
      if (path === "/chat/conversations") return [conversation, readonly];
      if (path === "/chat/conversations/c1/messages" && method === "GET")
        return THREAD.filter((m) => !m.deletedAt)
          .map((m) => ({ ...m, conversationId: "c1", senderId: m.sender.id }))
          .reverse();
      if (path === "/chat/conversations/c1/messages" && method === "POST") return { id: "new" };
      return studentResponse(path);
    });

    await page.goto("/student/chat");
    const row = page.getByRole("button", { name: new RegExp(`^${MENTOR.fullName}`) });
    await expect(row).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`student-chat-list-${width}.png`) });

    await row.click();
    const input = page.getByRole("textbox", { name: `رسالة إلى ${MENTOR.fullName}` });
    await expect(input).toBeVisible();
    await expect(page.getByText("رابط المستودع يكفي")).toBeVisible();
    await input.fill("شكراً، وصلت الفكرة");
    await page.screenshot({ path: testInfo.outputPath(`student-chat-thread-${width}.png`) });
    await input.press("Enter");
    await expect.poll(() =>
      calls.find((c) => c.method === "POST" && c.path === "/chat/conversations/c1/messages")?.body,
    ).toEqual({ body: "شكراً، وصلت الفكرة" });
    await expectNoHorizontalOverflow(page);

    if (width < 960) {
      await page.getByRole("button", { name: "العودة إلى المحادثات" }).click();
    }
    await page.getByRole("button", { name: new RegExp(OTHER.fullName) }).click();
    await expect(page.getByText("المحادثة للقراءة فقط")).toBeVisible();
    await expect(page.getByRole("textbox", { name: /رسالة إلى/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

const USERS = [
  { id: "u1", fullName: MENTOR.fullName, email: "mentor@example.test", role: "MENTOR", status: "ACTIVE", avatarUrl: PHOTO },
  { id: "u2", fullName: OTHER.fullName, email: "student@example.test", role: "STUDENT", status: "ACTIVE", avatarUrl: null },
];

for (const width of [390, 1440]) {
  test(`admin users show profile photos that open large at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await signIn(context, "ADMIN");
    const errors = collectPageErrors(page);
    await mockApi(context, ({ path }) => {
      if (path === "/users") return { items: USERS, total: 2, page: 1, pageSize: 20, totalPages: 1 };
      if (path === "/users/u1") return { ...USERS[0], createdAt: at(30, 9) };
      return undefined;
    });

    await page.goto("/admin/users");
    const photo = page.getByRole("button", { name: `عرض صورة ${MENTOR.fullName}` });
    await expect(photo).toBeVisible();
    // من لا صورة له يبقى بحرفه الأول، ولا زرّ يفتح فراغاً.
    await expect(page.getByRole("button", { name: `عرض صورة ${OTHER.fullName}` })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`admin-users-${width}.png`) });

    await photo.click();
    const viewer = page.getByRole("dialog", { name: `صورة ${MENTOR.fullName}` });
    await expect(viewer).toContainText("مرشد");
    // لا مطّ فوق المقاس الحقيقي — المطّ هو ما جعل صور قوقل ٩٦ بكسل «مكسّرة» (1.51.1).
    const big = viewer.getByRole("img");
    await expect.poll(() => big.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect.poll(() =>
      big.evaluate((img: HTMLImageElement) => img.getBoundingClientRect().width <= Math.max(160, img.naturalWidth) + 1),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`admin-users-photo-${width}.png`) });
    await viewer.getByRole("button", { name: "إغلاق" }).click();
    await expect(viewer).toBeHidden();

    await page.goto("/admin/users/mentors/u1");
    await expect(page.getByRole("button", { name: `عرض صورة ${MENTOR.fullName}` })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`admin-user-detail-${width}.png`) });
    expect(errors).toEqual([]);
  });
}
