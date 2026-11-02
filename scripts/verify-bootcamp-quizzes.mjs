// فحص حيّ لـ«الواجبات والاختبارات» (الطالب) ونتائج الاختبار (المرشد) على API **حقيقي**.
//
//   1) PORT=4616 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      QUIZ_API=http://127.0.0.1:4616 node scripts/verify-bootcamp-quizzes.mjs
//
// قاعدة التطوير المحلية وحدها (يرفض غيرها). يزرع معسكراً ومرشداً وطالبين بالبادئة
// `quizvisual-`، ويخوض محاولة حقيقية عبر المسارات، ثم يلتقط الشاشات على 390/768/1440،
// ويحذف كل ما زرعه في النهاية (حتى عند الفشل).
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";

const require = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

const origin = process.env.WEB_TEST_URL ?? "http://127.0.0.1:4199";
const api = process.env.QUIZ_API ?? "http://127.0.0.1:4616";
const dbUrl = process.env.DATABASE_URL;
for (const url of [origin, api, dbUrl]) {
  assert.ok(url, "WEB_TEST_URL / QUIZ_API / DATABASE_URL");
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(url).hostname), `local only: ${url}`);
}
const secret = /^JWT_ACCESS_SECRET="?([^"\n]+)"?/m.exec(readFileSync("apps/api/.env", "utf8"))?.[1];
assert.ok(secret, "JWT_ACCESS_SECRET in apps/api/.env");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const PREFIX = "quizvisual-";
const DAY = 86_400_000;

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
  const ids = courses.map((row) => row.id);
  if (ids.length) {
    await prisma.quizAnswer.deleteMany({ where: { attempt: { quiz: { courseId: { in: ids } } } } });
    await prisma.quizAttempt.deleteMany({ where: { quiz: { courseId: { in: ids } } } });
    await prisma.assignmentSubmission.deleteMany({ where: { assignment: { courseId: { in: ids } } } });
    await prisma.enrollment.deleteMany({ where: { courseId: { in: ids } } });
    await prisma.course.deleteMany({ where: { id: { in: ids } } });
  }
  const users = await prisma.user.findMany({ where: { email: { startsWith: PREFIX } }, select: { id: true } });
  if (users.length) {
    const userIds = users.map((row) => row.id);
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
}

