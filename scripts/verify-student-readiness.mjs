// Visual + behaviour check of the per-student certificate readiness panel.
//   pnpm --filter @etra/web dev   (then)   node scripts/verify-student-readiness.mjs
// API fixtures are intercepted in an isolated browser; no real accounts or writes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = process.env.READINESS_TEST_URL ?? "http://localhost:3000";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname), "Use a local server");
const COURSE = "11111111-1111-4111-8111-111111111111";
const OUT = "output/student-readiness";

const past = (d) => new Date(Date.UTC(2026, 10, d, 15)).toISOString();
const sessions = [
  "الفكرة والمتطلبات وهندسة الأوامر",
  "بناء واجهة ويب تفاعلية",
  "Backend & REST API",
  "دمج ميزة ذكاء اصطناعي",
  "من نموذج أولي إلى مشروع قابل للعرض",
].map((title, i) => ({ id: `s${i}`, title, startAt: past(22 + i), endAt: past(22 + i) }));

const students = [
  ["e1", "Abrar Abdulaziz", "abrar@example.test"],
  ["e2", "سارة القحطاني", "sara@example.test"],
  ["e3", "محمد العتيبي", "mohammed@example.test"],
  ["e4", "ريم الشمري", "reem@example.test"],
];
const participants = students.map(([id, name, email], i) => ({
  enrollmentId: id,
  student: { id: `u${i}`, fullName: name, email },
  attended: [3, 5, 4, 5][i],
  totalSessions: 5,
  attendanceRate: [60, 100, 80, 100][i],
  hasPaid: true,
  hasAccess: true,
  enrollmentStatus: "ACTIVE",
  enrolledAt: past(21),
  progressPercent: 1,
  lastLoginAt: past(30),
  certificate: i === 3 ? { id: "c4", status: "ISSUED" } : null,
  riskFlags: [],
}));
const counts = (requiredDone, projectsPassed, attended) => ({
  requiredTotal: 3,
  requiredDone,
  projectsTotal: 1,
  projectsPassed,
  sessionsElapsed: 5,
  sessionsAttended: attended,
});
const summaries = [
  { enrollmentId: "e1", status: "BLOCKED", headline: "لا تصدر بعد — «المشروع النهائي»: أعاده المرشد للتعديل", manualIssuable: false, waitingOn: ["STUDENT"], blockers: 1, counts: counts(2, 0, 3) },
  { enrollmentId: "e2", status: "BLOCKED", headline: "لا تصدر بعد — بانتظار المرشد", manualIssuable: false, waitingOn: ["MENTOR"], blockers: 1, counts: counts(3, 0, 5) },
  { enrollmentId: "e3", status: "MANUAL_OK", headline: "قرارك", manualIssuable: true, waitingOn: ["ADMIN"], blockers: 1, counts: counts(3, 1, 4) },
  { enrollmentId: "e4", status: "ISSUED", headline: "الشهادة صادرة", manualIssuable: false, waitingOn: [], blockers: 0, counts: counts(3, 1, 5) },
];

