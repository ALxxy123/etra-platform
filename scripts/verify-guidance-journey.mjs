// فحص بصري وسلوكي للتحدي الأساسي واعتماد الخطة (المرحلة ٢ج) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-journey.mjs
//
// ينشئ طالباً ومرشداً واشتراكاً «في التشخيص» بجلسة تشخيص مكتملة، ثم: الطالب يسلّم
// التحدي الأساسي ← المرشد يقيّمه ويبني الخطة ويقترحها ← الطالب يراها ويعتمدها فتبدأ
// المدة. يحذف ما أنشأه وحده.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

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
const out = 'output/guidance-journey';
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
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null }, orderBy: { createdAt: 'asc' } });
  assert.ok(admin, 'local admin required');
  const track = await prisma.guidanceTrack.findFirst({
    where: { slug: 'demo-backend-web', deletedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  assert.ok(track?.versions[0] && pkg?.versions[0], 'run seed-guidance-demo.mjs first');

  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({
      data: { email: `journey-${role.toLowerCase()}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `ريم طالبة الرحلة ${run}`);
  const mentor = await makeUser('MENTOR', `عمر مرشد الرحلة ${run}`);
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });
  enrollment = await prisma.guidanceEnrollment.create({
    data: {
      userId: student.id,
      trackId: track.id,
      trackVersionId: track.versions[0].id,
      packageId: pkg.id,
      packageVersionId: pkg.versions[0].id,
      status: 'DIAGNOSIS',
      entitlementSnapshot: pkg.versions[0].entitlements,
      price: pkg.versions[0].price,
      paidAt: new Date(),
    },
  });
  await prisma.guidanceMentorAssignment.create({
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص الرحلة البصري', assignedById: admin.id },
  });
  // جلسة تشخيص مكتملة برصيدها، كما تتركها المرحلة ٢ب.
  const balance = await prisma.guidanceEntitlementBalance.create({
    data: { enrollmentId: enrollment.id, key: 'mentor.sessions.total', granted: 4, consumed: 1 },
  });
  const reserve = await prisma.guidanceCreditLedger.create({
    data: { enrollmentId: enrollment.id, balanceId: balance.id, key: 'mentor.sessions.total', type: 'RESERVE', quantity: 1, idempotencyKey: `verify-journey:${run}:reserve`, reason: 'visual check' },
  });
  await prisma.guidanceCreditLedger.create({
    data: { enrollmentId: enrollment.id, balanceId: balance.id, key: 'mentor.sessions.total', type: 'CONSUME', quantity: 1, reservationId: reserve.id, idempotencyKey: `verify-journey:${run}:consume`, reason: 'visual check' },
  });
  const past = new Date(Date.now() - 2 * 86_400_000);
  const slot = await prisma.guidanceMentorSlot.create({
    data: { mentorId: mentorProfile.id, startAt: past, endAt: new Date(past.getTime() + 30 * 60_000), minutes: 30, meetingUrl: 'https://meet.test/journey', createdById: mentor.id },
  });
  await prisma.guidanceSession.create({
    data: {
      enrollmentId: enrollment.id,
      mentorId: mentorProfile.id,
      slotId: slot.id,
      purpose: 'DIAGNOSIS',
      status: 'COMPLETED',
      startAt: slot.startAt,
      endAt: slot.endAt,
      agenda: 'جلسة التشخيص لمراجعة التقرير',
      reservationId: reserve.id,
      summary: 'راجعنا التقرير واتفقنا على التحدي الأساسي',
      nextSteps: 'سلّم التحدي الأساسي',
      outcomeAt: slot.endAt,
      outcomeById: mentor.id,
    },
  });

  browser = await chromium.launch({ headless: true });

  // ─── الطالب يسلّم التحدي الأساسي ───
  {
    const { context, page } = await open(student, 1440);
    await page.goto(`${origin}/student/guidance`);
    await page.getByRole('link', { name: 'خطتي والتحدي الأساسي' }).click();
    await page.getByRole('heading', { name: /التحدي الأساسي/ }).first().waitFor();
    assert.equal(await page.getByText('التحدي الأساسي: التحدي الأساسي').count(), 0, 'duplicated baseline heading');
    await capture(page, 'student-baseline', 1440);
    await page.getByLabel('الرابط (https)').fill('http://github.com/reem/booking');
    await page.getByLabel('معرّف commit').fill('9f2c1ab7d4e');
    await page.getByRole('button', { name: 'سلّم التحدي' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('الرابط (https)').fill('https://github.com/reem/booking');
    await page.getByRole('button', { name: 'سلّم التحدي' }).click();
    await page.getByText(/سُلّم التحدي الأساسي/).waitFor();
    await page.getByText('بانتظار مراجعة المرشد.').waitFor();
    await context.close();
  }

  // ─── المرشد يقيّم ويبني الخطة ويقترحها ───
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/students`);
    await page.getByRole('link', { name: 'التحدي الأساسي والخطة' }).first().click();
    await page.getByRole('heading', { name: 'رحلة الطالب' }).waitFor();
    // البيانات تُحمَّل بعد العنوان: انتظر الحقول قبل تعبئتها.
    await page.locator('select[id^="crit-"]').first().waitFor();
    const feedback = 'بنيت المسار واختباره بوضوح؛ نبدأ من أساسيات التحقق والأخطاء';
    await page.getByLabel('ملاحظتك للطالب').fill(feedback);
    // حفظ ناقص يُرفض ويُبقي ما كتبه المرشد (لا يُعاد تحميل النموذج على الفشل).
    await page.locator('select[id^="crit-"]').first().selectOption('3');
    await page.getByRole('button', { name: 'احفظ التقييم' }).click();
    await page.getByText('قيّم كل معايير الـRubric').waitFor();
    assert.equal(await page.getByLabel('ملاحظتك للطالب').inputValue(), feedback, 'review form lost after a failed save');
    for (const select of await page.locator('select[id^="crit-"]').all()) await select.selectOption('3');
    await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)').fill('سريع التعلّم — داخلي للفحص');
    await page.getByRole('button', { name: 'احفظ التقييم' }).click();
    await page.getByText(/حُفظ التقييم/).waitFor();
    await page.getByRole('button', { name: 'ابدأ الخطة' }).click();
    await page.getByText(/بدأت مسودة الخطة/).waitFor();
    await page.getByLabel('ملخّص الخطة للطالب').fill('نبني API حجز موثوقاً ثم نحميه بالاختبارات، بمخرج قابل للتقييم في كل مرحلة');
    await page.locator('input[id^="pw-"]').first().fill('1');
    await page.getByRole('button', { name: 'حفظ المسودة' }).click();
    await page.getByText('حُفظت المسودة.').waitFor();
    await capture(page, 'mentor-plan-editor', 1440);
    await page.getByRole('button', { name: 'اقترحها على الطالب' }).click();
    await page.getByText(/اقتُرحت الخطة/).waitFor();
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 390);
    await page.goto(`${origin}/mentor/guidance/students/${enrollment.id}`);
    await page.getByText('بانتظار اعتماد الطالب').waitFor();
    await capture(page, 'mentor-journey', 390);
    await context.close();
  }

  // ─── الطالب يرى الخطة المقترحة ثم يعتمدها ───
  for (const width of [768, 390]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/plan`);
    await page.getByRole('heading', { name: /خطتك المقترحة/ }).waitFor();
    assert.equal(await page.getByText('داخلي للفحص', { exact: false }).count(), 0, 'internal notes leaked to the student');
    await page.getByText(/لم تبدأ مدة باقتك/).waitFor();
    await capture(page, 'student-proposed', width);
    await context.close();
  }
  {
    const { context, page } = await open(student, 1440);
    await page.goto(`${origin}/student/guidance/${enrollment.id}/plan`);
    await page.getByRole('button', { name: 'اعتمد الخطة' }).click();
    await page.getByText(/اعتمدت خطتك وبدأت مدة باقتك/).waitFor();
    await page.getByRole('heading', { name: /خطتي المعتمدة/ }).waitFor();
    await page.getByText(/بدأت مدة باقتك/).first().waitFor();
    await capture(page, 'student-approved', 1440);
    await context.close();
  }

  const after = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
  assert.equal(after.status, 'ACTIVE');
  assert.ok(after.startsAt && after.endsAt, 'duration starts on approval');
  assert.equal(after.endsAt.getTime() - after.startsAt.getTime(), pkg.versions[0].durationWeeks * 7 * 86_400_000);
  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance journey verified (baseline, review, plan, approval, duration start) — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  if (enrollment) {
    // الخطة المعتمدة مجمّدة بالمُشغّل: تُعاد مسودة قبل حذفها، واحدة واحدة.
    for (const plan of await prisma.guidancePlan.findMany({ where: { enrollmentId: enrollment.id } })) {
      await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'DRAFT' } });
      await prisma.guidancePlanItem.deleteMany({ where: { planId: plan.id } });
      await prisma.guidancePlan.delete({ where: { id: plan.id } });
    }
    const submissions = await prisma.guidanceSubmission.findMany({ where: { enrollmentId: enrollment.id }, select: { id: true } });
    await prisma.guidanceReview.deleteMany({ where: { submissionId: { in: submissions.map((s) => s.id) } } });
    await prisma.guidanceSubmission.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceSession.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: enrollment.id, reservationId: { not: null } } });
    await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceEntitlementBalance.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceMentorAssignment.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceAudit.deleteMany({ where: { OR: [{ entityId: enrollment.id }, { actorId: { in: userIds } }] } });
    await prisma.guidanceEnrollment.deleteMany({ where: { id: enrollment.id } });
  }
  if (mentorProfile) {
    await prisma.guidanceMentorSlot.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentorTrack.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentor.deleteMany({ where: { id: mentorProfile.id } });
  }
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
