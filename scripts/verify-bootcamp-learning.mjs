// Run against a local server for the web app:
//   node scripts/serve-web-out.mjs & BOOTCAMP_TEST_URL=http://127.0.0.1:4173 node scripts/verify-bootcamp-learning.mjs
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
  await mentorScheduleScenario();
} finally {
  await browser.close();
}

/** Mentor: builds a live bootcamp schedule, edits the preview, publishes, and is blocked on overlap. */
async function mentorScheduleScenario() {
  const mentor = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
  await mentor.clock.setFixedTime(new Date("2026-09-12T09:00:00.000Z"));
  const view = await mentor.newPage();
  const pageErrors = [];
  view.on("pageerror", (error) => pageErrors.push(error.message));
  let published = [];
  let payload;
  await mentor.addInitScript(() => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem(
      "etra-user",
      JSON.stringify({ id: "mentor-fixture", fullName: "مرشد التجربة", email: "mentor@example.test", role: "MENTOR" }),
    );
    localStorage.setItem("etra-role", "mentor");
    history.replaceState(null, "", "/mentor/bootcamps");
  });
  await view.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    let data = [];
    if (path === "/courses/bootcamps/mentor/list")
      data = [{ course: { id: courseId, title: "معسكر تطوير الويب", deliveryMode: "LIVE", startsAt: null }, discordUrl: "https://discord.gg/camp" }];
    if (path === `/sessions/course/${courseId}`) data = published;
    if (path === `/sessions/course/${courseId}/batch`) {
      payload = request.postDataJSON();
      published = payload.sessions.map((s, i) => ({
        id: `pub-${i}`, ...s, status: "SCHEDULED", kind: "GROUP", capacity: 200, participants: [{ studentId: "a" }, { studentId: "b" }], actionItems: [],
      }));
      data = published;
    }
    await route.fulfill({ json: { success: true, data } });
  });

  await view.goto(origin);
  await view.getByRole("heading", { name: "جداول معسكراتي" }).waitFor();
  const preview = view.locator(".bcs__preview li");
  assert.equal(await preview.count(), 6, "Default: Sun/Tue/Thu × 6 sessions");
  await view.getByRole("button", { name: "الإثنين" }).click();
  assert.equal(await view.getByRole("button", { name: "الإثنين" }).getAttribute("aria-pressed"), "true");
  await view.getByLabel("عدد الجلسات").fill("4");
  assert.equal(await preview.count(), 4);
  await preview.first().getByLabel("الاسم").fill("انطلاقة المعسكر");
  await preview.last().getByRole("button", { name: /احذف/ }).click();
  assert.equal(await preview.count(), 3);
  await shotAllWidths(view, "mentor-schedule");
  await view.setViewportSize({ width: 1440, height: 1050 });

  await view.getByRole("button", { name: /نشر الجدول/ }).click();
  await view.getByText(/نُشرت ٣ جلسات/).waitFor();
  assert.equal(payload.sessions.length, 3);
  assert.equal(payload.sessions[0].title, "انطلاقة المعسكر");
  // Sunday 13 Sep, 20:00 Riyadh = 17:00Z; Monday 14 Sep next.
  assert.equal(payload.sessions[0].startAt, "2026-09-13T17:00:00.000Z");
  assert.equal(payload.sessions[1].startAt, "2026-09-14T17:00:00.000Z");
  assert.equal(payload.sessions[0].meetingUrl, "https://discord.gg/camp");
  assert.equal(await view.locator(".bcs__session").count(), 3);

  // The regenerated preview now collides with the published sessions: publishing is blocked.
  await view.getByText("تتداخل مع جلسة أخرى").first().waitFor();
  assert.equal(await view.getByRole("button", { name: /نشر الجدول/ }).isDisabled(), true);
  await shotAllWidths(view, "mentor-schedule-published");
  assert.deepEqual(pageErrors, []);
  console.log(
    "PASS: mentor builds a schedule (days, Riyadh time, names, link), edits the preview, publishes once, and overlaps are blocked; no overflow at 390/768/1440.",
  );
  await mentor.close();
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
  // Pinned "now": Saturday 12 Sep 2026, 12:00 Riyadh. Timers keep running.
  const NOW = Date.parse("2026-09-12T09:00:00.000Z");
  await student.clock.setFixedTime(new Date(NOW));
  const day = 24 * 3600 * 1000;
  const minute = 60_000;
  const iso = (offset) => new Date(NOW + offset).toISOString();
  let todayLinkOpen = false;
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
      { id: "s-missed", title: "أساسيات React", startAt: iso(-3 * day), endAt: iso(-3 * day + 7200000), status: "COMPLETED", recordingUrl: "https://video.example/replay-1", attended: false, meetingUrl: null, hasMeetingLink: true },
      { id: "s-seen", title: "إدارة الحالة", startAt: iso(-1 * day), endAt: iso(-1 * day + 7200000), status: "COMPLETED", recordingUrl: "https://video.example/replay-2", attended: true, meetingUrl: null, hasMeetingLink: true },
      { id: "s-today", title: "الربط مع الخادم", description: "نربط الواجهة بواجهة برمجية حقيقية.", startAt: iso(40 * minute), endAt: iso(160 * minute), status: "SCHEDULED", recordingUrl: null, attended: false, meetingUrl: null, hasMeetingLink: true },
      { id: "s-locked", title: "النشر على الإنترنت", startAt: iso(3 * day), endAt: iso(3 * day + 7200000), status: "SCHEDULED", recordingUrl: null, attended: false, meetingUrl: null, hasMeetingLink: true },
      { id: "s-week2", title: "مراجعة المشروع النهائي", startAt: iso(5 * day), endAt: iso(5 * day + 7200000), status: "SCHEDULED", recordingUrl: null, attended: false, meetingUrl: null, hasMeetingLink: true },
    ],
  };
  // The server reveals the session link only inside the join window.
  const enrolledView = () => ({
    ...bootcamp,
    sessions: bootcamp.sessions.map((s) =>
      s.id === "s-today" && todayLinkOpen ? { ...s, meetingUrl: "https://discord.gg/session-today" } : s,
    ),
  });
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
    if (path === `/courses/bootcamps/${courseId}/enrolled`) data = enrolledView();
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
  // «خطوتك التالية» تعدّ ما يُعوَّض وتقود إليه (حلّت محلّ شريط التعويض).
  await view.locator(".bc-next").getByText("لم يُسجَّل حضورك فيها").waitFor();
  const replays = view.locator("#recordings li");
  assert.equal(await replays.count(), 2);
  assert.match(await replays.first().innerText(), /أساسيات React/);
  assert.match(await replays.first().innerText(), /لم يُسجَّل حضورك/);

  // Roadmap: locked nodes count down, today's node is highlighted, ended ones offer the replay.
  const roadmap = view.locator("#sessions");
  await roadmap.getByRole("heading", { name: "خريطة المعسكر" }).waitFor();
  assert.equal(await roadmap.locator(".roadmap-node--ended").count(), 2);
  assert.equal(await roadmap.locator(".roadmap-node--today").count(), 1);
  assert.equal(await roadmap.locator(".roadmap-node--locked").count(), 2);
  assert.match(await roadmap.locator(".roadmap-node--locked").first().innerText(), /باقي ٣ أيام/);
  assert.match(await roadmap.locator(".roadmap-node--today").innerText(), /باقي ٤٠ دقيقة/);
  assert.equal(await roadmap.locator(".roadmap__week-label").count(), 2);
  assert.equal(await roadmap.getByRole("link", { name: /ادخل/ }).count(), 0, "No join link before the window");
  await roadmap.locator(".roadmap-node--ended").first().getByRole("link", { name: "تابع المسجّل" }).waitFor();
  await shotAllWidths(view, "student-roadmap");
  await view.setViewportSize({ width: 1440, height: 1050 });

  // 26 minutes later: the join window opens without a reload; the locked link is fetched.
  todayLinkOpen = true;
  await student.clock.setFixedTime(new Date(NOW + 26 * minute));
  await roadmap.locator(".roadmap-node--soon").waitFor({ timeout: 5000 });
  const join = roadmap.locator(".roadmap-node--soon").getByRole("link", { name: "ادخل الجلسة" });
  await join.waitFor({ timeout: 5000 });
  assert.equal(await join.getAttribute("href"), "https://discord.gg/session-today");

  // 41 minutes later: it turns green — the live stream has started.
  await student.clock.setFixedTime(new Date(NOW + 41 * minute));
  const live = roadmap.locator(".roadmap-node--live");
  await live.waitFor({ timeout: 5000 });
  assert.match(await live.innerText(), /بدأ البث المباشر/);
  await live.getByRole("link", { name: "ادخل البث الآن" }).waitFor();
  await view.locator(".bc-next--live").getByText("مباشر الآن").waitFor();
  await shotAllWidths(view, "student-roadmap-live");
  await view.setViewportSize({ width: 1440, height: 1050 });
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
  assert.equal(await view.locator(".bc-next").getByText("للتعويض").count(), 0);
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
        ".etra-card, .mentor-card, .mentor-work, .bootcamp-work__card, .student-bootcamp__next, .student-bootcamp__cert, .student-bootcamp__replays li, .bc-next, .bc-next__fact, .roadmap-node__card, .bcs__panel, .bcs__session, .bcs__preview li",
      )]
        .map((el) => ({ el, rect: el.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1))
        .map(({ el, rect }) => `${el.className.split(" ")[0]} [${Math.round(rect.left)}, ${Math.round(rect.right)}]`),
    );
    assert.deepEqual(clipped, [], `${name} has cards outside the viewport at ${width}px`);
  }
}