const work = [
  { id: "w1", title: "واجب: كتابة متطلبات المشروع", kind: "HOMEWORK", isRequired: true, maxScore: 10, dueAt: null, state: "GRADED", countsForCertificate: true, blocking: false, owner: null, note: "مُسلَّم — يكفي للشهادة", submission: { status: "GRADED", score: 9, certificatePassed: null, submittedAt: past(23), reviewedAt: past(24), feedback: null } },
  { id: "w2", title: "واجب: واجهة تسجيل الدخول", kind: "HOMEWORK", isRequired: true, maxScore: 10, dueAt: null, state: "SUBMITTED", countsForCertificate: true, blocking: false, owner: null, note: "مُسلَّم — يكفي للشهادة", submission: { status: "SUBMITTED", score: null, certificatePassed: null, submittedAt: past(25), reviewedAt: null, feedback: null } },
  { id: "w3", title: "تمرين إضافي: تحسين الأداء", kind: "HOMEWORK", isRequired: false, maxScore: 10, dueAt: null, state: "MISSING", countsForCertificate: false, blocking: false, owner: null, note: "اختياري — لا يؤثّر على الشهادة", submission: null },
  { id: "p1", title: "المشروع النهائي", kind: "PROJECT", isRequired: true, maxScore: 100, dueAt: null, state: "RETURNED", countsForCertificate: true, blocking: true, owner: "STUDENT", note: "أعاده المرشد للتعديل — يلزم أن يعيد الطالب تسليمه — ملاحظة المرشد: أضيفي رابط النسخة المنشورة وشرح ميزة الذكاء الاصطناعي", submission: { status: "RETURNED", score: 55, certificatePassed: false, submittedAt: past(27), reviewedAt: past(28), feedback: "أضيفي رابط النسخة المنشورة وشرح ميزة الذكاء الاصطناعي" } },
];
const check = (key, label, state, scope, detail, owner = null) => ({ key, label, state, scope, detail, owner });
const report = {
  enrollmentId: "e1",
  course: { id: COURSE, title: "معسكر إترا لتطوير البرمجيات باستخدام الذكاء الاصطناعي", deliveryMode: "LIVE", endsAt: past(26) },
  enrollment: { status: "ACTIVE", hasAccess: true, enrolledAt: past(21), completedAt: null, expiresAt: null, progressPercent: 1, confirmedName: null, manualPending: false, feedbackAt: null },
  certificate: null,
  readiness: {
    status: "BLOCKED",
    headline: "لا تصدر بعد — «المشروع النهائي»: أعاده المرشد للتعديل — يلزم أن يعيد الطالب تسليمه",
    manualIssuable: false,
    autoIssuable: false,
    waitingOn: ["STUDENT"],
    checks: [
      check("CERTIFICATE_ENABLED", "المعسكر يمنح شهادة", "PASS", "ALWAYS", "شهادة الإتمام مفعّلة"),
      check("ENROLLMENT_ACTIVE", "التسجيل سارٍ", "PASS", "ALWAYS", "التسجيل نشط"),
      check("FUNDING", "الدفع أو المقعد الممنوح", "PASS", "ALWAYS", "دفعة مكتملة باسمه"),
      check("REQUIRED_WORK", "تسليم المهام المطلوبة", "FAIL", "ALWAYS", "ناقص 1 من 3: «المشروع النهائي»", "STUDENT"),
      check("FINAL_PROJECT", "اعتماد المشروع النهائي", "FAIL", "ALWAYS", "غير معتمد: «المشروع النهائي»", "STUDENT"),
      check("BOOTCAMP_ENDED", "انتهاء فترة المعسكر", "PASS", "AUTO_ONLY", "انتهت فترة المعسكر"),
      check("ATTENDANCE", "الحضور في كل الجلسات", "FAIL", "AUTO_ONLY", "حضر 3 من 5 جلسة منقضية — غاب عن: «بناء واجهة ويب تفاعلية»، «Backend & REST API»", "ADMIN"),
      check("LESSONS", "إتمام الدروس", "SKIP", "AUTO_ONLY", "المعسكر المباشر يُحكم بالحضور لا بالدروس (أتمّ 0 من 12)"),
      check("NAME_CONFIRMED", "تأكيد الاسم المطبوع", "WAIT", "ALWAYS", "الطالب لم يؤكّد اسمه المطبوع بعد — الشهادة تصدر فور تأكيده", "STUDENT"),
      check("FEEDBACK", "استبيان ختام المعسكر", "WAIT", "CLAIM_ONLY", "لم يرسله — شرطٌ لاستلامه بنفسه فقط، لا لإصدار الإدارة", "STUDENT"),
    ],
    nextSteps: [{ owner: "STUDENT", text: "«المشروع النهائي»: أعاده المرشد للتعديل — يلزم أن يعيد الطالب تسليمه — ملاحظة المرشد: أضيفي رابط النسخة المنشورة وشرح ميزة الذكاء الاصطناعي" }],
    work,
    sessions: sessions.map((s, i) => ({ ...s, status: "COMPLETED", attended: i !== 1 && i !== 2, state: i === 1 || i === 2 ? "ABSENT" : "ATTENDED" })),
    counts: counts(2, 0, 3),
  },
  student: { id: "u0", fullName: "Abrar Abdulaziz", email: "abrar@example.test", phone: "+966500000000", lastLoginAt: past(30) },
  payments: [{ id: "pay1", status: "PAID", amount: 1500, provider: "STREAMPAY", paidAt: past(21), refundedAt: null, createdAt: past(21) }],
  quizzes: [{ id: "q1", title: "اختبار هندسة الأوامر", passingScore: 60, attempts: 2, bestScore: 80, passed: true }],
  lessons: Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, title: `الدرس ${i + 1}`, moduleTitle: "الوحدة الأولى", status: i < 1 ? "COMPLETED" : "NOT_STARTED" })),
  official: { manual: "أكمل تسليم جميع الواجبات والمشاريع المطلوبة قبل إصدار الشهادة", automatic: "أكمل تسليم جميع الواجبات والمشاريع المطلوبة قبل إصدار الشهادة", consistent: true },
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await context.addInitScript(() => {
  sessionStorage.setItem("etra-auth", "1");
  sessionStorage.setItem("etra-access-token", "local-test-fixture");
  sessionStorage.setItem("etra-user", JSON.stringify({ id: "admin", fullName: "أدمن", email: "admin@example.test", role: "ADMIN" }));
  localStorage.setItem("etra-role", "admin");
});
let issueCalls = 0;
await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname.replace(/^\/api/, "");
  const ok = (data) => route.fulfill({ json: { success: true, data } });
  if (path === "/certificates/admin/issue") {
    issueCalls += 1;
    return route.fulfill({ status: 400, json: { success: false, error: { message: report.official.manual } } });
  }
  if (path === `/courses/bootcamps/${COURSE}/admin/overview`)
    return ok({
      course: { id: COURSE, title: report.course.title, slug: "ai", status: "PUBLISHED", seats: null, enrollmentClosesAt: null, startsAt: past(22), endsAt: past(26) },
      state: "ENDED", enrollmentOpen: true, closedReason: null, seatsTaken: 4,
      mentor: { id: "m", fullName: "Remas Faisal Alenazi" },
      enrolled: { active: 4, revoked: 0, occupancyRate: null },
      revenue: { paid: 6000, refunded: 0, paidCount: 4, refundedCount: 0 },
      attendance: { average: 85, elapsedSessions: 5, totalSessions: 5 },
      certificatesIssued: 1,
      mentorDiscipline: { elapsedSessions: 5, closedRate: 100, recordedRate: 100, summarizedRate: 60 },
    });
  if (path === `/courses/bootcamps/${COURSE}/participants`) return ok(participants);
  if (path === `/certificates/admin/bootcamps/${COURSE}/readiness`) return ok(summaries);
  if (path.startsWith("/certificates/admin/enrollments/")) return ok(report);
  return ok([]);
});