const user = (email, fullName, role) =>
  prisma.user.create({
    data: { id: randomUUID(), email: `${PREFIX}${email}@etra.test`, fullName, role, status: "ACTIVE", emailVerifiedAt: new Date() },
  });

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function sign(account) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: account.id, sessionVersion: account.sessionVersion ?? 0, email: account.email, role: account.role, fullName: account.fullName, iat: now, exp: now + 1800 })}`;
  return `${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

async function call(account, method, path, body) {
  const response = await fetch(`${api}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${sign(account)}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, data: json?.data ?? json };
}

await cleanup();
const now = Date.now();
const mentor = await user("mentor", "م. ريم القحطاني", "MENTOR");
const student = await user("student", "سارة العتيبي", "STUDENT");
const idle = await user("student-idle", "خالد الشمري", "STUDENT");
const admin = await user("admin", "أدمن الفحص", "ADMIN");
const course = await prisma.course.create({
  data: {
    slug: `${PREFIX}bootcamp`,
    title: "معسكر تحليل البيانات بالذكاء الاصطناعي",
    shortDescription: "فحص بصري",
    description: "فحص بصري",
    price: 100,
    kind: "BOOTCAMP",
    status: "PUBLISHED",
    publishedAt: new Date(),
    language: "ar",
    isFree: false,
    level: "BEGINNER",
    startsAt: new Date(now - 5 * DAY),
    endsAt: new Date(now + 20 * DAY),
    mentor: { connect: { id: mentor.id } },
  },
});
for (const account of [student, idle]) {
  await prisma.enrollment.create({ data: { studentId: account.id, courseId: course.id, mentorId: mentor.id, status: "ACTIVE" } });
}
// وحدة بدرس فيديو سليم وآخر بلا مقطع — ليرصده فحص الجودة في المعاينة.
await prisma.module.create({
  data: {
    courseId: course.id,
    title: "أساسيات التحليل",
    order: 0,
    lessons: {
      create: [
        { title: "مقدمة المعسكر", type: "VIDEO", order: 0, videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", durationSeconds: 300 },
        { title: "تنظيف البيانات", type: "VIDEO", order: 1 },
      ],
    },
  },
});
const overdue = await prisma.assignment.create({
  data: { courseId: course.id, title: "تنظيف بيانات المبيعات في Excel", kind: "HOMEWORK", isRequired: true, dueAt: new Date(now - 2 * DAY), description: "نظّف الملف المرفق." },
});
await prisma.assignment.create({
  data: { courseId: course.id, title: "مشروع: لوحة مؤشرات لمتجر إلكتروني", kind: "PROJECT", isRequired: true, dueAt: new Date(now + 2 * DAY), description: "ابنِ لوحة مؤشرات." },
});
const gradedAssignment = await prisma.assignment.create({
  data: { courseId: course.id, title: "تحليل استكشافي بـPython", kind: "HOMEWORK", dueAt: new Date(now - 4 * DAY) },
});
await prisma.assignmentSubmission.create({
  data: { assignmentId: gradedAssignment.id, studentId: student.id, content: "حلّي", status: "GRADED", score: 85, feedback: "عمل ممتاز", submittedAt: new Date(now - 5 * DAY), reviewedAt: new Date(now - 4 * DAY), reviewedById: mentor.id },
});
const quiz = await prisma.quiz.create({
  data: { courseId: course.id, title: "اختبار الوحدة الأولى: أساسيات التحليل", passingScore: 60, timeLimitMin: 15, maxAttempts: 3 },
});
await prisma.quiz.create({ data: { courseId: course.id, title: "اختبار بلا أسئلة — يجب أن يختفي" } });
const specs = [
  ["أيّ دالة في Excel تعيد المتوسط؟", ["AVERAGE", "SUM", "COUNT"], 0],
  ["ما المكتبة الأشهر لمعالجة الجداول في Python؟", ["NumPy", "pandas", "Flask"], 1],
  ["المتوسط يتأثر بالقيم المتطرفة أكثر من الوسيط.", ["صح", "خطأ"], 0],
  ["أيّ رسم يناسب توزيع متغيّر واحد؟", ["المدرّج التكراري", "الرسم الدائري", "خريطة حرارية"], 0],
];
const questions = [];
for (const [index, [text, options, correct]] of specs.entries()) {
  questions.push(
    await prisma.quizQuestion.create({
      data: {
        quizId: quiz.id,
        text,
        order: index,
        type: options.length === 2 ? "TRUE_FALSE" : "MCQ",
        options: { create: options.map((option, order) => ({ text: option, order, isCorrect: order === correct })) },
      },
      include: { options: { orderBy: { order: "asc" } } },
    }),
  );
}

const out = "output/bootcamp-quizzes";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const apiErrors = [];

try {
  // ─── المسارات الحقيقية ───
  const attempt = await call(student, "POST", `/quizzes/${quiz.id}/attempts`, {});
  assert.equal(attempt.status, 201, `start attempt ${JSON.stringify(attempt.data)}`);
  const pick = (q, i) => q.options[i].id;
  const submit = await call(student, "POST", `/quizzes/attempts/${attempt.data.id}/submit`, {
    answers: [
      { questionId: questions[0].id, selectedOptionId: pick(questions[0], 0) }, // صحيح
      { questionId: questions[1].id, selectedOptionId: pick(questions[1], 1) }, // صحيح
      { questionId: questions[2].id, selectedOptionId: pick(questions[2], 1) }, // خطأ
      // السؤال الرابع متروك
    ],
  });
  assert.equal(submit.status, 201, JSON.stringify(submit.data));
  assert.deepEqual(submit.data, { score: 50, passed: false });

  const mine = await call(student, "GET", "/quizzes/mine");
  assert.equal(mine.status, 200);
  assert.equal(mine.data.length, 1, "quiz without questions is hidden");
  assert.deepEqual(
    { correct: mine.data[0].lastAttempt.correct, wrong: mine.data[0].lastAttempt.wrong, unanswered: mine.data[0].lastAttempt.unanswered },
    { correct: 2, wrong: 1, unanswered: 1 },
  );
  assert.equal(mine.data[0].attemptsUsed, 1);

  const review = await call(student, "GET", `/quizzes/attempts/${attempt.data.id}/review`);
  assert.equal(review.status, 200);
  // الحلّ يظهر للطالب فور انتهاء المحاولة، حتى لو لم يجتز.
  assert.equal(review.data.questions[2].correctOptionId, questions[2].options[0].id, "solution shown after submit");
  assert.equal(review.data.questions[2].selectedOptionId, questions[2].options[1].id);
  assert.deepEqual(review.data.questions.map((q) => q.outcome), ["CORRECT", "CORRECT", "WRONG", "UNANSWERED"]);
  assert.equal((await call(idle, "GET", `/quizzes/attempts/${attempt.data.id}/review`)).status, 404, "other student → 404");

  const mentorReview = await call(mentor, "GET", `/quizzes/attempts/${attempt.data.id}/review`);
  assert.equal(mentorReview.data.student.fullName, student.fullName);
  assert.equal(mentorReview.data.questions[2].correctOptionId, questions[2].options[0].id);

  const results = await call(mentor, "GET", `/quizzes/${quiz.id}/results`);
  assert.equal(results.status, 200, JSON.stringify(results.data));
  assert.deepEqual(results.data.summary, { enrolled: 2, attempted: 1, passed: 0, notStarted: 1, averageBestScore: 50 });
  assert.equal(results.data.notStarted[0].fullName, idle.fullName);
  assert.equal(results.data.questions[3].correctRate, null);
  assert.equal((await call(student, "GET", `/quizzes/${quiz.id}/results`)).status, 403, "student cannot read results");

  const full = await call(admin, "GET", `/quizzes/course/${course.id}/full`);
  assert.equal(full.status, 200);
  assert.equal(full.data.length, 2, "admin sees the empty quiz too");
  assert.ok(full.data[0].questions[0].options.some((option) => option.isCorrect === true), "admin sees solutions");
  assert.equal((await call(student, "GET", `/quizzes/course/${course.id}/full`)).status, 403, "student cannot read solutions");
  assert.equal((await call(admin, "GET", `/quizzes/${quiz.id}/results`)).status, 200, "admin reads results");

  const work = await call(student, "GET", "/assignments/my-work");
  assert.equal(work.status, 200);
  assert.equal(work.data.length, 3);
  assert.equal(work.data.find((row) => row.id === gradedAssignment.id).submission.score, 85);
  assert.equal(work.data[0].id, gradedAssignment.id, "ordered by due date");
  assert.ok(work.data.some((row) => row.id === overdue.id && row.submission === null));
  console.log("✔ API: submit, mine, review (student/mentor/other), results, my-work");

  // ─── الشاشات ───
  async function open(width, height, account) {
    const token = sign(account);
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "ar-SA" });
    await context.addInitScript(
      ([t, u, r]) => {
        sessionStorage.setItem("etra-auth", "1");
        sessionStorage.setItem("etra-access-token", t);
        sessionStorage.setItem("etra-user", JSON.stringify(u));
        localStorage.setItem("etra-role", r);
      },
      [token, { id: account.id, fullName: account.fullName, email: account.email, role: account.role }, account.role.toLowerCase()],
    );
    await context.route("**/api/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers: { ...request.headers(), authorization: `Bearer ${token}` } });
      if (response.status() >= 500) apiErrors.push(`${request.method()} ${url.pathname} → ${response.status()}`);
      await route.fulfill({ response });
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
    return { context, page };
  }
  async function shot(page, name) {
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${name}: horizontal overflow ${overflow}px`);
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  }

  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await open(width, height, student);
    await page.goto(`${origin}/student/assignments`);
    await page.getByRole("heading", { name: "الواجبات والاختبارات" }).waitFor();
    await page.getByText("تنظيف بيانات المبيعات في Excel").first().waitFor();
    await shot(page, `hub-assignments-${width}`);
    await page.getByRole("tab", { name: /الاختبارات/ }).click();
    await page.getByText("اختبار الوحدة الأولى: أساسيات التحليل").first().waitFor();
    assert.equal(await page.getByText("اختبار بلا أسئلة").count(), 0);
    await shot(page, `hub-quizzes-${width}`);
    await context.close();
  }

  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await open(width, height, student);
    await page.goto(`${origin}/student/quiz/${quiz.id}?review=${attempt.data.id}`);
    await page.getByRole("heading", { name: /مراجعة إجاباتك/ }).waitFor();
    await shot(page, `review-mistakes-${width}`);
    await page.getByRole("button", { name: /كل الأسئلة/ }).click();
    await shot(page, `review-all-${width}`);
    await page.getByRole("button", { name: "تفاصيل الاختبار ومحاولاتك" }).click();
    await page.getByText("محاولاتك السابقة").waitFor();
    await shot(page, `quiz-intro-${width}`);
    await page.goto(`${origin}/student/bootcamps/${course.id}#quizzes`);
    await page.locator("#quizzes").getByText("اختبار الوحدة الأولى: أساسيات التحليل").waitFor();
    await page.locator("#quizzes").scrollIntoViewIfNeeded();
    await shot(page, `bootcamp-page-${width}`);
    await context.close();
  }

  // ─── الطالب يخوض محاولة من الواجهة: التنقّل بين الأسئلة وتأكيد الإنهاء ───
  {
    const { context, page } = await open(1440, 1000, student);
    await page.goto(`${origin}/student/quiz/${quiz.id}`);
    await page.getByRole("button", { name: "محاولة جديدة" }).click();
    await page.getByRole("radio", { name: "AVERAGE" }).click();
    await page.getByRole("button", { name: /السؤال ٢/ }).click();
    await page.getByRole("radio", { name: "pandas" }).click();
    await shot(page, "quiz-taking-1440");
    await page.getByRole("button", { name: /إنهاء الاختبار/ }).click();
    await page.getByText(/بلا إجابة، وتُحتسب خاطئة/).waitFor();
    await shot(page, "quiz-confirm-1440");
    await page.getByRole("button", { name: "ارجع للأسئلة المتبقية" }).click();
    await page.getByRole("radio", { name: "صح" }).click();
    await page.getByRole("button", { name: /السؤال ٤/ }).click();
    await page.getByRole("radio", { name: "المدرّج التكراري" }).click();
    await page.getByRole("button", { name: /إنهاء الاختبار/ }).click();
    await page.getByRole("heading", { name: /مراجعة إجاباتك — المحاولة ٢/ }).waitFor();
    await page.getByText("ناجح").first().waitFor();
    await shot(page, "quiz-passed-review-1440");
    await context.close();
  }

  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const { context, page } = await open(width, height, mentor);
    await page.goto(`${origin}/mentor/quizzes/${quiz.id}/results`);
    await page.getByRole("heading", { name: /نتائج: اختبار الوحدة الأولى/ }).waitFor();
    await page.getByText(student.fullName).first().waitFor();
    await shot(page, `mentor-results-${width}`);
    await page.getByRole("button", { name: "المحاولات" }).first().click();
    await page.getByRole("button", { name: "عرض الإجابات" }).first().waitFor();
    await shot(page, `mentor-attempts-${width}`);
    await page.getByRole("button", { name: "عرض الإجابات" }).first().click();
    await page.getByRole("heading", { name: new RegExp(`إجابات ${student.fullName} — المحاولة`) }).waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/mentor-review-modal-${width}.png` });
    await context.close();
  }
  {
    const { context, page } = await open(1440, 1000, mentor);
    await page.goto(`${origin}/mentor/quizzes`);
    await page.getByRole("link", { name: /النتائج/ }).or(page.getByRole("button", { name: /النتائج/ })).first().waitFor();
    await shot(page, "mentor-builder-1440");
    await context.close();
  }

  // ─── معاينة الأدمن: كل ما أرفقه المرشد وفحص الجودة ───
  for (const [width, height] of [[1440, 1000], [768, 1024], [390, 844]]) {
    const { context, page } = await open(width, height, admin);
    await page.goto(`${origin}/admin/preview/courses/${course.id}`);
    await page.getByRole("heading", { name: "ما أرفقه المرشد" }).waitFor();
    const audit = page.locator(".content-audit");
    await audit.getByText("درس فيديو بلا مقطع").waitFor();
    await audit.getByText("بلا أسئلة — لا يظهر للطالب أصلاً.").waitFor();
    await audit.getByText("مشروع بلا معايير تقييم.").waitFor();
    await audit.scrollIntoViewIfNeeded();
    await shot(page, `admin-preview-${width}`);
    await page.getByRole("button", { name: "توسيع الكل" }).click();
    await audit.getByText("الإجابة الصحيحة").first().waitFor();
    await shot(page, `admin-preview-expanded-${width}`);
    if (width === 1440) {
      await page.getByRole("link", { name: "افتح الدرس" }).click();
      await page.getByRole("heading", { name: "تنظيف البيانات" }).first().waitFor();
      await page.goBack();
      await page.getByRole("heading", { name: "ما أرفقه المرشد" }).waitFor();
      await page.getByRole("button", { name: "توسيع الكل" }).click();
      await page.getByRole("link", { name: "نتائج الطلاب" }).first().click();
      await page.getByRole("heading", { name: /نتائج: اختبار الوحدة الأولى/ }).waitFor();
      await page.getByRole("link", { name: "معاينة المعسكر" }).waitFor();
      await shot(page, "admin-results-1440");
    }
    await context.close();
  }

  assert.deepEqual(errors, [], "page errors");
  assert.deepEqual(apiErrors, [], "API 5xx");
  console.log(`✔ screenshots in ${out}`);
} finally {
  await browser.close();
  await cleanup();
  const left = await prisma.course.count({ where: { slug: { startsWith: PREFIX } } });
  const leftUsers = await prisma.user.count({ where: { email: { startsWith: PREFIX } } });
  console.log(`cleanup: ${left} courses, ${leftUsers} users left`);
  await prisma.$disconnect();
}
