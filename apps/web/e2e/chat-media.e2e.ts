import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from "./fixtures";
import { studentResponse } from "./studentFixtures";

/**
 * صور ومقاطع في محادثة الطالب والمرشد (1.99.0): العرض داخل الفقاعة، العارض
 * بملء الشاشة، والإرفاق برفع مباشر إلى التخزين ثم الإرسال بمعرّف المرفق.
 * الروابط الموقّعة هنا مسارات محلية يعترضها الاختبار مكان R2.
 */

const STUDENT = { id: "student-fixture", fullName: "طالبة التجربة", role: "STUDENT", avatarUrl: null };
const MENTOR = { id: "mentor-1", fullName: "معاذ الشنقيطي", role: "MENTOR", avatarUrl: "/mentors/ahmed-mubaraki.webp" };

const PHOTO_A = "/mentors/ahmed-alharbi.webp";
const PHOTO_B = "/mentors/raghad-aljohani.webp";
const PHOTO_C = "/mentors/iman-albalawi.webp";
const CLIP = "/__media/chat-clip.mp4";
const HERE = dirname(fileURLToPath(import.meta.url));
const CLIP_FILE = join(HERE, "assets", "chat-clip.mp4");
const UPLOAD_FILE = join(HERE, "..", "public", "mentors", "ahmed-alharbi.webp");

const at = (daysAgo: number, hour: number, minute = 15) => {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
};

function media(id: string, url: string, kind: "IMAGE" | "VIDEO", extra: Record<string, unknown> = {}) {
  return {
    id,
    kind,
    contentType: kind === "VIDEO" ? "video/mp4" : "image/webp",
    size: kind === "VIDEO" ? 17_390 : 48_000,
    fileName: kind === "VIDEO" ? "شرح-الخطوة.mp4" : `${id}.webp`,
    width: kind === "VIDEO" ? 320 : 600,
    height: kind === "VIDEO" ? 180 : 600,
    durationMs: kind === "VIDEO" ? 2_000 : null,
    url,
    downloadUrl: `${url}?download=1`,
    ...extra,
  };
}

const THREAD = [
  { id: "m1", sender: STUDENT, body: "هذي لقطة الخطأ اللي يطلع لي عند التشغيل", createdAt: at(0, 9),
    attachments: [media("a1", PHOTO_A, "IMAGE")] },
  { id: "m2", sender: STUDENT, body: "", createdAt: at(0, 9, 16),
    attachments: [media("a2", PHOTO_B, "IMAGE"), media("a3", PHOTO_C, "IMAGE"), media("a4", PHOTO_A, "IMAGE")] },
  { id: "m3", sender: MENTOR, body: "", createdAt: at(0, 10),
    attachments: [media("a5", CLIP, "VIDEO")] },
  { id: "m4", sender: MENTOR, body: "شاهدي المقطع — المشكلة في مسار الملف، صحّحيه وجرّبي مرة ثانية.", createdAt: at(0, 10, 2),
    attachments: [] },
];