async function escapees(page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const clipped = (el) => { for (let a = el.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "hidden" || o === "scroll") return true; } return false; };
    return { scroll: document.documentElement.scrollWidth, w, items: [...document.querySelectorAll("body *")]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > w + 1) && !clipped(el); })
      .slice(0, 8).map((el) => { const r = el.getBoundingClientRect(); return el.tagName.toLowerCase() + "." + String(el.className).slice(0, 50) + " [" + Math.round(r.left) + "," + Math.round(r.right) + "]"; }) };
  });
}

try {
  await mkdir(OUT, { recursive: true });
  await page.goto(`${origin}/admin/bootcamps/${COURSE}`);
  await page.getByRole("heading", { name: "المسجّلون" }).waitFor({ timeout: 60000 });
  await page.getByRole("columnheader", { name: "جاهزية الشهادة" }).waitFor();
  await page.getByRole("button", { name: /تنتظر الطالب/ }).waitFor();

  // صناديق الجاهزية ترشّح الجدول.
  await page.getByRole("button", { name: /تنتظر المرشد/ }).click();
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByText("سارة القحطاني").waitFor();
  await page.getByRole("button", { name: /تنتظر المرشد/ }).click();
  assert.equal(await page.locator("tbody tr").count(), 4);

  const table = page.getByRole("heading", { name: "المسجّلون" });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await table.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/roster-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // رفض الإصدار يفتح ملف الطالب ومعه السبب بالتفصيل.
  await page.locator("tbody tr").first().getByRole("button", { name: "تسليم شهادة" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("رفض الإصدار").waitFor();
  await dialog.getByText("ما المطلوب ومن عليه").waitFor();
  await dialog.getByText("أضيفي رابط النسخة المنشورة").first().waitFor();
  assert.equal(issueCalls, 1);
  assert.equal(await dialog.getByRole("button", { name: "تسليم شهادة" }).count(), 0);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.screenshot({ path: `${OUT}/panel-${width}.png` });
  }
  // أسفل النافذة على الجوال: المهام والحضور.
  await dialog.getByRole("heading", { name: /الحضور/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/panel-390-lower.png` });
  // النافذة نفسها: لا شيء من محتواها يخرج عن حدودها على الجوال.
  const dialogFit = await dialog.evaluate((d) => {
    const box = d.getBoundingClientRect();
    const clipped = (el) => { for (let a = el.parentElement; a && a !== d; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o !== "visible") return true; } return false; };
    const out = [...d.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < box.left - 1 || r.right > box.right + 1) && !clipped(el); });
    return { width: Math.round(box.width), escapes: out.slice(0, 5).map((el) => el.tagName + "." + String(el.className).slice(0, 40)) };
  });
  console.log("dialog@390:", JSON.stringify(dialogFit));
  assert.ok(dialogFit.width <= 390, "النافذة أعرض من الشاشة");
  assert.deepEqual(dialogFit.escapes, []);
  // والصفحة خلفها لا تتمرّر أفقياً.
  const panelEsc = await escapees(page);
  assert.equal(panelEsc.scroll, panelEsc.w, "تمرير أفقي مع النافذة: " + JSON.stringify(panelEsc.items));

  // رسالة الطالب الجاهزة.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await dialog.getByRole("button", { name: "نسخ رسالة للطالب" }).click();
  await dialog.getByText("نُسخت").waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /مرحباً Abrar،/);
  assert.match(copied, /المشروع النهائي: أعاده المرشد للتعديل/);

  // تحميل نظيف على عرض الجوال (لا تغيير حجم بعد التخطيط).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole("heading", { name: "المسجّلون" }).waitFor({ timeout: 60000 });
  // أعلى الصفحة: شريط المسار ومبدّل المظهر على كل عرض.
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${OUT}/top-${width}.png`, clip: { x: 0, y: 0, width, height: 260 } });
  }
  await page.getByRole("heading", { name: "المسجّلون" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/roster-390-fresh.png` });
  const fresh = await escapees(page);
  // هيكل اللوحة كاملاً (الدرج المغلق، شريط المسار، الجدول) لا يمدّ الصفحة أفقياً.
  assert.equal(fresh.scroll, fresh.w, "تمرير أفقي على الجوال: " + JSON.stringify(fresh.items));
  assert.deepEqual(errors, []);
  console.log(`PASS: buckets filter, issue failure opens the profile, message copied, dialog fits 390px, no horizontal page scroll at 390px\n---\n${copied}`);
} finally {
  await browser.close();
}
