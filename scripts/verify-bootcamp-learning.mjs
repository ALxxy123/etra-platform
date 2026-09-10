// Run against a local web dev server: node scripts/verify-bootcamp-learning.mjs
// API fixtures are intercepted in an isolated browser; no real accounts or writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.BOOTCAMP_TEST_URL ?? "http://localhost:3000";
assert.ok(
  ["localhost", "127.0.0.1"].includes(new URL(origin).hostname),
  "Use a local development server",
);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
});
const errors = [];
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
const courseId = "11111111-1111-4111-8111-111111111111";
let assignments = [];
let savedPayload;
await context.addInitScript(() => {
  sessionStorage.setItem("etra-auth", "1");
  sessionStorage.setItem("etra-access-token", "local-test-fixture");
  sessionStorage.setItem(
    "etra-user",
    JSON.stringify({
      id: "mentor-fixture",
      fullName: "مرشد التجربة",
      email: "mentor@example.test",
      role: "MENTOR",
    }),
  );
  localStorage.setItem("etra-role", "mentor");
  history.replaceState(null, "", "/mentor/assignments");
});
await page.route("**/api/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname.replace(/^\/api/, "");
  let data = [];
  if (path === "/courses") data = { items: [], total: 0 };
  if (path === "/courses/bootcamps/mentor/list")
    data = [{ course: { id: courseId, title: "معسكر تطوير الويب" } }];
  if (path === "/assignments/submissions/pending")
    data = { items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 };
  if (path === "/assignments" && request.method() === "GET") data = assignments;
  if (path === "/assignments" && request.method() === "POST") {
    savedPayload = request.postDataJSON();
    data = { id: "assignment-fixture", ...savedPayload };
    assignments.push(data);
  }
  if (
    path === "/assignments/assignment-fixture" &&
    request.method() === "PATCH"
  ) {
    savedPayload = request.postDataJSON();
    assignments[0] = { ...assignments[0], ...savedPayload };
    data = assignments[0];
  }
  if (
    path === "/assignments/assignment-fixture" &&
    request.method() === "DELETE"
  )
    assignments = [];
  await route.fulfill({ json: { success: true, data } });
});
try {
  await page.goto(origin);
  await page
    .getByRole("heading", { name: "واجبات ومشاريع المعسكر", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "إضافة مهمة" }).click();
  await page.getByLabel("نوع المهمة", { exact: true }).selectOption("PROJECT");
  await page
    .getByLabel("العنوان", { exact: true })
    .fill("مشروع بناء منصة تعليمية");
  await page
    .getByLabel("الفكرة والهدف")
    .fill("تطبيق مهارات المعسكر على مشروع متكامل.");
  await page
    .getByLabel("المتطلبات وخطوات التنفيذ")
    .fill("واجهة متجاوبة\nتجربة عربية واضحة");
  await page
    .getByLabel("المخرجات المطلوب تسليمها")
    .fill("رابط المشروع وملف شرح التنفيذ");
  await page
    .getByLabel("معايير التقييم")
    .fill("صحة التنفيذ ٦٠٪ وجودة التجربة ٤٠٪");
  await page.getByLabel("الدرجة النهائية", { exact: true }).fill("200");
  await page.getByRole("checkbox").check();
  await mkdir("output/bootcamp-learning", { recursive: true });
  await page.screenshot({
    path: "output/bootcamp-learning/mentor-form-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "حفظ المهمة", exact: true }).click();
  await page
    .getByRole("heading", { name: "مشروع بناء منصة تعليمية", exact: true })
    .waitFor();
  assert.equal(savedPayload.kind, "PROJECT");
  assert.equal(savedPayload.isRequired, true);
  assert.equal(savedPayload.maxScore, 200);
  assert.equal(savedPayload.courseId, courseId);
  assert.equal(savedPayload.deliverables, "رابط المشروع وملف شرح التنفيذ");
  await page.getByRole("button", { name: "تعديل", exact: true }).click();
  assert.equal(
    await page.getByLabel("معايير التقييم").inputValue(),
    "صحة التنفيذ ٦٠٪ وجودة التجربة ٤٠٪",
  );
  await page.getByRole("checkbox").uncheck();
  await page.getByLabel("موعد التسليم (اختياري)").fill("2026-10-10T16:30");
  await page.getByRole("button", { name: "حفظ المهمة", exact: true }).click();
  await page
    .getByRole("heading", { name: "مشروع بناء منصة تعليمية", exact: true })
    .waitFor();
  assert.equal(savedPayload.isRequired, false);
  assert.ok(savedPayload.dueAt.endsWith("Z"));
  await shotAllWidths(page, "mentor-list");
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.getByRole("button", { name: "إضافة مهمة" }).click();
  await shotAllWidths(page, "mentor-form");
  await page.getByRole("button", { name: "إلغاء", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "حذف", exact: true }).click();
  await page.getByRole("button", { name: "تأكيد الحذف", exact: true }).click();
  await page.getByRole("heading", { name: "ابدأ بأول مهمة لمعسكرك" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: mentor creates, edits and deletes a required project; Arabic fields persist; mobile has no overflow; no runtime errors.",
  );
  await studentScenario();
} finally {
  await browser.close();
}

/**
 * Student: a live bootcamp where one ended session has no recorded attendance
 * but a published replay, plus a required project and optional homework.
 */
async function studentScenario() {
  const student = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
  });
  const studentErrors = [];
  const view = await student.newPage();
  view.on("pageerror", (error) => studentErrors.push(error.message));
  const day = 24 * 3600 * 1000;
  const iso = (offset) => new Date(Date.now() + offset).toISOString();
  const bootcamp = {
    state: "RUNNING",
    enrollmentOpen: false,
    closedReason: "ENROLLMENT_CLOSED",
    seatsLeft: null,
    seatsTaken: 12,
    refundable: false,
    mentor: { id: "mentor-fixture", fullName: "مرشد التجربة" },
    discordUrl: "https://discord.gg/fixture",
    joinUrl: "https://discord.gg/fixture",
    course: {
      id: courseId,
      title: "معسكر تطوير الويب",
      slug: "web-bootcamp",
      shortDescription: null,
      description: null,
      thumbnailUrl: null,
      price: 0,
      compareAtPrice: null,
      isFree: true,
      level: "BEGINNER",
      durationMinutes: 0,
      startsAt: iso(-5 * day),
      endsAt: iso(20 * day),
      seats: null,
      deliveryMode: "LIVE",
    },
    sessions: [
      { id: "s-missed", title: "أساسيات React", startAt: iso(-3 * day), endAt: iso(-3 * day + 7200000), status: "COMPLETED", recordingUrl: "https://video.example/replay-1", attended: false },
      { id: "s-seen", title: "إدارة الحالة", startAt: iso(-1 * day), endAt: iso(-1 * day + 7200000), status: "COMPLETED", recordingUrl: "https://video.example/replay-2", attended: true },
      { id: "s-next", title: "الربط مع الخادم", startAt: iso(2 * day), endAt: iso(2 * day + 7200000), status: "SCHEDULED", recordingUrl: null, attended: false },
    ],
  };
  const work = [
    { id: "hw-1", courseId, title: "تمرين المكوّنات", kind: "HOMEWORK", isRequired: false, maxScore: 100, description: "حوّل الصفحة إلى مكوّنات.", dueAt: iso(3 * day) },
    { id: "pj-1", courseId, title: "مشروع المتجر", kind: "PROJECT", isRequired: true, maxScore: 200, description: "ابنِ متجراً مصغّراً.", requirements: "سلة\nدفع تجريبي", deliverables: "رابط المستودع", rubric: "التنفيذ ٦٠٪", dueAt: null },
  ];
  let mine = [];
  let submitted;
  await student.addInitScript((id) => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem(
      "etra-user",
      JSON.stringify({ id: "student-fixture", fullName: "طالب التجربة", email: "student@example.test", role: "STUDENT" }),
    );
    localStorage.setItem("etra-role", "student");
    history.replaceState(null, "", `/student/bootcamps/${id}`);
  }, courseId);
  await view.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    let data = [];
    if (path === `/courses/bootcamps/${courseId}/enrolled`) data = bootcamp;
    if (path === `/enrollments/${courseId}/progress`)
      data = { progressPercent: 50, lessonProgress: [{ lessonId: "l1", status: "COMPLETED" }] };
    if (path === `/courses/${courseId}/structure`)
      data = { modules: [{ title: "الوحدة الأولى", lessons: [{ id: "l1", title: "مقدمة" }, { id: "l2", title: "JSX بالتفصيل" }] }] };
    if (path === "/assignments" && request.method() === "GET") data = work;
    if (path === "/assignments/mine") data = mine;
    if (path === "/assignments/pj-1/submit") {
      submitted = request.postDataJSON();
      mine = [{ id: "sub-1", assignmentId: "pj-1", status: "SUBMITTED", ...submitted, submittedAt: new Date().toISOString() }];
      data = mine[0];
    }
    await route.fulfill({ json: { success: true, data } });
  });

  await view.goto(origin);
  await view.getByRole("heading", { name: "معسكر تطوير الويب", level: 1 }).waitFor();
  await view.getByText("جلسة واحدة لم يُسجَّل حضورك فيها").waitFor();
  const replays = view.locator("#recordings li");
  assert.equal(await replays.count(), 2);
  assert.match(await replays.first().innerText(), /أساسيات React/);
  assert.match(await replays.first().innerText(), /لم يُسجَّل حضورك/);
  await view.getByText("JSX بالتفصيل").waitFor();
  await view.getByRole("heading", { name: "طريقك إلى الشهادة" }).waitFor();
  assert.match(await view.locator(".student-bootcamp__cert").innerText(), /٠ من ١ مسلَّمة/);
  await view.getByText("رابط المستودع").waitFor();
  await view.screenshot({ path: "output/bootcamp-learning/student-live-desktop.png", fullPage: true });

  const project = view.locator("#work-pj-1");
  await project.getByRole("button", { name: "ابدأ التسليم" }).click();
  await project.getByLabel("نص التسليم").fill("نفّذت السلة والدفع التجريبي.");
  await project.getByLabel("رابط الملف أو المشروع").fill("https://github.com/example/store");
  await project.getByRole("button", { name: "إرسال التسليم" }).click();
  await project.getByText("قيد المراجعة").waitFor();
  assert.equal(submitted.fileUrl, "https://github.com/example/store");
  assert.match(await view.locator(".student-bootcamp__cert").innerText(), /١ من ١ مسلَّمة/);

  await project.getByRole("button", { name: "عدّل تسليمك" }).waitFor();
  await shotAllWidths(view, "student-live");

  // Recorded bootcamp: no schedule, content-first.
  bootcamp.course = { ...bootcamp.course, deliveryMode: "RECORDED", startsAt: null, endsAt: null };
  bootcamp.sessions = [];
  await view.setViewportSize({ width: 1440, height: 1050 });
  await view.reload();
  await view.getByText("تابع من حيث توقفت").waitFor();
  assert.equal(await view.locator("#sessions").count(), 0, "Recorded bootcamp shows no live schedule");
  assert.equal(await view.locator(".student-bootcamp__catchup").count(), 0);
  await shotAllWidths(view, "student-recorded");

  assert.deepEqual(studentErrors, []);
  console.log(
    "PASS: student sees missed-session catch-up, replays first, next lesson, certificate path; submits a required project; recorded view is content-first; no overflow at 390/768/1440; no runtime errors.",
  );
  await student.close();
}

async function shotAllWidths(target, name) {
  for (const [label, width, height] of [["mobile", 390, 844], ["tablet", 768, 1024], ["laptop", 1440, 1050]]) {
    await target.setViewportSize({ width, height });
    await target.waitForTimeout(150);
    await target.screenshot({ path: `output/bootcamp-learning/${name}-${label}.png`, fullPage: true });
    const overflow = await target.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${name} overflows horizontally by ${overflow}px at ${width}px`);
    // A clipped card is invisible to the page-level check when an ancestor hides overflow.
    const clipped = await target.evaluate(() =>
      [...document.querySelectorAll(
        ".etra-card, .mentor-card, .mentor-work, .bootcamp-work__card, .student-bootcamp__next, .student-bootcamp__cert, .student-bootcamp__session, .student-bootcamp__replays li, .student-bootcamp__catchup",
      )]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1))
        .map(({ el, rect }) => `${el.className.split(" ")[0]} [${Math.round(rect.left)}, ${Math.round(rect.right)}]`),
    );
    assert.deepEqual(clipped, [], `${name} has cards outside the viewport at ${width}px`);
  }
}
