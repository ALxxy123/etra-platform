// فحص بصري وسلوكي للتخرج والشهادة والتقرير (المرحلة ٤ب) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-completion.mjs
//
// ينشئ طالباً ومرشداً وأدمن واشتراكاً بخطة يعتمدها الطالب، ويجتاز مراحله عبر الـAPI (واجهتها
// فُحصت في verify-guidance-progress)، ثم: الطالب يرى تقريره وما ينقصه ← المرشد لا يستطيع
// التقييم الختامي قبل اكتمال الشروط ← بعد اجتياز المشروع يسجّله فتصدر الشهادة ← الطالب يراها
// ويطبعها ← صفحة التحقق العامة ← الأدمن يلغيها فتظهر ملغاة. يحذف ما أنشأه وحده.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { removeGuidanceEnrollment } from './guidance-verify-cleanup.mjs';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

const origin = process.env.WEB_TEST_URL ?? 'http://127.0.0.1:4199';
const api = process.env.GUIDANCE_API ?? 'http://127.0.0.1:4615';
const dbUrl = process.env.DATABASE_URL;
for (const value of [origin, api, dbUrl]) {
  assert.ok(value && ['localhost', '127.0.0.1'].includes(new URL(value).hostname), `local only: ${value}`);
}
const secret = /^JWT_ACCESS_SECRET="?([^"\r\n]+)"?/m.exec(readFileSync('apps/api/.env', 'utf8'))?.[1];
assert.ok(secret, 'JWT_ACCESS_SECRET in apps/api/.env');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const out = 'output/guidance-completion';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const userIds = [];
let enrollment;
let mentorProfile;
let browser;
let lastPage = null;
const errors = [];
const serverErrors = [];

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sign(user) {
  const now = Math.floor(Date.now() / 1000);
  const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role: user.role, fullName: user.fullName, iat: now, exp: now + 1800 })}`;
  return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`;
}

