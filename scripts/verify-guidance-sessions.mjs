// فحص بصري وسلوكي لجلسات الباقة (المرحلة ٢ب) على API **حقيقي** وقاعدة التطوير المحلية.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-sessions.mjs
//
// ينشئ طالباً ومرشداً واشتراكاً «في التشخيص» برصيد جلستين باسم فريد، ثم: المرشد
// يفتح مواعيد ← الطالب يحجز التشخيص وينقله لموعد آخر ← المرشد يسجّل الملخّص بعد
// الموعد ← الطالب يرى الملخّص والرصيد ← الأدمن يرى الجلسة. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-sessions';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const userIds = [];
let enrollment;
let mentorProfile;
let browser;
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
  page.on('pageerror', (error) => errors.push(`${user.role} ${width}: ${error.message}`));
  page.on('dialog', (dialog) => dialog.accept(dialog.type() === 'prompt' ? 'ظرف طارئ في الفحص' : undefined));
  return { context, page };
}

async function capture(page, name, width) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 1, `${name} ${width}: horizontal overflow ${overflow}px`);
  await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
}

/** ينقل الجلسة وموعدها لما قبل نصف ساعة — ليُسجَّل الملخّص. */
async function moveToPast(sessionId) {
  const session = await prisma.guidanceSession.findUniqueOrThrow({ where: { id: sessionId }, include: { slot: true } });
  const startAt = new Date(Date.now() - 30 * 60_000);
  const endAt = new Date(startAt.getTime() + session.slot.minutes * 60_000);
  await prisma.guidanceMentorSlot.update({ where: { id: session.slotId }, data: { startAt, endAt } });
  await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt, endAt } });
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
    where: { slug: 'demo-basic', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  assert.ok(track?.versions[0] && pkg?.versions[0], 'run seed-guidance-demo.mjs first');

  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({
      data: { email: `sessions-${role.toLowerCase()}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `نورة طالبة الجلسات ${run}`);
  const mentor = await makeUser('MENTOR', `خالد مرشد الجلسات ${run}`);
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
  const balance = await prisma.guidanceEntitlementBalance.create({
    data: { enrollmentId: enrollment.id, key: 'mentor.sessions.total', granted: 2 },
  });
  await prisma.guidanceCreditLedger.create({
    data: { enrollmentId: enrollment.id, balanceId: balance.id, key: 'mentor.sessions.total', type: 'GRANT', quantity: 2, idempotencyKey: `verify-sessions:${run}:grant`, reason: 'visual check' },
  });
  await prisma.guidanceMentorAssignment.create({
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص الجلسات البصري', assignedById: admin.id },
  });

  browser = await chromium.launch({ headless: true });
  const day = new Date(Date.now() + 3 * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);

  // ─── المرشد يفتح مواعيده ───
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/sessions`);
    await page.getByRole('heading', { name: 'جلسات الإرشاد' }).waitFor();
    await page.getByLabel('التاريخ').fill(day);
    await page.getByLabel('الأوقات بتوقيت الرياض').fill('18:00، 19:00، 20:00');
    await page.getByLabel('رابط الاجتماع').fill('https://meet.test/sessions-check');
    await page.getByRole('button', { name: 'افتح المواعيد' }).click();
    await page.getByText(/فُتحت/).waitFor();
    await page.getByText('متاح').first().waitFor();
    await context.close();
  }

  // ─── الطالب يحجز التشخيص ثم ينقله ───
  {
    const { context, page } = await open(student, 1440);
    await page.goto(`${origin}/student/guidance`);
    await page.getByRole('link', { name: 'جلساتي مع المرشد' }).click();
    await page.getByRole('heading', { name: 'احجز جلسة التشخيص' }).waitFor();
    await capture(page, 'student-book', 1440);
    await page.locator('.guidance-session__slot input').first().check();
    await page.getByLabel('ما الذي تريد مناقشته؟').fill('أريد مراجعة تقريري وتحديد التحدي الأساسي للمسار');
    await page.getByRole('button', { name: 'احجز الجلسة' }).click();
    await page.getByRole('heading', { name: 'جلسة التشخيص المحجوزة' }).waitFor();
    await page.getByText('https://meet.test/sessions-check').waitFor();
    await page.getByRole('button', { name: 'نقل لموعد آخر' }).click();
    await page.locator('.guidance-session__slot input').nth(1).check();
    await page.getByRole('button', { name: 'انقل الجلسة' }).click();
    await page.getByText('نُقلت جلستك للموعد الجديد.').waitFor();
    const session = await prisma.guidanceSession.findFirstOrThrow({ where: { enrollmentId: enrollment.id, status: 'BOOKED' } });
    assert.equal(session.rescheduleCount, 1);
    await capture(page, 'student-booked', 1440);
    await context.close();
  }
  for (const width of [768, 390]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}`);
    await page.getByRole('heading', { name: 'جلسة التشخيص المحجوزة' }).waitFor();
    await capture(page, 'student-booked', width);
    await context.close();
  }

  // ─── المرشد يسجّل الملخّص بعد الموعد ───
  const booked = await prisma.guidanceSession.findFirstOrThrow({ where: { enrollmentId: enrollment.id, status: 'BOOKED' } });
  await moveToPast(booked.id);
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance/sessions`);
    await page.getByRole('button', { name: 'التفاصيل' }).first().click();
    await page.getByText('ما يريد مناقشته:').waitFor();
    await page.getByLabel('الملخّص (يراه الطالب)').fill('راجعنا التقرير واتفقنا على التحدي الأساسي: واجهة REST لإدارة المهام');
    await page.getByLabel('الخطوة التالية (يراها الطالب)').fill('ابدأ التحدي الأساسي وسلّم أول نسخة خلال أسبوع');
    await page.getByLabel('ملاحظات داخلية (لا يراها الطالب)').fill('يحتاج دعماً في الاختبارات — داخلي للفحص');
    await page.getByRole('button', { name: 'حفظ النتيجة' }).click();
    await page.getByText('سُجّل الملخّص ووصل للطالب.').waitFor();
    await capture(page, 'mentor-outcome', 1440);
    await context.close();
  }
  for (const width of [768, 390]) {
    const { context, page } = await open(mentor, width);
    await page.goto(`${origin}/mentor/guidance/sessions`);
    await page.getByText('اكتملت').first().waitFor();
    await capture(page, 'mentor-slots', width);
    await context.close();
  }

  // ─── الطالب يرى الملخّص والرصيد، ولا يرى الداخلي ───
  for (const width of [1440, 390]) {
    const { context, page } = await open(student, width);
    await page.goto(`${origin}/student/guidance/${enrollment.id}`);
    await page.getByRole('heading', { name: 'جلساتي السابقة' }).waitFor();
    await page.getByText('ابدأ التحدي الأساسي وسلّم أول نسخة خلال أسبوع', { exact: false }).waitFor();
    await page.getByRole('heading', { name: 'احجز جلسة متابعة' }).waitFor();
    assert.equal(await page.getByText('داخلي للفحص', { exact: false }).count(), 0, 'internal notes leaked to the student');
    await page.getByText('١ من ٢').waitFor();
    await capture(page, 'student-history', width);
    await context.close();
  }

  // ─── الأدمن يتابع ───
  for (const width of [1440, 390]) {
    const { context, page } = await open(admin, width);
    await page.goto(`${origin}/admin/guidance/sessions`);
    await page.getByRole('heading', { name: 'جلسات الإرشاد' }).waitFor();
    await page.getByText(student.fullName).first().waitFor();
    await capture(page, 'admin-sessions', width);
    await context.close();
  }

  const finalBalance = await prisma.guidanceEntitlementBalance.findUniqueOrThrow({ where: { id: balance.id } });
  assert.deepEqual([finalBalance.granted, finalBalance.reserved, finalBalance.consumed], [2, 0, 1]);
  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance sessions verified (book, reschedule, outcome, privacy, balance) — screenshots in ${out}/`);
} finally {
  await browser?.close();
  // يُحذف ما أنشأه هذا التشغيل وحده.
  if (enrollment) {
    const sessions = await prisma.guidanceSession.findMany({ where: { enrollmentId: enrollment.id }, select: { id: true } });
    await prisma.guidanceSession.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: enrollment.id, reservationId: { not: null } } });
    await prisma.guidanceCreditLedger.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceEntitlementBalance.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceMentorAssignment.deleteMany({ where: { enrollmentId: enrollment.id } });
    await prisma.guidanceAudit.deleteMany({ where: { entityId: { in: [enrollment.id, ...sessions.map((s) => s.id)] } } });
    await prisma.guidanceEnrollment.deleteMany({ where: { id: enrollment.id } });
  }
  if (mentorProfile) {
    const slots = await prisma.guidanceMentorSlot.findMany({ where: { mentorId: mentorProfile.id }, select: { id: true } });
    await prisma.guidanceAudit.deleteMany({ where: { entityId: { in: slots.map((s) => s.id) } } });
    await prisma.guidanceMentorSlot.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentorTrack.deleteMany({ where: { mentorId: mentorProfile.id } });
    await prisma.guidanceMentor.deleteMany({ where: { id: mentorProfile.id } });
  }
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