for (const width of [390, 768, 1440]) {
  test(`student sends and views chat media at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await signIn(context, "STUDENT");
    const errors = collectPageErrors(page);
    const conversation = {
      id: "c1", lastMessageAt: at(0, 10, 2), unreadCount: 0, canSend: true,
      participants: [
        { userId: STUDENT.id, user: STUDENT },
        { userId: MENTOR.id, user: MENTOR },
      ],
      messages: [{ id: "m3", body: "", createdAt: at(0, 10), sender: MENTOR, attachments: [{ kind: "VIDEO" }] }],
    };
    const calls = await mockApi(context, ({ path, method }) => {
      if (path === "/chat/contacts") return [];
      if (path === "/chat/conversations") return [conversation];
      if (path === "/chat/conversations/c1/messages" && method === "GET")
        return THREAD.map((m) => ({ ...m, conversationId: "c1", senderId: m.sender.id })).reverse();
      if (path === "/chat/conversations/c1/attachments" && method === "POST")
        return {
          attachmentId: "att-new",
          uploadUrl: new URL("/__r2/upload?X-Amz-Signature=test", page.url()).toString(),
          contentType: "image/webp",
          kind: "IMAGE",
        };
      if (path === "/chat/conversations/c1/messages" && method === "POST") return { id: "new" };
      return studentResponse(path);
    });
    // بعد `mockApi` فتسبقه: التخزين المعترَض (رفع PUT وملف المقطع).
    const puts: string[] = [];
    await context.route("**/__r2/**", async (route) => {
      puts.push(`${route.request().method()} ${route.request().headers()["content-type"]}`);
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fulfill({ status: 200, body: "" });
    });
    await context.route("**/__media/**", (route) =>
      route.fulfill({ status: 200, contentType: "video/mp4", body: readFileSync(CLIP_FILE) }),
    );

    await page.goto("/student/chat");
    const row = page.getByRole("button", { name: new RegExp(`^${MENTOR.fullName}`) });
    // التحميل الأول أبطأ حين تعمل الاختبارات بالتوازي.
    await expect(row).toContainText("مقطع فيديو", { timeout: 15_000 });
    await row.click();

    const thread = page.getByRole("region", { name: `محادثتك مع ${MENTOR.fullName}` });
    await expect(thread.getByText("هذي لقطة الخطأ")).toBeVisible();
    const tiles = thread.getByRole("button", { name: /^فتح (الصورة|المقطع)/ });
    await expect(tiles).toHaveCount(5);
    // كل الصور حُمّلت فعلاً — لا مربّعات وميض باقية.
    await expect.poll(() =>
      thread.locator(".chat-media-tile img").evaluateAll((imgs) =>
        imgs.every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)),
    ).toBe(true);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`chat-media-thread-${width}.png`) });

    // العارض: الصورة الثانية من رسالة الصور الثلاث، والتنقّل بالأسهم.
    await thread.getByRole("button", { name: "فتح الصورة a3.webp" }).click();
    const viewer = page.getByRole("dialog", { name: "عرض الصورة" });
    await expect(viewer).toContainText(/(2|٢) من (3|٣)/);
    await expect(viewer.getByRole("link", { name: /تنزيل a3\.webp/ })).toHaveAttribute("href", `${PHOTO_C}?download=1`);
    await page.screenshot({ path: testInfo.outputPath(`chat-media-viewer-${width}.png`), animations: "disabled" });
    await page.keyboard.press("ArrowLeft");
    await expect(viewer).toContainText(/(3|٣) من (3|٣)/);
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    // المقطع يُفتح بمشغّل كامل.
    await thread.getByRole("button", { name: /^فتح المقطع/ }).click();
    const player = page.getByRole("dialog", { name: "عرض المقطع" });
    await expect(player.locator("video[controls]")).toBeVisible();
    await expect.poll(() => player.locator("video").evaluate((v) => (v as HTMLVideoElement).readyState)).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath(`chat-media-video-${width}.png`), animations: "disabled" });
    await player.getByRole("button", { name: "إغلاق" }).click();
    await expect(player).toBeHidden();

    // ملف غير مدعوم يُرفض قبل أي رفع، برسالة بجوار الخانة.
    const picker = page.locator('input[type="file"]');
    await picker.setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    await expect(page.locator(".collab-chat-error[role=alert]")).toContainText("ليس صورة أو مقطعاً مدعوماً");
    expect(calls.some((c) => c.path === "/chat/conversations/c1/attachments")).toBe(false);

    // الإرفاق: الرفع يبدأ لحظة الاختيار، والإرسال يحمل معرّف المرفق والتعليق.
    await picker.setInputFiles(UPLOAD_FILE);
    const tray = page.getByRole("list", { name: "الوسائط المرفقة" });
    await expect(tray.getByRole("listitem")).toHaveCount(1);
    await expect(tray.getByLabel(/جاهز$/)).toBeVisible();
    expect(puts).toEqual(["PUT image/webp"]);
    const ticket = calls.find((c) => c.method === "POST" && c.path === "/chat/conversations/c1/attachments");
    expect(ticket?.body).toMatchObject({ contentType: "image/webp", width: expect.any(Number), height: expect.any(Number) });

    const input = page.getByRole("textbox", { name: `رسالة إلى ${MENTOR.fullName}` });
    await input.fill("وهذي بعد التصحيح");
    await page.screenshot({ path: testInfo.outputPath(`chat-media-compose-${width}.png`) });
    await input.press("Enter");
    await expect.poll(() =>
      calls.find((c) => c.method === "POST" && c.path === "/chat/conversations/c1/messages")?.body,
    ).toEqual({ body: "وهذي بعد التصحيح", attachmentIds: ["att-new"] });
    await expect(tray).toBeHidden();
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
}

test("removing a pending upload discards it on the server", async ({ page, context }) => {
  await signIn(context, "STUDENT");
  const conversation = {
    id: "c1", lastMessageAt: at(0, 10), unreadCount: 0, canSend: true,
    participants: [{ userId: STUDENT.id, user: STUDENT }, { userId: MENTOR.id, user: MENTOR }],
    messages: [],
  };
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === "/chat/conversations") return [conversation];
    if (path === "/chat/conversations/c1/attachments" && method === "POST")
      return { attachmentId: "att-x", uploadUrl: new URL("/__r2/u", page.url()).toString(), contentType: "image/webp", kind: "IMAGE" };
    return studentResponse(path);
  });
  await context.route("**/__r2/**", (route) => route.fulfill({ status: 200, body: "" }));

  await page.goto("/student/chat");
  await page.getByRole("button", { name: new RegExp(`^${MENTOR.fullName}`) }).click();
  await page.locator('input[type="file"]').setInputFiles(UPLOAD_FILE);
  const tray = page.getByRole("list", { name: "الوسائط المرفقة" });
  await expect(tray.getByLabel(/جاهز$/)).toBeVisible();
  await tray.getByRole("button", { name: /^إزالة/ }).click();
  await expect(tray).toBeHidden();
  await expect.poll(() => calls.some((c) => c.method === "DELETE" && c.path === "/chat/attachments/att-x")).toBe(true);
  // بلا نصّ ولا وسائط لا إرسال.
  await expect(page.getByRole("button", { name: "إرسال" })).toBeDisabled();
});

test("admin review shows media, including deleted messages", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  const summary = {
    id: "c1", subject: null, deletedAt: null, lastMessageAt: at(0, 10),
    participants: [{ user: STUDENT }, { user: MENTOR }], _count: { messages: 2 },
    messages: [{ body: "", deletedAt: null, attachments: [{ kind: "IMAGE" }] }],
  };
  await mockApi(context, ({ path }) => {
    if (path === "/chat/admin/conversations") return { items: [summary], total: 1, page: 1, totalPages: 1 };
    if (path === "/chat/admin/conversations/c1")
      return {
        conversation: summary,
        items: [
          { id: "m1", body: "", createdAt: at(0, 9), deletedAt: at(0, 9, 30), sender: STUDENT,
            attachments: [media("a1", PHOTO_A, "IMAGE")] },
          { id: "m2", body: "تمام", createdAt: at(0, 10), deletedAt: null, sender: MENTOR,
            attachments: [media("a2", PHOTO_B, "IMAGE"), media("a3", PHOTO_C, "IMAGE")] },
        ],
        total: 2, page: 1, totalPages: 1,
      };
    return undefined;
  });

  await page.goto("/admin/chat");
  const row = page.getByRole("button", { name: /طالبة التجربة ↔ معاذ الشنقيطي/ });
  await expect(row).toContainText("صورة", { timeout: 15_000 });
  await row.click();
  const thread = page.getByRole("region", { name: "سجل المحادثة" });
  await expect(thread.getByText("حذفها المرسل — ظاهرة للإدارة فقط")).toBeVisible();
  await expect(thread.getByRole("button", { name: /^فتح الصورة/ })).toHaveCount(3);
  await page.screenshot({ path: testInfo.outputPath("admin-chat-media.png") });
  await thread.getByRole("button", { name: "فتح الصورة a1.webp" }).click();
  await expect(page.getByRole("dialog", { name: "عرض الصورة" })).toContainText(STUDENT.fullName);
});

test("a video the browser cannot decode still opens with a download fallback", async ({ page, context }, testInfo) => {
  await signIn(context, "STUDENT");
  const errors = collectPageErrors(page);
  const conversation = {
    id: "c1", lastMessageAt: at(0, 10), unreadCount: 0, canSend: true,
    participants: [{ userId: STUDENT.id, user: STUDENT }, { userId: MENTOR.id, user: MENTOR }],
    messages: [],
  };
  const hevc = media("hevc", "/__media/hevc.mov", "VIDEO", { contentType: "video/quicktime", fileName: "IMG_0042.mov" });
  await mockApi(context, ({ path, method }) => {
    if (path === "/chat/conversations") return [conversation];
    if (path === "/chat/conversations/c1/messages" && method === "GET")
      return [{ id: "m1", conversationId: "c1", senderId: MENTOR.id, sender: MENTOR, body: "", createdAt: at(0, 10), attachments: [hevc] }];
    return studentResponse(path);
  });
  await context.route("**/__media/**", (route) =>
    route.fulfill({ status: 200, contentType: "video/quicktime", body: Buffer.from("not a decodable movie") }),
  );

  await page.goto("/student/chat");
  await page.getByRole("button", { name: new RegExp(`^${MENTOR.fullName}`) }).click();
  const tile = page.getByRole("button", { name: "فتح المقطع IMG_0042.mov" });
  await expect(tile).toHaveClass(/is-unplayable/, { timeout: 15_000 });
  await tile.click();
  const viewer = page.getByRole("dialog", { name: "عرض المقطع" });
  await expect(viewer.getByText("لا يدعم هذا المتصفّح تشغيل المقطع")).toBeVisible();
  await expect(viewer.getByRole("link", { name: /تنزيل المقطع/ })).toHaveAttribute("href", "/__media/hevc.mov?download=1");
  await page.screenshot({ path: testInfo.outputPath("chat-media-unplayable.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});