/** نداء مباشر للـAPI باسم مستخدم — لخطوات فُحصت واجهتها في سكربتات أخرى. */
async function call(user, method, path, body) {
  const response = await fetch(`${api}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${sign(user)}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text).data : undefined;
}

/** `user` = null لزائر بلا حساب (صفحة التحقق العامة). `promptText` ردّ نوافذ السؤال. */
async function open(user, width, promptText) {
  const token = user ? sign(user) : null;
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA' });
  if (user) {
    await context.addInitScript(
      ([t, u]) => {
        sessionStorage.setItem('etra-auth', '1');
        sessionStorage.setItem('etra-access-token', t);
        sessionStorage.setItem('etra-user', JSON.stringify(u));
        localStorage.setItem('etra-role', u.role.toLowerCase());
      },
      [token, { id: user.id, email: user.email, role: user.role, fullName: user.fullName }],
    );
  }
  await context.route('**/api/**', async (route) => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    try {
      const response = await route.fetch({
        url: `${api}${url.pathname}${url.search}`,
        headers: token ? { ...incoming.headers(), authorization: `Bearer ${token}` } : incoming.headers(),
        maxRedirects: 0,
      });
      if (response.status() >= 500) serverErrors.push(`${incoming.method()} ${url.pathname}: ${response.status()}`);
      await route.fulfill({ response });
    } catch (error) {
      // طلب في الخلفية قطعه إغلاق السياق بعد انتهاء الخطوة — ليس عطلاً في المنصة.
      if (!/disposed|closed/i.test(String(error))) throw error;
    }
  });
  const page = await context.newPage();
  lastPage = page;
  page.on('pageerror', (error) => errors.push(`${user?.role ?? 'VISITOR'} ${width}: ${error.message}`));
  page.on('dialog', (dialog) => dialog.accept(promptText));
  return { context, page };
}

async function capture(page, name, width) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 1, `${name} ${width}: horizontal overflow ${overflow}px`);
  await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
}

try {
  assert.equal((await (await fetch(`${api}/api/guidance-availability`)).json()).data.available, true, 'run the API with GUIDANCE_PREVIEW=true');
  const track = await prisma.guidanceTrack.findFirst({
    where: { slug: 'demo-backend-web', deletedAt: null },
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        take: 1,
        include: { milestones: { orderBy: { position: 'asc' } }, levels: { orderBy: { position: 'asc' }, take: 1 }, rubrics: { take: 1 } },
      },
    },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0], 'run seed-guidance-demo.mjs first');
  const milestones = version.milestones.filter((m) => m.isRequired);

  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({
      data: { email: `completion-${role.toLowerCase()}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `ريم العتيبي ${run}`);
  const mentor = await makeUser('MENTOR', `سلطان مرشد التخرج ${run}`);
  const admin = await makeUser('ADMIN', `مالك المسار ${run}`);
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });
  enrollment = await prisma.guidanceEnrollment.create({
    data: {
      userId: student.id,
      trackId: track.id,
      trackVersionId: version.id,
      packageId: pkg.id,
      packageVersionId: pkg.versions[0].id,
      status: 'DIAGNOSIS',
      entitlementSnapshot: pkg.versions[0].entitlements,
      price: pkg.versions[0].price,
      paidAt: new Date(),
    },
  });
  await prisma.guidanceMentorAssignment.create({
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص التخرج البصري', assignedById: admin.id },
  });
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: enrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني خدمة حجز موثوقة مرحلة بعد مرحلة ثم المشروع النهائي',
      createdById: mentor.id,
      items: {
        create: milestones.map((m, i) => ({ milestoneId: m.id, position: i + 1, title: m.title, estimatedHours: m.estimatedHours, isRequired: m.isRequired, targetWeek: i + 1 })),
      },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(student, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });

  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/reem/booking', commitSha: '7c0d1e9ab42' }];
  const pendingSubmission = async () => (await call(mentor, 'GET', '/guidance/mentor/reviews')).find((q) => q.enrollmentId === enrollment.id)?.submissionId;
  // المراحل الإلزامية كلها مجتازة عبر الـAPI — الخادم يسجّل أدلة المهارات ويفتح التالية.
  for (const m of milestones) {
    const base = `/guidance/enrollments/${enrollment.id}/milestones/${m.id}`;
    await call(student, 'POST', `${base}/start`, {});
    await call(student, 'POST', `${base}/submissions`, { evidence });
    const submissionId = await pendingSubmission();
    const { content } = await call(mentor, 'GET', `/guidance/mentor/submissions/${submissionId}`);
    await call(mentor, 'POST', `/guidance/mentor/submissions/${submissionId}/review`, {
      decision: 'PASSED',
      scores: content.rubric.criteria.map((c, i) => ({ criterionId: c.id, level: i === 0 ? 4 : 3 })),
      feedback: 'المخرج يحقق شروط القبول والاختبارات تثبت السلوك المطلوب.',
    });
  }

  const studentReport = `${origin}/student/guidance/${enrollment.id}/report`;
  const mentorCompletion = `${origin}/mentor/guidance/students/${enrollment.id}/completion`;
  browser = await chromium.launch({ headless: true });

  // ─── قبل اكتمال الشروط: تقرير تقدّم وما ينقص، بلا شهادة ───
  for (const width of [390, 768, 1440]) {
    const { context, page } = await open(student, width);
    await page.goto(width === 1440 ? `${origin}/student/guidance` : studentReport);
    if (width === 1440) await page.getByRole('link', { name: 'تقريري وشهادتي' }).click();
    await page.getByRole('heading', { name: 'شروط التخرج' }).waitFor();
    assert.equal(await page.locator('.guidance-completion__checks li.is-met').count(), 2, 'milestones passed and no open appeal');
    await page.getByText(/خطوتك التالية: اجتياز المشروع النهائي/).waitFor();
    assert.equal(await page.locator('.guidance-certificate').count(), 0, 'no certificate before the conditions are met');
    await page.getByText(/النتائج تعكس نطاق الأدلة التي راجعتها إترا/).waitFor();
    await capture(page, 'student-report-progress', width);
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 390);
    await page.goto(mentorCompletion);
    await page.getByText(/يُسجَّل التقييم الختامي بعد اكتمال الشروط/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة' }).isDisabled(), true, 'final assessment is blocked until the conditions are met');
    await capture(page, 'mentor-completion-not-ready', 390);
    await context.close();
  }

  // ─── المشروع النهائي مجتاز (واجهته فُحصت في verify-guidance-project) ───
  await call(mentor, 'PUT', `/guidance/mentor/enrollments/${enrollment.id}/project`, {
    title: 'نظام حجز مواعيد عيادة',
    brief: 'عيادة صغيرة تحتاج حجز مواعيد بلا تعارض، مع إلغاء وإعادة جدولة وسجل للتغييرات.',
    deliverables: 'مستودع بالكود والاختبارات، وREADME يشرح التشغيل والقرارات.',
    rubricId: version.rubrics[0].id,
    evidenceTypes: ['GIT_COMMIT'],
  });
  await call(student, 'POST', `/guidance/enrollments/${enrollment.id}/project/submissions`, { evidence });
  const project = (await call(mentor, 'GET', `/guidance/mentor/enrollments/${enrollment.id}/project`)).project;
  await call(mentor, 'POST', `/guidance/mentor/project-submissions/${project.submissions[0].id}/review`, {
    decision: 'PASSED',
    scores: project.rubric.criteria.map((c) => ({ criterionId: c.id, level: 3 })),
    feedback: 'المشروع يحقق المعايير: القيد داخل المعاملة والاختبار يثبته.',
  });

  // ─── المرشد يسجّل التقييم الختامي فتصدر الشهادة ───
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/students/${enrollment.id}`);
    await page.getByRole('link', { name: 'التقييم الختامي' }).click();
    await page.getByText(/اكتملت الشروط/).waitFor();
    assert.equal(await page.locator('.guidance-completion__checks li.is-met').count(), 3);
    const summary = 'بنت ريم خدمة حجز موثوقة باختبارات تثبت منع الحجز المزدوج، ووثّقت قراراتها في README.';
    await page.getByLabel('ما أنجزه الطالب').fill(summary);
    await page.getByLabel('نقاط التطوير').fill('تعميق المراقبة وقياس الأداء تحت الحمل، وكتابة اختبارات تكامل أوسع.');
    // بلا أسئلة تحقق (لا دفاع في الباقة): الخادم يرفض ويذكر الناقص، ويبقى ما كُتب.
    await page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة' }).click();
    await page.getByText(/سجّل أسئلة التحقق من الفهم ونتيجتها/).waitFor();
    assert.equal(await page.getByLabel('ما أنجزه الطالب').inputValue(), summary, 'final assessment form lost after a refused save');
    await page.getByLabel('أسئلة التحقق من الفهم ونتيجتها').fill('سألتها عن سبب اختيار القيد الفريد وكيف تختبر التزامن — أجابت بأمثلة من كودها.');
    await capture(page, 'mentor-completion', 1440);
    await page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة' }).click();
    await page.getByText(/سُجّل التقييم الختامي وصدرت الشهادة رقم EG-/).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'سجّل التقييم الختامي' }).count(), 0, 'the assessment form must close once recorded');
    await capture(page, 'mentor-completion-done', 1440);
    await context.close();
  }

  const certificate = await prisma.guidanceCertificate.findUniqueOrThrow({ where: { enrollmentId: enrollment.id } });
  assert.match(certificate.number, /^EG-\d{4}-\d{6}$/);

  // ─── الطالب: شهادته وتقريره، والطباعة تُخرج الشهادة وحدها ───
  for (const width of [390, 768, 1440]) {
    const { context, page } = await open(student, width);
    await page.goto(studentReport);
    await page.locator('.guidance-certificate').waitFor();
    await page.getByText(certificate.number).first().waitFor();
    assert.equal(await page.getByText('معتمدة').count(), 0, 'the certificate must not claim accreditation');
    assert.equal(await page.getByText(/سلطان مرشد التخرج/).count(), 0, 'the student sees the mentor first name only');
    await page.getByText(/تعميق المراقبة وقياس الأداء/).waitFor();
    if (width === 390) {
      // على الجوال كل مهارة بطاقة بعناوين خاناتها — عمود «الدليل» ظاهر بلا تمرير أفقي.
      const evidenceCell = page.locator('.guidance-admin__table--stack td[data-label="الدليل"]').first();
      const box = await evidenceCell.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'the evidence column must be visible on a phone');
    }
    await capture(page, 'student-certificate', width);
    if (width === 1440) {
      await page.emulateMedia({ media: 'print' });
      assert.equal(await page.getByRole('heading', { name: 'تقريري وشهادتي' }).isVisible(), false, 'print shows the certificate only');
      assert.equal(await page.locator('.guidance-certificate__name').isVisible(), true);
      await page.screenshot({ path: `${out}/student-certificate-print-1440.png` });
      await page.emulateMedia({ media: 'screen' });
    }
    await context.close();
  }

  // ─── صفحة التحقق العامة: بلا حساب وببيانات محدودة ───
  for (const width of [390, 1440]) {
    const { context, page } = await open(null, width);
    await page.goto(`${origin}/guidance/verify/${certificate.verifyCode.toLowerCase()}`);
    await page.getByText('شهادة صحيحة صادرة عن إترا.').waitFor();
    await page.getByText(certificate.holderName).waitFor();
    assert.equal(await page.getByText(student.email).count(), 0, 'the public page must not show the email');
    assert.equal(await page.getByText(certificate.verifyCode).count(), 0);
    await capture(page, 'public-verify', width);
    await context.close();
  }
  {
    const { context, page } = await open(null, 390);
    await page.goto(`${origin}/guidance/verify/ZZZZZZZZZZZZZZZZ`);
    await page.getByText('لا شهادة بهذا الرمز.').waitFor();
    assert.equal(await page.getByText(/ربما حُذف/).count(), 0, 'an unknown code gets a plain answer, not the generic not-found state');
    await capture(page, 'public-verify-unknown', 390);
    await context.close();
  }

  // ─── الأدمن: قائمة الشهادات والإلغاء بسبب ───
  for (const width of [390, 1440]) {
    const { context, page } = await open(admin, width, 'ثبت أن الدليل المسلَّم منقول من مستودع عام');
    await page.goto(`${origin}/admin/guidance/certificates`);
    const row = page.locator('tr', { hasText: certificate.number });
    await row.waitFor();
    if (width === 390) {
      const action = await row.getByRole('button', { name: 'إلغاء' }).boundingBox();
      assert.ok(action && action.x >= 0 && action.x + action.width <= 390, 'the revoke action must be reachable on a phone');
    }
    await capture(page, 'admin-certificates', width);
    if (width === 1440) {
      await row.getByRole('button', { name: 'إلغاء' }).click();
      await page.getByText(new RegExp(`أُلغيت الشهادة ${certificate.number}`)).waitFor();
      await row.getByText('ملغاة').waitFor();
      await page.goto(`${origin}/admin/guidance/enrollments/${enrollment.id}/report`);
      await page.getByRole('heading', { name: 'تقرير الطالب' }).waitFor();
      await page.getByText(/ملغاة\./).waitFor();
      assert.equal(await page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة' }).count(), 0, 'the admin reads the report only');
      await capture(page, 'admin-report', 1440);
    }
    await context.close();
  }
  {
    const { context, page } = await open(null, 390);
    await page.goto(`${origin}/guidance/verify/${certificate.verifyCode}`);
    await page.getByText('هذه الشهادة ملغاة ولا يُعتدّ بها.').waitFor();
    await page.locator('.guidance-certificate.is-revoked .guidance-certificate__revoked').waitFor();
    await capture(page, 'public-verify-revoked', 390);
    await context.close();
  }
  {
    const { context, page } = await open(student, 768);
    await page.goto(studentReport);
    await page.getByText(/أُلغيت هذه الشهادة/).waitFor();
    assert.equal(await page.getByRole('button', { name: /اطبع الشهادة/ }).count(), 0, 'a revoked certificate is not offered for printing');
    await capture(page, 'student-certificate-revoked', 768);
    await context.close();
  }

  // ─── ما قرّره الخادم في القاعدة ───
  const after = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
  assert.equal(after.status, 'COMPLETED');
  const revoked = await prisma.guidanceCertificate.findUniqueOrThrow({ where: { id: certificate.id } });
  assert.ok(revoked.revokedAt && revoked.number === certificate.number && revoked.verifyCode === certificate.verifyCode, 'revocation keeps the number and code');
  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance completion verified (report, final assessment, certificate, print, public verify, revoke) — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  if (enrollment) await removeGuidanceEnrollment(prisma, enrollment.id, { userIds, dbUrl });
  if (mentorProfile) {
    await prisma.guidanceMentorSlot.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentorTrack.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentor.deleteMany({ where: { id: mentorProfile.id } });
  }
  await prisma.guidanceAudit.deleteMany({ where: { actorId: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
