// فحص بصري وسلوكي لمراحل الخطة (المرحلة ٢د) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-progress.mjs
//
// ينشئ طالباً ومرشداً وأدمن واشتراكاً بخطة مقترحة يعتمدها الطالب عبر الـAPI (فتُنشأ
// حالات المراحل كما في الواقع)، ثم: الطالب يبدأ ويسلّم ← المرشد يطلب تعديلاً (والمعيار
// الحرج يمنع الاجتياز) ← الطالب يعترض ← الأدمن يقبل الاعتراض فتُفتح التالية ← المرشد
// يُجيز الثانية ← استنفاد محاولات الثالثة ومنح محاولة إضافية. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-progress';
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

/** نداء مباشر للـAPI باسم مستخدم — لخطوات التهيئة التي فُحصت واجهتها في موضع آخر. */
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
    include: {
      versions: {
        where: { status: 'PUBLISHED' },
        take: 1,
        include: { milestones: { orderBy: { position: 'asc' } }, levels: { orderBy: { position: 'asc' }, take: 1 } },
      },
    },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0], 'run seed-guidance-demo.mjs first');
  const milestones = version.milestones.filter((m) => m.isRequired).slice(0, 3);
  assert.equal(milestones.length, 3, 'demo track needs three required milestones');

  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({
      data: { email: `progress-${role.toLowerCase()}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `سارة طالبة المراحل ${run}`);
  const mentor = await makeUser('MENTOR', `خالد مرشد المراحل ${run}`);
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
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص المراحل البصري', assignedById: admin.id },
  });
  // خطة مقترحة كما يتركها المرشد (٢ج)، والطالب يعتمدها عبر الـAPI: الخادم ينشئ حالات المراحل.
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: enrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني خدمة حجز موثوقة مرحلة بعد مرحلة، بمخرج قابل للتقييم في كل واحدة',
      createdById: mentor.id,
      items: {
        create: milestones.map((m, i) => ({
          milestoneId: m.id,
          position: i + 1,
          title: m.title,
          estimatedHours: m.estimatedHours,
          isRequired: m.isRequired,
          targetWeek: i + 1,
          note: i === 0 ? 'ابدأ بالمسار السعيد ثم الأخطاء' : null,
        })),
      },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(student, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });

  const [m1, m2, m3] = milestones;
  const milestoneApi = (m) => `/guidance/enrollments/${enrollment.id}/milestones/${m.id}`;
  const evidence = [{ type: 'GIT_COMMIT', url: 'https://github.com/sara/booking', commitSha: '9f2c1ab7d4e' }];
  const pendingSubmission = async () =>
    (await call(mentor, 'GET', '/guidance/mentor/reviews')).find((q) => q.enrollmentId === enrollment.id)?.submissionId;

  browser = await chromium.launch({ headless: true });

  // ─── الطالب: مراحله، ثم يبدأ الأولى ويسلّمها ───
  for (const width of [390, 768]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/milestones`);
    await page.getByRole('heading', { name: 'مراحل خطتي' }).waitFor();
    await capture(page, 'student-milestones-start', width);
    await context.close();
  }
  {
    const { context, page } = await open(student, 1440);
    await page.goto(`${origin}/student/guidance`);
    await page.getByRole('link', { name: 'مراحلي', exact: true }).click();
    await page.getByRole('heading', { name: 'مراحل خطتي' }).waitFor();
    // الأولى متاحة والباقي مقفل بلا رابط، والمهارات «غير مقاس» لا صفر.
    assert.equal(await page.locator('.guidance-progress__list > li.is-locked').count(), 2);
    assert.equal(await page.locator('.guidance-progress__list a').count(), 1);
    assert.ok((await page.getByText(/غير مقاس/).count()) >= 1, 'unmeasured skills must say so');
    await capture(page, 'student-milestones-start', 1440);
    await page.getByRole('link', { name: 'افتح المرحلة' }).click();
    await page.getByRole('heading', { name: 'المشكلة' }).waitFor();
    await capture(page, 'student-milestone-available', 1440);
    await page.getByRole('button', { name: 'ابدأ المرحلة' }).click();
    await page.getByText(/بدأت المرحلة/).waitFor();
    // رابط http يُرفض، وما كتبه الطالب يبقى ليصحّحه.
    await page.getByLabel('الرابط (https)').fill('http://github.com/sara/booking');
    await page.getByLabel('معرّف commit').fill('9f2c1ab7d4e');
    await page.getByRole('button', { name: 'سلّم المرحلة' }).click();
    await page.getByRole('alert').first().waitFor();
    assert.equal(await page.getByLabel('معرّف commit').inputValue(), '9f2c1ab7d4e', 'evidence form lost after a failed submit');
    assert.equal(await page.getByText('Validation failed').count(), 0, 'validation errors must name the field in Arabic');
    await page.getByLabel('الرابط (https)').fill('https://github.com/sara/booking');
    await page.getByRole('button', { name: 'سلّم المرحلة' }).click();
    await page.getByText(/سُلّمت المرحلة/).waitFor();
    await page.getByText('بانتظار مراجعة المرشد.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'سلّم المرحلة' }).count(), 0, 'no second submission while one is pending');
    await context.close();
  }

  // ─── المرشد: الطابور، ثم مراجعة تطلب تعديلاً ───
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/reviews`);
    await page.getByText(student.fullName).waitFor();
    await capture(page, 'mentor-queue', 1440);
    await page.getByRole('link', { name: 'راجِع' }).first().click();
    await page.getByRole('heading', { name: 'تقييمك' }).waitFor();
    await page.getByRole('button', { name: 'بدأتُ المراجعة' }).click();
    await page.getByText(/بدأت مراجعة تسليمه/).waitFor();
    await page.locator('select[id^="crit-"]').first().waitFor();
    const selects = await page.locator('select[id^="crit-"]').all();
    // المعيار الحرج دون «مقبول»: الواجهة تمنع «اجتاز» قبل أن يرفضه الخادم.
    for (const [i, select] of selects.entries()) await select.selectOption(i === 0 ? '1' : '4');
    await page.getByText(/معيار حرج غير مستوفى/).first().waitFor();
    assert.equal(await page.locator('#rv-decision option[value="PASSED"]').isDisabled(), true, 'PASSED must be disabled when a critical criterion fails');
    await page.locator('#rv-decision').selectOption('CHANGES_REQUESTED');
    // ملاحظة قصيرة يرفضها الخادم — ويبقى ما اختاره المرشد.
    await page.getByLabel('ملاحظتك للطالب').fill('قصير');
    await page.getByRole('button', { name: 'احفظ المراجعة' }).click();
    await page.getByRole('alert').first().waitFor();
    assert.equal(await page.locator('select[id^="crit-"]').first().inputValue(), '1', 'review form lost after a failed save');
    await page.getByRole('alert').filter({ hasText: 'اكتب ملاحظة يفهمها الطالب' }).waitFor();
    await page.getByLabel('ملاحظتك للطالب').fill('صحة الوظائف: المسار السعيد يعمل لكن الحجز المتزامن يكرّر الموعد. أضف قيداً فريداً واختباراً يثبته ثم أعد التسليم.');
    await page.locator('#rv-due').fill('2030-01-15');
    await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)').fill('يحتاج متابعة — داخلي للفحص');
    await capture(page, 'mentor-review-changes', 1440);
    await page.getByRole('button', { name: 'احفظ المراجعة' }).click();
    await page.getByText(/أُرسل طلب التعديل/).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'تقييمك' }).count(), 0, 'review form must close after the review is saved');
    await context.close();
  }

  // ─── الطالب: يرى طلب التعديل بلا الداخلي، ثم يعترض ───
  for (const width of [390, 768]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/milestones/${m1.id}`);
    await page.getByRole('heading', { name: 'تسليماتي' }).waitFor();
    await page.getByText(/الحجز المتزامن يكرّر الموعد/).waitFor();
    assert.equal(await page.getByText('داخلي للفحص', { exact: false }).count(), 0, 'internal notes leaked to the student');
    await page.getByText(/موعد إعادة التسليم المتفق عليه/).waitFor();
    const feedbackTop = (await page.getByText(/الحجز المتزامن يكرّر الموعد/).first().boundingBox()).y;
    const formTop = (await page.getByRole('heading', { name: 'أعد التسليم' }).boundingBox()).y;
    assert.ok(feedbackTop < formTop, 'mentor feedback must come before the resubmission form');
    await capture(page, 'student-changes-requested', width);
    if (width === 768) {
      await page.getByRole('button', { name: 'أعترض على هذا التقييم' }).click();
      await page.getByLabel('ما الخطأ في التقييم؟').fill('القيد الفريد موجود في الهجرة الثانية، واختبار الحجز المتزامن في tests/booking.race.spec.ts');
      await page.getByRole('button', { name: 'أرسل الاعتراض' }).click();
      await page.getByText(/أُرسل اعتراضك/).waitFor();
      await page.getByText('قيد النظر').waitFor();
      // لا تُحرق محاولة والاعتراض قائم.
      assert.equal(await page.getByRole('button', { name: 'سلّم المرحلة' }).count(), 0, 'no resubmission while an appeal is open');
      await capture(page, 'student-appeal-open', width);
    }
    await context.close();
  }

  // ─── الأدمن: يبتّ في الاعتراض ───
  for (const width of [390, 1440]) {
    const { context, page } = await open(admin, width);
    await page.goto(`${origin}/admin/guidance/appeals`);
    const card = page.locator('.guidance-editor__section', { hasText: student.fullName });
    await card.waitFor();
    await capture(page, 'admin-appeals', width);
    if (width === 1440) {
      await card.locator('select[id^="ap-decision-"]').selectOption('OVERTURNED');
      await card.getByLabel('شرح القرار').fill('راجعنا المستودع: القيد الفريد واختبار التزامن موجودان عند الـcommit المسلَّم.');
      await card.getByRole('button', { name: 'احفظ القرار' }).click();
      await page.getByText(/قُبل الاعتراض واجتاز الطالب المرحلة/).waitFor();
    }
    await context.close();
  }

  // ─── الطالب: اجتاز الأولى وفُتحت الثانية وارتفعت مهاراتها بدليل ───
  for (const width of [390, 768, 1440]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/milestones`);
    await page.getByText(/اجتزت ١ من ٣ مرحلة/).waitFor();
    assert.equal(await page.locator('.guidance-progress__list > li.is-passed').count(), 1);
    assert.equal(await page.locator('.guidance-progress__list > li.is-locked').count(), 1);
    await capture(page, 'student-milestones-progress', width);
    await context.close();
  }

  // ─── المرشد يُجيز الثانية (التسليم عبر الـAPI — واجهته فُحصت أعلاه) ───
  await call(student, 'POST', `${milestoneApi(m2)}/start`, {});
  await call(student, 'POST', `${milestoneApi(m2)}/submissions`, { evidence, note: 'أضفت مخطط المعمارية في README' });
  {
    const { context, page } = await open(mentor, 768);
    await page.goto(`${origin}/mentor/guidance/reviews/${await pendingSubmission()}`);
    await page.locator('select[id^="crit-"]').first().waitFor();
    for (const select of await page.locator('select[id^="crit-"]').all()) await select.selectOption('3');
    await page.getByText(/يجوز الاجتياز/).waitFor();
    await page.locator('#rv-decision').selectOption('PASSED');
    await page.getByLabel('ملاحظتك للطالب').fill('الحجز المتزامن محميّ بقيد واختبار، والتصميم واضح. انتقل للمصادقة.');
    await capture(page, 'mentor-review-pass', 768);
    await page.getByRole('button', { name: 'احفظ المراجعة' }).click();
    await page.getByText(/سُجّل الاجتياز/).waitFor();
    await context.close();
  }

  // ─── استنفاد محاولات الثالثة ثم التدخل العلاجي من صفحة رحلة الطالب ───
  await call(student, 'POST', `${milestoneApi(m3)}/start`, {});
  for (let attempt = 1; attempt <= 3; attempt++) {
    await call(student, 'POST', `${milestoneApi(m3)}/submissions`, { evidence });
    const submissionId = await pendingSubmission();
    const { content } = await call(mentor, 'GET', `/guidance/mentor/submissions/${submissionId}`);
    await call(mentor, 'POST', `/guidance/mentor/submissions/${submissionId}/review`, {
      decision: 'CHANGES_REQUESTED',
      scores: content.rubric.criteria.map((c) => ({ criterionId: c.id, level: 1 })),
      feedback: `المحاولة ${attempt}: الصلاحيات لا تُفحص في مسار الإلغاء — أضف الحارس واختباره.`,
    });
  }
  for (const width of [390, 1440]) {
    const { context, page } = await open(mentor, width);
    await page.goto(`${origin}/mentor/guidance/students/${enrollment.id}`);
    await page.getByRole('heading', { name: 'تقدّم المراحل' }).waitFor();
    await page.getByText(/استنفد الطالب محاولات/).waitFor();
    assert.equal(await page.getByText(/مرشدك|اجتزتها/).count(), 0, 'student-voiced text shown to the mentor');
    await capture(page, 'mentor-remedial', width);
    if (width === 1440) {
      await page.getByLabel('التدخل العلاجي قبل محاولة إضافية').fill('جلسة علاجية عن حراس الصلاحيات، ومثال مشروح لمسار الإلغاء.');
      await page.getByRole('button', { name: 'امنح محاولة إضافية' }).click();
      await page.getByText(/مُنحت محاولة إضافية/).waitFor();
      assert.equal(await page.getByText(/استنفد الطالب محاولات/).count(), 0, 'remedial prompt must close once an attempt is granted');
    }
    await context.close();
  }
  {
    const { context, page } = await open(student, 390);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/milestones/${m3.id}`);
    await page.getByRole('heading', { name: 'أعد التسليم' }).waitFor();
    await page.getByText(/المحاولات المتبقية: ١/).first().waitFor();
    await capture(page, 'student-extra-attempt', 390);
    await context.close();
  }

  // ─── ما قرّره الخادم في القاعدة ───
  const rows = await prisma.guidanceMilestoneProgress.findMany({ where: { enrollmentId: enrollment.id }, orderBy: { position: 'asc' } });
  assert.deepEqual(rows.map((r) => r.status), ['PASSED', 'PASSED', 'CHANGES_REQUESTED']);
  assert.deepEqual([rows[2].attemptsUsed, rows[2].attemptsAllowed], [3, 4]);
  const skillRows = await prisma.guidanceSkillEvidence.count({ where: { enrollmentId: enrollment.id } });
  const expectedSkills = await prisma.guidanceMilestoneSkill.count({ where: { milestoneId: { in: [m1.id, m2.id] } } });
  assert.equal(skillRows, expectedSkills, 'one evidence row per skill of each passed milestone');
  assert.equal(await prisma.guidanceReviewAppeal.count({ where: { enrollmentId: enrollment.id, status: 'OVERTURNED' } }), 1);
  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance progress verified (start, submit, review, appeal, pass, remedial attempt) — screenshots in ${out}/`);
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
