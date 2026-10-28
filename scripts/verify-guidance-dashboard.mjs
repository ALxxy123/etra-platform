// فحص بصري وسلوكي للوحة الطالب وطابور المرشد (المرحلة ٤ج) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-dashboard.mjs
//
// ينشئ ثلاثة طلاب في حالات مختلفة (مرحلة متاحة، بانتظار حجز التشخيص، منتهية المدة) ومرشدهم،
// ومرشداً بلا طلاب، ثم: كل طالب يرى إجراءه التالي ويصل به إلى صفحته ← بعد تسليم المرحلة
// يصير الطالب «بانتظار» ويظهر التسليم في طابور المرشد وجلسة اليوم في لوحته. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-dashboard';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const DAY = 86_400_000;
const userIds = [];
const enrollmentIds = [];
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
      versions: { where: { status: 'PUBLISHED' }, take: 1, include: { milestones: { orderBy: { position: 'asc' } }, levels: { orderBy: { position: 'asc' }, take: 1 } } },
    },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0], 'run seed-guidance-demo.mjs first');
  const milestones = version.milestones.filter((m) => m.isRequired).slice(0, 3);

  const makeUser = async (role, fullName, tag) => {
    const user = await prisma.user.create({
      data: { email: `dashboard-${tag}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const active = await makeUser('STUDENT', `لمى طالبة اللوحة ${run}`, 'active');
  const waiting = await makeUser('STUDENT', `هند بانتظار التشخيص ${run}`, 'diagnosis');
  const expired = await makeUser('STUDENT', `جود منتهية المدة ${run}`, 'expired');
  const mentor = await makeUser('MENTOR', `ماجد مرشد اللوحة ${run}`, 'mentor');
  const idleMentor = await makeUser('MENTOR', `مرشد بلا طلاب ${run}`, 'idle');
  const admin = await makeUser('ADMIN', `مالك المسار ${run}`, 'admin');
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });

  const enroll = async (student, data) => {
    const enrollment = await prisma.guidanceEnrollment.create({
      data: {
        userId: student.id,
        trackId: track.id,
        trackVersionId: version.id,
        packageId: pkg.id,
        packageVersionId: pkg.versions[0].id,
        entitlementSnapshot: pkg.versions[0].entitlements,
        price: pkg.versions[0].price,
        paidAt: new Date(),
        ...data,
      },
    });
    enrollmentIds.push(enrollment.id);
    await prisma.guidanceMentorAssignment.create({
      data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص اللوحة البصري', assignedById: admin.id },
    });
    return enrollment;
  };
  const diagnosisEnrollment = await enroll(waiting, { status: 'DIAGNOSIS' });
  const expiredEnrollment = await enroll(expired, { status: 'EXPIRED', startsAt: new Date(Date.now() - 60 * DAY), endsAt: new Date(Date.now() - 4 * DAY) });
  const activeEnrollment = await enroll(active, { status: 'DIAGNOSIS' });
  // خطة مقترحة يعتمدها الطالب عبر الـAPI: الخادم ينشئ حالات المراحل ويبدأ المدة.
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: activeEnrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني خدمة حجز موثوقة مرحلة بعد مرحلة ثم المشروع النهائي',
      createdById: mentor.id,
      items: { create: milestones.map((m, i) => ({ milestoneId: m.id, position: i + 1, title: m.title, estimatedHours: m.estimatedHours, isRequired: m.isRequired, targetWeek: i + 1 })) },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(active, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });

  const first = milestones[0];
  browser = await chromium.launch({ headless: true });

  // ─── طالبة بمرحلة متاحة: الإجراء التالي يصلها بصفحة المرحلة ───
  for (const width of [390, 768]) {
    const { context, page } = await open(active, width);
    await page.goto(`${origin}/student/guidance`);
    await page.locator('.guidance-dashboard__next.is-act').waitFor();
    await capture(page, 'student-act', width);
    await context.close();
  }
  {
    const { context, page } = await open(active, 1440);
    await page.goto(`${origin}/student/guidance`);
    const next = page.locator('.guidance-dashboard__next.is-act');
    await next.waitFor();
    await next.getByText(`ابدأ «${first.title}»`).waitFor();
    await page.getByText(/بقي \S+ يوماً من مدة باقتك\./).waitFor();
    await page.getByText(/٠ من ٣ · الآن:/).waitFor();
    await capture(page, 'student-act', 1440);
    await next.getByRole('link', { name: 'ابدأ الآن' }).click();
    await page.getByRole('heading', { name: first.title }).waitFor();
    await page.getByRole('button', { name: 'ابدأ المرحلة' }).waitFor();
    await context.close();
  }

  // ─── بانتظار حجز التشخيص، ومنتهية المدة ───
  {
    const { context, page } = await open(waiting, 390);
    await page.goto(`${origin}/student/guidance`);
    const next = page.locator('.guidance-dashboard__next.is-act');
    await next.getByText('احجز جلسة التشخيص').waitFor();
    await page.getByText(/لم تبدأ مدة باقتك/).first().waitFor();
    await capture(page, 'student-diagnosis', 390);
    await next.getByRole('link', { name: 'ابدأ الآن' }).click();
    await page.waitForURL(`**/student/guidance/${diagnosisEnrollment.id}`);
    await context.close();
  }
  {
    const { context, page } = await open(expired, 768);
    await page.goto(`${origin}/student/guidance`);
    const next = page.locator('.guidance-dashboard__next.is-done');
    await next.getByText('انتهت مدة باقتك', { exact: true }).waitFor();
    await page.getByText('انتهت مدة باقتك.', { exact: true }).waitFor();
    await capture(page, 'student-expired', 768);
    await next.getByRole('link', { name: 'افتح تقريري' }).click();
    await page.getByRole('heading', { name: 'شروط التخرج' }).waitFor();
    await context.close();
  }

  // ─── الطالبة تسلّم المرحلة، ولها جلسة اليوم: تصير «بانتظار»، ويمتلئ طابور المرشد ───
  const base = `/guidance/enrollments/${activeEnrollment.id}/milestones/${first.id}`;
  await call(active, 'POST', `${base}/start`, {});
  await call(active, 'POST', `${base}/submissions`, { evidence: [{ type: 'GIT_COMMIT', url: 'https://github.com/lama/booking', commitSha: '3fa91c0be77' }] });
  const balance = await prisma.guidanceEntitlementBalance.create({ data: { enrollmentId: activeEnrollment.id, key: 'mentor.sessions.total', granted: 4, reserved: 1 } });
  const reserve = await prisma.guidanceCreditLedger.create({
    data: { enrollmentId: activeEnrollment.id, balanceId: balance.id, key: 'mentor.sessions.total', type: 'RESERVE', quantity: 1, idempotencyKey: `verify-dashboard:${run}:reserve`, reason: 'visual check' },
  });
  const startAt = new Date(Date.now() + 2 * 60_000);
  const slot = await prisma.guidanceMentorSlot.create({
    data: { mentorId: mentorProfile.id, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), minutes: 30, meetingUrl: 'https://meet.test/today', createdById: mentor.id },
  });
  await prisma.guidanceSession.create({
    data: { enrollmentId: activeEnrollment.id, mentorId: mentorProfile.id, slotId: slot.id, purpose: 'FOLLOW_UP', status: 'BOOKED', startAt: slot.startAt, endAt: slot.endAt, agenda: 'متابعة المرحلة الأولى', reservationId: reserve.id },
  });
  {
    const { context, page } = await open(active, 390);
    await page.goto(`${origin}/student/guidance`);
    const next = page.locator('.guidance-dashboard__next.is-wait');
    await next.getByText(`«${first.title}» عند مرشدك`).waitFor();
    await page.getByText('جلستك القادمة').waitFor();
    assert.equal(await page.getByRole('link', { name: 'ابدأ الآن' }).count(), 0, 'waiting on the mentor is not presented as a student action');
    await capture(page, 'student-wait', 390);
    await context.close();
  }

  for (const width of [390, 768, 1440]) {
    const { context, page } = await open(mentor, width);
    await page.goto(`${origin}/mentor/guidance`);
    await page.getByRole('heading', { name: 'طابور الإجراءات' }).waitFor();
    const task = page.locator('.guidance-dashboard__tasks > li', { hasText: active.fullName }).first();
    await task.getByText(`راجِع مرحلة: ${first.title}`).waitFor();
    await task.getByText(/منذ أقل من ساعة/).waitFor();
    // طابوره لطلابه القائمين: بانتظار التشخيص بلا إجراء عليه، والمنتهية بلا شروط مكتملة خارج الطابور.
    assert.equal(await page.locator('.guidance-dashboard__tasks').first().locator('> li').count(), 1, 'only the pending review is in the queue');
    assert.equal(await page.locator('.guidance-dashboard__stats dd').nth(0).innerText(), '٣', 'three live students');
    // بالعنوان لا بالموضع: اللوحة تكبر ببطاقات جديدة.
    assert.equal(await page.locator('.guidance-dashboard__stats > div', { hasText: 'جلسات اليوم' }).locator('dd').innerText(), '١', 'one session today');
    await capture(page, 'mentor-dashboard', width);
    if (width === 1440) {
      await task.getByRole('link', { name: 'افتح' }).click();
      await page.getByRole('heading', { name: 'مراجعة تسليم' }).waitFor();
    }
    await context.close();
  }
  {
    const { context, page } = await open(idleMentor, 390);
    await page.goto(`${origin}/mentor/guidance`);
    await page.getByText('لا شيء ينتظرك الآن.').waitFor();
    await page.getByText('لا جلسات محجوزة اليوم.').waitFor();
    await capture(page, 'mentor-dashboard-empty', 390);
    await context.close();
  }

  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  void expiredEnrollment;
  console.log(`✔ guidance dashboards verified (student next action in three states, mentor queue and today's sessions) — screenshots in ${out}/`);
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/FAILED.png`, fullPage: true }).catch(() => {});
  throw error;
} finally {
  await browser?.close();
  for (const id of enrollmentIds) await removeGuidanceEnrollment(prisma, id, { userIds, dbUrl });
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
