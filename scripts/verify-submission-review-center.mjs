// Visual + interaction check for the mentor submissions center (1.105.0) and
// the student's reopened-work card. API fixtures are intercepted in an isolated
// browser; no real accounts, no writes. The backend itself is covered by
// apps/api/test/submission-review-center.e2e.spec.ts on a real database.
//
//   pnpm build:web   (PowerShell: $env:NEXT_PUBLIC_API_URL='/api')
//   WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs &
//   REVIEW_TEST_URL=http://127.0.0.1:4199 node scripts/verify-submission-review-center.mjs
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.REVIEW_TEST_URL ?? "http://127.0.0.1:4199";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const OUT = "output/submission-review-center";
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const courseId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const homeworkId = "33333333-3333-4333-8333-333333333333";
const now = Date.now();
const iso = (offsetDays) => new Date(now + offsetDays * 86_400_000).toISOString();

const course = { id: courseId, title: "معسكر التصميم الجرافيكي" };
const project = { id: projectId, title: "المشروع النهائي: هوية بصرية متكاملة", kind: "PROJECT", maxScore: 100, isRequired: true, dueAt: iso(-3), course };
const homework = { id: homeworkId, title: "واجب: لوحة الألوان والخطوط", kind: "HOMEWORK", maxScore: 20, isRequired: false, dueAt: iso(-6), course };
const student = (id, fullName) => ({ id, fullName, avatarUrl: null });

function row(id, overrides) {
  return {
    id,
    status: "SUBMITTED",
    score: null,
    certificatePassed: null,
    submittedAt: iso(-2),
    reviewedAt: null,
    attempt: 1,
    version: 0,
    reopenedAt: null,
    resubmitDueAt: null,
    assignment: project,
    student: student(`st-${id}`, "طالب"),
    reviewedBy: null,
    ...overrides,
  };
}

/** حالة الخادم المزيّف — تتغيّر بالتعديل وإعادة الفتح كما يفعل الخادم الحقيقي. */
function seed() {
  return [
    row("sub-khalid", {
      status: "GRADED", score: 80, certificatePassed: true, reviewedAt: iso(-1), version: 2,
      student: student("st-khalid", "KHLID خالد العتيبي"), reviewedBy: { id: "m1", fullName: "مرشدة التصميم" },
    }),
    row("sub-sara", { student: student("st-sara", "سارة الحربي"), submittedAt: iso(-1) }),
    row("sub-nora", { student: student("st-nora", "نورة القحطاني"), assignment: homework, submittedAt: iso(-4), attempt: 2 }),
    row("sub-faisal", {
      status: "REVIEWED", score: 14, assignment: homework, reviewedAt: iso(-2), version: 1,
      student: student("st-faisal", "فيصل الدوسري"), reviewedBy: { id: "m1", fullName: "مرشدة التصميم" },
    }),
    row("sub-reem", {
      status: "RETURNED", score: 55, certificatePassed: false, reviewedAt: iso(-2), reopenedAt: iso(-2), version: 3,
      student: student("st-reem", "ريم الشمري"), reviewedBy: { id: "m1", fullName: "مرشدة التصميم" },
    }),
  ];
}

const TAB = { PENDING: "SUBMITTED", REVIEWED: "REVIEWED", GRADED: "GRADED", RETURNED: "RETURNED" };

function detailOf(item, issued) {
  return {
    ...item,
    content: "رابط ملف الهوية على Behance مع شرح قرارات الألوان والخط.",
    fileUrl: "https://www.behance.net/gallery/fixture",
    feedback: item.status === "SUBMITTED" ? null : "عمل متقن، والشبكة واضحة.",
    reopenReason: item.status === "RETURNED" ? "تباين الألوان في الشعار ضعيف" : null,
    reopenInstructions: null,
    assignment: {
      ...item.assignment,
      description: "صمّم هوية بصرية كاملة لعلامة ناشئة.",
      requirements: "شعار رئيسي وبديل\nلوحة ألوان\nخطوط",
      deliverables: "ملف PDF ورابط العرض",
      rubric: "الفكرة ٣٠٪ · التنفيذ ٥٠٪ · العرض ٢٠٪",
    },
    history: [
      ...(item.reviewedAt
        ? [{ id: "e2", type: "REVIEWED", actor: { id: "m1", name: "مرشدة التصميم", role: "MENTOR" }, reason: null, fromStatus: "SUBMITTED", toStatus: item.status, attempt: item.attempt, before: { status: "SUBMITTED", score: null, certificatePassed: null }, after: { status: item.status, score: item.score, certificatePassed: item.certificatePassed }, metadata: null, createdAt: item.reviewedAt }]
        : []),
      { id: "e1", type: "SUBMITTED", actor: { id: item.student.id, name: item.student.fullName, role: "STUDENT" }, reason: null, fromStatus: null, toStatus: "SUBMITTED", attempt: 1, before: null, after: { status: "SUBMITTED" }, metadata: null, createdAt: item.submittedAt },
    ],
    certificate: {
      status: { status: issued ? "READY" : item.certificatePassed ? "AWAITING_NAME" : "BLOCKED", headline: "", projectsPassed: item.certificatePassed ? 1 : 0, projectsTotal: 1, requiredDone: item.certificatePassed ? 1 : 0, requiredTotal: 1 },
      issued: issued ? { id: "cert-1", status: "ISSUED", certificateNumber: "ETRA-2026-0042", issuedAt: iso(-1) } : null,
    },
  };
}

