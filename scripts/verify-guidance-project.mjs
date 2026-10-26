// فحص بصري وسلوكي للمشروع النهائي والدفاع (المرحلة ٤أ) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-project.mjs
//
// ينشئ طالباً على باقة تشمل الدفاع، ومرشداً وأدمن، ثم: المرشد يسند المشروع ← الطالب يسلّم
// التصميم ← المرشد يعتمده ← الطالب يسلّم التنفيذ ← المرشد يطلب تعديلاً (والحرج يمنع القبول)
// ← الطالب يعيد التسليم بدورة من باقته ← الأدمن يمنح دورة ← المرشد يقبل ← الدفاع في جلسة
// مكتملة. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-project';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const CYCLES = 'project.resubmission_cycles';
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

/** نداء مباشر للـAPI باسم مستخدم — لخطوات فُحصت واجهتها في موضع آخر من هذا السكربت. */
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

async function open(user, width) {
  const token = sign(user);
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA' });
  await context.addInitScript(
    ([t, u]) => {
      sessionStorage.setItem('etra-auth', '1');
      sessionStorage.setItem('etra-access-token', t);
      sessionStorage.setItem('etra-user', JSON.stringify(u));
      localStorage.setItem('etra-role', u.role.toLowerCase());
    },
    [token, { id: user.id, email: user.email, role: user.role, fullName: user.fullName }],
  );
  await context.route('**/api/**', async (route) => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    try {
      const response = await route.fetch({
        url: `${api}${url.pathname}${url.search}`,
        headers: { ...incoming.headers(), authorization: `Bearer ${token}` },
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
  page.on('pageerror', (error) => errors.push(`${user.role} ${width}: ${error.message}`));
  page.on('dialog', (dialog) => dialog.accept());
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
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-ultimate', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0], 'run seed-guidance-demo.mjs first');

  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({
      data: { email: `project-${role.toLowerCase()}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `نورة طالبة المشروع ${run}`);
  const mentor = await makeUser('MENTOR', `فهد مرشد المشروع ${run}`);
  const admin = await makeUser('ADMIN', `مالك المسار ${run}`);
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });
  const startsAt = new Date(Date.now() - 14 * 86_400_000);
  enrollment = await prisma.guidanceEnrollment.create({
    data: {
      userId: student.id,
      trackId: track.id,
      trackVersionId: version.id,
      packageId: pkg.id,
      packageVersionId: pkg.versions[0].id,
      status: 'ACTIVE',
      entitlementSnapshot: pkg.versions[0].entitlements,
      price: pkg.versions[0].price,
      paidAt: startsAt,
      startsAt,
      endsAt: new Date(startsAt.getTime() + pkg.versions[0].durationWeeks * 7 * 86_400_000),
    },
  });
  await prisma.guidanceMentorAssignment.create({
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص المشروع البصري', assignedById: admin.id },
  });
  // رصيد الباقة كما تتركه تسوية الدفع: ثلاث دورات إعادة تسليم، وجلسات.
  const cycles = await prisma.guidanceEntitlementBalance.create({ data: { enrollmentId: enrollment.id, key: CYCLES, granted: 3 } });
  await prisma.guidanceCreditLedger.create({
    data: { enrollmentId: enrollment.id, balanceId: cycles.id, key: CYCLES, type: 'GRANT', quantity: 3, idempotencyKey: `verify-project:${run}:grant-cycles`, reason: 'visual check' },
  });
  const sessions = await prisma.guidanceEntitlementBalance.create({ data: { enrollmentId: enrollment.id, key: 'mentor.sessions.total', granted: 7, consumed: 1 } });

  /** جلسة متابعة مكتملة «الآن» برصيدها — جلسة الدفاع بعد تسليم التنفيذ. */
  async function completedSession() {
    const reserve = await prisma.guidanceCreditLedger.create({
      data: { enrollmentId: enrollment.id, balanceId: sessions.id, key: 'mentor.sessions.total', type: 'RESERVE', quantity: 1, idempotencyKey: `verify-project:${run}:reserve`, reason: 'visual check' },
    });
    await prisma.guidanceCreditLedger.create({
      data: { enrollmentId: enrollment.id, balanceId: sessions.id, key: 'mentor.sessions.total', type: 'CONSUME', quantity: 1, reservationId: reserve.id, idempotencyKey: `verify-project:${run}:consume`, reason: 'visual check' },
    });
    const start = new Date();
    const slot = await prisma.guidanceMentorSlot.create({
      data: { mentorId: mentorProfile.id, startAt: start, endAt: new Date(start.getTime() + 30 * 60_000), minutes: 30, meetingUrl: 'https://meet.test/defense', createdById: mentor.id },
    });
    return prisma.guidanceSession.create({
      data: {
        enrollmentId: enrollment.id,
        mentorId: mentorProfile.id,
        slotId: slot.id,
        purpose: 'FOLLOW_UP',
        status: 'COMPLETED',
        startAt: slot.startAt,
        endAt: slot.endAt,
        agenda: 'الدفاع عن المشروع النهائي',
        reservationId: reserve.id,
        summary: 'ناقشنا قرارات التصميم ونقاط الفشل',
        nextSteps: 'يُسجَّل الدفاع في صفحة المشروع',
        outcomeAt: slot.endAt,
        outcomeById: mentor.id,
      },
    });
  }

  const studentPage = `${origin}/student/guidance/${enrollment.id}/project`;
  const mentorPage = `${origin}/mentor/guidance/students/${enrollment.id}/project`;
  const projectApi = `/guidance/enrollments/${enrollment.id}/project`;
  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/noura/clinic-booking', commitSha: '4be1a09c7d2' }];
  const fillEvidence = async (page) => {
    await page.getByLabel('الرابط (https)').fill('https://github.com/noura/clinic-booking');
    await page.getByLabel('معرّف commit').fill('4be1a09c7d2');
  };

  browser = await chromium.launch({ headless: true });

  // ─── المرشد يسند المشروع ───
  {
    const { context, page } = await open(mentor, 390);
    await page.goto(mentorPage);
    await page.getByRole('heading', { name: 'إسناد المشروع النهائي' }).waitFor();
    await capture(page, 'mentor-assign', 390);
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/students/${enrollment.id}`);
    await page.getByRole('link', { name: 'المشروع النهائي' }).click();
    await page.getByRole('heading', { name: 'إسناد المشروع النهائي' }).waitFor();
    await page.getByText(/تشمل بوابة تصميم قبل التنفيذ ودفاعاً بعده/).waitFor();
    await page.getByLabel('عنوان المشروع').fill('نظام حجز مواعيد عيادة الأسنان');
    // وصف ناقص يرفضه الخادم برسالة عربية — ويبقى ما كتبه المرشد.
    await page.getByLabel('السيناريو').fill('قصير');
    await page.getByRole('button', { name: 'أسنِد المشروع' }).click();
    await page.getByRole('alert').first().waitFor();
    assert.equal(await page.getByText('Validation failed').count(), 0, 'validation errors must name the field in Arabic');
    assert.equal(await page.getByLabel('عنوان المشروع').inputValue(), 'نظام حجز مواعيد عيادة الأسنان', 'brief form lost after a failed save');
    await page.getByLabel('السيناريو').fill('عيادة أسنان بثلاثة أطباء تحتاج حجز مواعيد بلا تعارض، مع إلغاء وإعادة جدولة وسجل للتغييرات، ولوحة بسيطة لموظف الاستقبال.');
    await page.getByLabel('المخرجات المطلوبة').fill('مستودع بالكود والاختبارات، وREADME يشرح التشغيل وقرارات التصميم، ووثيقة تصميم قبل التنفيذ.');
    await page.locator('#pj-due').fill('2030-02-01');
    await capture(page, 'mentor-assign', 1440);
    await page.getByRole('button', { name: 'أسنِد المشروع' }).click();
    await page.getByText(/أُسند المشروع/).waitFor();
    await page.getByRole('heading', { name: 'تعديل وصف المشروع' }).waitFor();
    await context.close();
  }

  // ─── الطالب يرى مشروعه ويسلّم التصميم ───
  for (const width of [390, 768]) {
    const { context, page } = await open(student, width);
    await page.goto(studentPage);
    await page.getByRole('heading', { name: 'نظام حجز مواعيد عيادة الأسنان' }).waitFor();
    await capture(page, 'student-assigned', width);
    await context.close();
  }
  {
    const { context, page } = await open(student, 1440);
    await page.goto(`${origin}/student/guidance`);
    await page.getByRole('link', { name: 'مشروعي النهائي' }).click();
    await page.getByRole('heading', { name: 'سلّم تصميم المشروع' }).waitFor();
    // ثلاث خطوات للباقة التي تشمل الدفاع، ولا تسليم للتنفيذ قبل اعتماد التصميم.
    assert.equal(await page.locator('.guidance-journey__steps li').count(), 3);
    assert.equal(await page.getByRole('button', { name: 'سلّم المشروع' }).count(), 0, 'no build submission before the design is approved');
    await fillEvidence(page);
    await capture(page, 'student-assigned', 1440);
    await page.getByRole('button', { name: 'سلّم التصميم' }).click();
    await page.getByText(/سُلّم التصميم/).waitFor();
    await context.close();
  }

  // ─── المرشد يعتمد التصميم (من طابور المراجعة) ───
  {
    const { context, page } = await open(mentor, 768);
    await page.goto(`${origin}/mentor/guidance/reviews`);
    await page.getByText(/تصميم المشروع النهائي: نظام حجز/).waitFor();
    await capture(page, 'mentor-queue', 768);
    await page.getByRole('link', { name: 'راجِع' }).first().click();
    await page.getByRole('heading', { name: 'مراجعة التصميم' }).waitFor();
    assert.equal(await page.locator('select[id^="crit-"]').count(), 0, 'the design gate is reviewed without rubric scores');
    assert.equal(await page.getByText('بانتظار مراجعة المرشد.').count(), 1, 'the pending submission must not be repeated in the history');
    await page.locator('#rv-decision').selectOption('PASSED');
    await page.getByLabel('ملاحظتك للطالب').fill('التصميم يفصل الحجز عن الجدولة بوضوح. ابدأ التنفيذ بالقيد الفريد على (الطبيب، الوقت).');
    await capture(page, 'mentor-design-review', 768);
    await page.getByRole('button', { name: 'احفظ المراجعة' }).click();
    await page.getByText(/حُفظت المراجعة/).waitFor();
    await context.close();
  }

  // ─── الطالب يسلّم التنفيذ، والمرشد يطلب تعديلاً ───
  {
    const { context, page } = await open(student, 1440);
    await page.goto(studentPage);
    await page.getByRole('heading', { name: 'سلّم المشروع' }).waitFor();
    await page.getByText('تسليمك الأول بلا مقابل.').waitFor();
    await fillEvidence(page);
    await page.getByRole('button', { name: 'سلّم المشروع' }).click();
    await page.getByText(/سُلّم المشروع/).waitFor();
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(mentorPage);
    await page.getByRole('heading', { name: 'مراجعة التنفيذ' }).waitFor();
    const selects = await page.locator('select[id^="crit-"]').all();
    for (const [i, select] of selects.entries()) await select.selectOption(i === 0 ? '1' : '4');
    await page.getByText(/معيار حرج غير مستوفى/).first().waitFor();
    assert.equal(await page.locator('#rv-decision option[value="PASSED"]').isDisabled(), true, 'PASSED must be disabled when a critical criterion fails');
    await page.locator('#rv-decision').selectOption('CHANGES_REQUESTED');
    await page.getByLabel('ملاحظتك للطالب').fill('صحة الوظائف: إعادة الجدولة تتجاوز القيد الفريد فيتكرّر الموعد. أضف الفحص داخل المعاملة واختباراً يثبته.');
    await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)').fill('تحتاج متابعة — داخلي للفحص');
    await capture(page, 'mentor-build-review', 1440);
    await page.getByRole('button', { name: 'احفظ المراجعة' }).click();
    await page.getByText(/أُرسل طلب التعديل/).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'مراجعة التنفيذ' }).count(), 0, 'review form must close after the review is saved');
    await context.close();
  }

  // ─── الطالب يعيد التسليم بدورة من باقته ───
  {
    const { context, page } = await open(student, 768);
    await page.goto(studentPage);
    await page.getByRole('heading', { name: 'أعد تسليم المشروع' }).waitFor();
    await capture(page, 'student-changes', 768);
    await context.close();
  }
  {
    const { context, page } = await open(student, 390);
    await page.goto(studentPage);
    await page.getByRole('heading', { name: 'أعد تسليم المشروع' }).waitFor();
    await page.getByText(/إعادة الجدولة تتجاوز القيد الفريد/).waitFor();
    assert.equal(await page.getByText('داخلي للفحص', { exact: false }).count(), 0, 'internal notes leaked to the student');
    await page.getByText(/إعادة التسليم تستهلك دورة من باقتك\. دورات إعادة التسليم المتبقية: ٣ من ٣/).waitFor();
    const feedbackTop = (await page.getByText(/إعادة الجدولة تتجاوز القيد الفريد/).first().boundingBox()).y;
    const formTop = (await page.getByRole('heading', { name: 'أعد تسليم المشروع' }).boundingBox()).y;
    assert.ok(feedbackTop < formTop, 'mentor feedback must come before the resubmission form');
    await capture(page, 'student-changes', 390);
    await fillEvidence(page);
    await page.getByRole('button', { name: 'سلّم المشروع' }).click();
    await page.getByText(/سُلّم المشروع/).waitFor();
    await page.getByText(/دورات إعادة التسليم المتبقية: ٢ من ٣/).first().waitFor();
    await context.close();
  }

  // ─── الأدمن يقرأ المشروع ويمنح دورة بسبب ───
  for (const width of [390, 1440]) {
    const { context, page } = await open(admin, width);
    await page.goto(`${origin}/admin/guidance/enrollments/${enrollment.id}/project`);
    await page.getByRole('heading', { name: 'دورة إعادة تسليم إضافية' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'احفظ المراجعة' }).count(), 0, 'the admin reads the project but does not review it');
    await capture(page, 'admin-project', width);
    if (width === 1440) {
      await page.getByLabel('السبب').fill('تأخّرت مراجعة التصميم أسبوعاً بسبب إجازة المرشد');
      await page.getByRole('button', { name: 'امنح دورة إضافية' }).click();
      await page.getByText(/أُضيفت الدورة/).waitFor();
      await page.getByText(/دورات إعادة التسليم المتبقية: ٣ من ٤/).waitFor();
    }
    await context.close();
  }

  // ─── المرشد يقبل التنفيذ (عبر الـAPI — واجهة المراجعة فُحصت أعلاه) ثم الدفاع ───
  const pending = (await call(mentor, 'GET', `/guidance/mentor/enrollments/${enrollment.id}/project`)).project;
  await call(mentor, 'POST', `/guidance/mentor/project-submissions/${pending.submissions.find((s) => s.status === 'SUBMITTED').id}/review`, {
    decision: 'PASSED',
    scores: pending.rubric.criteria.map((c) => ({ criterionId: c.id, level: 3 })),
    feedback: 'القيد داخل المعاملة والاختبار يثبته. التنفيذ مقبول — بقي الدفاع.',
  });
  for (const width of [390, 768]) {
    const { context, page } = await open(student, width);
    await page.goto(studentPage);
    await page.getByText('بقي الدفاع عن مشروعك').waitFor();
    assert.equal(await page.getByRole('button', { name: 'سلّم المشروع' }).count(), 0, 'no submission once the build is accepted');
    await capture(page, 'student-defense', width);
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 390);
    await page.goto(mentorPage);
    await page.getByText(/لا جلسة مكتملة مع الطالب بعد/).waitFor();
    await capture(page, 'mentor-defense-no-session', 390);
    await context.close();
  }
  const session = await completedSession();
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(mentorPage);
    await page.getByRole('heading', { name: 'الدفاع', exact: true }).waitFor();
    await page.locator('#df-session').selectOption(session.id);
    await page.locator('#df-outcome').selectOption('PASSED');
    await page.getByLabel('دليل الفهم ونتيجة المناقشة').fill('شرحت لماذا القيد الفريد أضمن من القفل التطبيقي، وما يتغيّر عند تعدّد الفروع: تقسيم الجدول بالفرع وفهرس مركّب.');
    await capture(page, 'mentor-defense', 1440);
    await page.getByRole('button', { name: 'سجّل نتيجة الدفاع' }).click();
    await page.getByText(/سُجّل اجتياز الدفاع/).waitFor();
    await context.close();
  }
  for (const width of [390, 1440]) {
    const { context, page } = await open(student, width);
    await page.goto(studentPage);
    await page.getByText('اجتيز', { exact: true }).waitFor();
    await page.getByText(/القيد الفريد أضمن من القفل التطبيقي/).waitFor();
    await page.getByText('اعتُمد', { exact: true }).waitFor();
    await page.getByText('قُبل', { exact: true }).waitFor();
    assert.equal(await page.locator('.guidance-journey__steps li.is-done').count(), 3);
    await capture(page, 'student-passed', width);
    await context.close();
  }

  // ─── ما قرّره الخادم في القاعدة ───
  const project = await prisma.guidanceProject.findUniqueOrThrow({ where: { enrollmentId: enrollment.id } });
  assert.equal(project.status, 'PASSED');
  assert.ok(project.passedAt && project.acceptedAt && project.defenseSessionId === session.id, 'defense recorded on the completed session');
  const balance = await prisma.guidanceEntitlementBalance.findFirstOrThrow({ where: { enrollmentId: enrollment.id, key: CYCLES } });
  assert.deepEqual([balance.granted, balance.reserved, balance.consumed], [4, 0, 1], 'one resubmission cycle consumed, one granted by the admin');
  const kinds = (await prisma.guidanceSubmission.findMany({ where: { enrollmentId: enrollment.id }, orderBy: { submittedAt: 'asc' } })).map((s) => `${s.kind}#${s.attempt}`);
  assert.deepEqual(kinds, ['PROJECT_DESIGN#1', 'PROJECT#1', 'PROJECT#2']);
  // مسارات المشروع لا تظهر في اختبار الإخفاء إلا مطفأة — هنا نتأكد أن التسليم بعد الاجتياز مرفوض.
  const again = await fetch(`${api}/api${projectApi}/submissions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${sign(student)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ evidence }),
  });
  assert.equal(again.status, 409, 'no submission after the project passed');
  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance project verified (assign, design gate, review, resubmission cycle, admin grant, defense) — screenshots in ${out}/`);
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