async function mentorScenario({ issued = false, role = "MENTOR" } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ar-SA" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let items = seed();
  const requests = { list: [], patch: [], reopen: [], impact: [] };
  await context.addInitScript((who) => {
    const admin = who === "ADMIN";
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem("etra-user", JSON.stringify({ id: admin ? "a1" : "m1", fullName: admin ? "مدير المنصة" : "مرشدة التصميم", email: "staff@example.test", role: who }));
    localStorage.setItem("etra-role", admin ? "admin" : "mentor");
    history.replaceState(null, "", admin ? "/admin/submissions" : "/mentor/assignments");
  }, role);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method();
    let data = [];
    if (path === "/courses/bootcamps/mentor/list") data = [{ course }];
    if (path === "/assignments" && method === "GET") data = [];
    if (path === "/assignments/submissions/review/filters")
      data = { courses: [{ ...course, assignments: [{ id: projectId, title: project.title, kind: "PROJECT" }, { id: homeworkId, title: homework.title, kind: "HOMEWORK" }] }] };
    if (path === "/assignments/submissions/review") {
      requests.list.push(url.search);
      const tab = url.searchParams.get("tab") ?? "ALL";
      const q = url.searchParams.get("q") ?? "";
      const base = items.filter((i) => !q || i.student.fullName.includes(q));
      const filtered = TAB[tab] ? base.filter((i) => i.status === TAB[tab]) : base;
      const count = (s) => base.filter((i) => i.status === s).length;
      data = {
        items: filtered, total: filtered.length, page: 1, pageSize: 20, totalPages: filtered.length ? 1 : 0,
        counts: { PENDING: count("SUBMITTED"), REVIEWED: count("REVIEWED"), GRADED: count("GRADED"), RETURNED: count("RETURNED"), ALL: base.length },
      };
    }
    const detail = path.match(/^\/assignments\/submissions\/([^/]+)$/);
    if (detail && method === "GET" && detail[1].startsWith("sub-")) data = detailOf(items.find((i) => i.id === detail[1]), issued);
    const impact = path.match(/^\/assignments\/submissions\/([^/]+)\/impact$/);
    if (impact) {
      const body = request.postDataJSON();
      requests.impact.push(body);
      const withdraws = body.action === "REOPEN" || body.certificatePassed === false;
      data = {
        impact: {
          certificate: issued ? { status: "ISSUED", certificateNumber: "ETRA-2026-0042" } : null,
          before: { status: issued ? "READY" : "AWAITING_NAME", headline: "", projectsPassed: 1, projectsTotal: 1, requiredDone: 1, requiredTotal: 1 },
          after: withdraws
            ? { status: "BLOCKED", headline: "", projectsPassed: 0, projectsTotal: 1, requiredDone: 0, requiredTotal: 1 }
            : { status: issued ? "READY" : "AWAITING_NAME", headline: "", projectsPassed: 1, projectsTotal: 1, requiredDone: 1, requiredTotal: 1 },
        },
        withdrawsCertificateBasis: withdraws,
        certificateIssued: issued,
        blocked: issued && withdraws ? (role === "ADMIN" ? "ACKNOWLEDGE_REQUIRED" : "ADMIN_ONLY") : null,
      };
    }
    const review = path.match(/^\/assignments\/submissions\/([^/]+)\/review$/);
    if (review && method === "PATCH") {
      const body = request.postDataJSON();
      requests.patch.push(body);
      items = items.map((i) => (i.id === review[1] ? { ...i, status: body.status, score: body.score, certificatePassed: body.certificatePassed ?? i.certificatePassed, version: i.version + 1, reviewedAt: new Date().toISOString() } : i));
      data = items.find((i) => i.id === review[1]);
    }
    const reopen = path.match(/^\/assignments\/submissions\/([^/]+)\/reopen$/);
    if (reopen && method === "POST") {
      const body = request.postDataJSON();
      requests.reopen.push(body);
      items = items.map((i) => (i.id === reopen[1] ? { ...i, status: "RETURNED", certificatePassed: false, version: i.version + 1, reopenedAt: new Date().toISOString(), resubmitDueAt: body.resubmitDueAt } : i));
      data = items.find((i) => i.id === reopen[1]);
    }
    await route.fulfill({ json: { success: true, data } });
  });

  await page.goto(origin);
  const center = page.locator(".review-center");
  await center.getByRole("heading", { name: "مركز التسليمات والتقييمات" }).waitFor();
  return { context, page, center, errors, requests };
}

async function shotAllWidths(page, name, target = null) {
  for (const [label, width, height] of [["mobile", 390, 844], ["tablet", 768, 1024], ["laptop", 1440, 1000]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `${name} overflows horizontally by ${overflow}px at ${width}px`);
    if (target) {
      const box = await target.boundingBox();
      assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1, `${name} panel leaves the viewport at ${width}px`);
      await page.screenshot({ path: `${OUT}/${name}-${label}.png` });
    } else {
      await page.screenshot({ path: `${OUT}/${name}-${label}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

// ═══════════ 1) المرشد: التبويبات والتصنيف والتعديل وإعادة الفتح ═══════════
{
  const { context, page, center, errors, requests } = await mentorScenario();

  // الافتراضي «بانتظار التقييم» بعدّادات الخادم.
  const pendingTab = center.getByRole("tab", { name: /بانتظار التقييم/ });
  assert.equal(await pendingTab.getAttribute("aria-selected"), "true");
  assert.match(await pendingTab.innerText(), /٢/);
  assert.equal(await center.locator(".review-row").count(), 2);
  await shotAllWidths(page, "01-pending");

  // المشروع المقيّم لم يعد يختفي: يظهر في «تم التقييم النهائي».
  await center.getByRole("tab", { name: /تم التقييم النهائي/ }).click();
  await center.locator(".review-row").filter({ hasText: "KHLID" }).waitFor();
  assert.match(requests.list.at(-1), /tab=GRADED/);
  await shotAllWidths(page, "02-graded");

  // البحث من الخادم بعد توقّف الكتابة.
  await center.getByRole("tab", { name: /جميع التسليمات/ }).click();
  await center.getByLabel("بحث باسم الطالب").fill("سارة");
  await page.waitForResponse((r) => r.url().includes("/submissions/review?") && r.url().includes("q="));
  await page.waitForTimeout(200);
  assert.equal(await center.locator(".review-row").count(), 1);
  await center.getByRole("button", { name: /مسح التصفية/ }).click();
  await page.waitForTimeout(500);

  // فتح تسليم خالد المقيّم.
  await center.getByRole("tab", { name: /تم التقييم النهائي/ }).click();
  await center.locator(".review-row").filter({ hasText: "KHLID" }).getByRole("button").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "سجلّ التسليم والتقييم" }).waitFor();
  await shotAllWidths(page, "03-detail", dialog);

  // تعديل التقييم: البيانات الحالية معبّأة، والسبب إلزامي.
  await dialog.getByRole("button", { name: "تعديل التقييم" }).click();
  const scoreInput = dialog.getByLabel(/الدرجة من/);
  assert.equal(await scoreInput.inputValue(), "80");
  assert.equal(await dialog.getByLabel("قرار اجتياز المشروع").inputValue(), "passed");
  await scoreInput.fill("90");
  await dialog.getByRole("button", { name: "مراجعة التغييرات" }).click();
  await dialog.getByText(/اكتب سبب تعديل التقييم/).waitFor();
  await dialog.getByLabel(/سبب التعديل/).fill("أغفلتُ معيار الطباعة في التقييم الأول");
  await shotAllWidths(page, "04-edit-form", dialog);
  await dialog.getByRole("button", { name: "مراجعة التغييرات" }).click();
  await dialog.getByRole("heading", { name: "تأكيد تعديل التقييم" }).waitFor();
  await dialog.locator(".review-impact").waitFor();
  assert.match(await dialog.locator(".review-diff").innerText(), /٨٠ من ١٠٠[\s\S]*٩٠ من ١٠٠/);
  await shotAllWidths(page, "05-edit-confirm", dialog);
  await dialog.getByRole("button", { name: "تأكيد حفظ التعديل" }).click();
  await center.locator(".review-center__notice").waitFor();
  const patch = requests.patch.at(-1);
  assert.deepEqual(
    { score: patch.score, status: patch.status, certificatePassed: patch.certificatePassed, expectedVersion: patch.expectedVersion },
    { score: 90, status: "GRADED", certificatePassed: true, expectedVersion: 2 },
  );
  assert.equal(patch.reason, "أغفلتُ معيار الطباعة في التقييم الأول");

  // إعادة فتح التسليم لخالد وحده.
  await dialog.getByRole("button", { name: "إعادة فتح التسليم" }).waitFor();
  await dialog.getByRole("button", { name: "إعادة فتح التسليم" }).click();
  await dialog.getByLabel(/سبب إعادة الفتح/).fill("تباين ألوان الشعار ضعيف على الخلفيات الداكنة");
  await dialog.getByLabel(/تعليمات للطالب/).fill("أرفق ملف المصدر بصيغة AI مع نسخة أحادية اللون.");
  const due = new Date(now + 5 * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 16);
  await dialog.getByLabel(/موعد إعادة التسليم/).fill(due);
  await shotAllWidths(page, "06-reopen-form", dialog);
  await dialog.getByRole("button", { name: "مراجعة قبل التنفيذ" }).click();
  await dialog.getByRole("heading", { name: "تأكيد إعادة فتح التسليم" }).waitFor();
  await dialog.locator(".review-impact").waitFor();
  assert.match(await dialog.locator(".review-impact").innerText(), /سيفقد الطالب استحقاق الشهادة مؤقتاً/);
  await shotAllWidths(page, "07-reopen-confirm", dialog);
  await dialog.getByRole("button", { name: "تأكيد إعادة الفتح" }).click();
  await center.locator(".review-center__notice").filter({ hasText: "أُعيد فتح" }).waitFor();
  const reopen = requests.reopen.at(-1);
  assert.equal(reopen.reason, "تباين ألوان الشعار ضعيف على الخلفيات الداكنة");
  assert.equal(reopen.expectedVersion, 3);
  assert.ok(reopen.resubmitDueAt && Date.parse(reopen.resubmitDueAt) > now);
  await page.keyboard.press("Escape");
  await center.getByRole("tab", { name: /معادة للتعديل/ }).click();
  await center.locator(".review-row").filter({ hasText: "KHLID" }).waitFor();
  await shotAllWidths(page, "08-returned-tab");

  assert.deepEqual(errors, [], `runtime errors: ${errors.join(" | ")}`);
  await context.close();
  console.log("PASS mentor: graded work stays visible, edit pre-fills + requires reason + confirms with diff/impact, reopen posts reason/due/version, returned tab updates, no overflow 390/768/1440.");
}

// ═══════════ 2) شهادة صادرة: المرشد لا يسحب أساسها ═══════════
{
  const { context, page, center, errors } = await mentorScenario({ issued: true });
  await center.getByRole("tab", { name: /تم التقييم النهائي/ }).click();
  await center.locator(".review-row").filter({ hasText: "KHLID" }).getByRole("button").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".review-cert").filter({ hasText: "الشهادة صادرة" }).waitFor();
  await dialog.getByRole("button", { name: "إعادة فتح التسليم" }).click();
  await dialog.getByLabel(/سبب إعادة الفتح/).fill("محاولة بعد صدور الشهادة");
  await dialog.getByRole("button", { name: "مراجعة قبل التنفيذ" }).click();
  await dialog.locator(".review-impact--error").waitFor();
  assert.match(await dialog.locator(".review-impact").innerText(), /القرار للإدارة/);
  assert.equal(await dialog.getByRole("button", { name: "تأكيد إعادة الفتح" }).isDisabled(), true);
  await shotAllWidths(page, "09-issued-certificate-blocked", dialog);
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS issued certificate: mentor sees it is untouched and the admin decides; confirm stays disabled.");
}

// ═══════════ 2ب) الأدمن: المركز نفسه، والإقرار الصريح بالشهادة الصادرة ═══════════
{
  const { context, page, center, errors, requests } = await mentorScenario({ issued: true, role: "ADMIN" });
  assert.match(await center.innerText(), /كسحب أساس شهادة صادرة/);
  await center.getByRole("tab", { name: /تم التقييم النهائي/ }).click();
  await center.locator(".review-row").filter({ hasText: "KHLID" }).getByRole("button").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "إعادة فتح التسليم" }).click();
  await dialog.getByLabel(/سبب إعادة الفتح/).fill("قرار لجنة أكاديمية بعد مراجعة الملف");
  await dialog.getByRole("button", { name: "مراجعة قبل التنفيذ" }).click();
  await dialog.locator(".review-ack").waitFor();
  const confirm = dialog.getByRole("button", { name: "تأكيد إعادة الفتح" });
  assert.equal(await confirm.isDisabled(), true, "confirm waits for the acknowledgement");
  await dialog.locator(".review-ack input").check();
  assert.equal(await confirm.isDisabled(), false);
  await shotAllWidths(page, "09b-admin-acknowledge", dialog);
  await confirm.click();
  await center.locator(".review-center__notice").waitFor();
  assert.equal(requests.reopen.at(-1).acknowledgeIssuedCertificate, true);
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS admin: same center at /admin/submissions; issued-certificate action needs an explicit acknowledgement that is sent with the request.");
}

// ═══════════ 3) الطالب: بطاقة مشروع أُعيد فتحه ═══════════
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "ar-SA" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.addInitScript((id) => {
    sessionStorage.setItem("etra-auth", "1");
    sessionStorage.setItem("etra-access-token", "local-test-fixture");
    sessionStorage.setItem("etra-user", JSON.stringify({ id: "st-khalid", fullName: "KHLID خالد العتيبي", email: "student@example.test", role: "STUDENT" }));
    localStorage.setItem("etra-role", "student");
    history.replaceState(null, "", `/student/bootcamps/${id}`);
  }, courseId);
  const enrolled = {
    state: "RUNNING", enrollmentOpen: false, closedReason: "ENROLLMENT_CLOSED", seatsLeft: null, seatsTaken: 20, refundable: false,
    mentor: { id: "m1", fullName: "مرشدة التصميم" }, discordUrl: null, joinUrl: null,
    course: { id: courseId, title: course.title, slug: "graphic-design", shortDescription: null, description: null, thumbnailUrl: null, price: 0, compareAtPrice: null, isFree: true, level: "BEGINNER", durationMinutes: 0, startsAt: iso(-30), endsAt: iso(10), seats: null, deliveryMode: "RECORDED" },
    sessions: [],
  };
  const work = [{ id: projectId, courseId, title: project.title, kind: "PROJECT", isRequired: true, maxScore: 100, description: "صمّم هوية بصرية كاملة.", deliverables: "ملف PDF ورابط العرض", dueAt: iso(-3) }];
  const mine = [{
    id: "sub-khalid", assignmentId: projectId, status: "RETURNED", content: "النسخة الأولى", fileUrl: "https://www.behance.net/gallery/fixture",
    score: 90, feedback: "عمل متقن، والشبكة واضحة.", certificatePassed: false, submittedAt: iso(-4), attempt: 1,
    reopenReason: "تباين ألوان الشعار ضعيف على الخلفيات الداكنة", reopenInstructions: "أرفق ملف المصدر بصيغة AI مع نسخة أحادية اللون.",
    reopenedAt: iso(-0.1), resubmitDueAt: iso(5),
  }];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, "");
    let data = [];
    if (path === `/courses/bootcamps/${courseId}/enrolled`) data = enrolled;
    if (path === `/enrollments/${courseId}/progress`) data = { progressPercent: 60, lessonProgress: [] };
    if (path === `/courses/${courseId}/structure`) data = { modules: [] };
    if (path === "/assignments" && route.request().method() === "GET") data = work;
    if (path === "/assignments/mine") data = mine;
    await route.fulfill({ json: { success: true, data } });
  });
  await page.goto(origin);
  const card = page.locator(`#work-${projectId}`);
  await card.waitFor();
  const text = await card.innerText();
  assert.match(text, /أُعيد فتحه للتعديل/);
  assert.match(text, /تباين ألوان الشعار ضعيف/);
  assert.match(text, /أرفق ملف المصدر/);
  assert.match(text, /موعد نسختك المعدّلة/);
  assert.match(text, /التقييم السابق/);
  assert.match(text, /اعتماد هذا المشروع معلّق/);
  assert.doesNotMatch(text, /اعتمد المرشد اجتياز/);
  assert.doesNotMatch(text, /تجاوز الموعد/, "the personal due date is in the future");
  await card.getByRole("button", { name: "أرسل النسخة المعدّلة" }).waitFor();
  await card.scrollIntoViewIfNeeded();
  await shotAllWidths(page, "10-student-reopened");
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS student: reason, instructions, action, personal due date, previous review and pending certificate status — no contradictory approval, no overflow.");
}

await browser.close();
