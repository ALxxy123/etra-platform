// فحص بصري وسلوكي لتنبيهات التعثّر ولوحة الإدارة (المرحلة ٤هـ) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-risk.mjs
//
// ينشئ ثلاثة طلاب عند مرشد واحد (غائب منذ تسعة أيام، مشروعه متأخر ثمانية أيام، وثالث بلا
// إشارة) ومشرفاً، ثم: المشرف يشغّل الفحص ← تنبيهان بسببهما ودليلهما ← لوحة الإدارة تعرض السعة
// وما يحتاج قراراً ← المرشد يراهما في طابوره، يؤجّل متابعة أحدهما ويغلق الآخر موثّقاً ←
// الطالب تصله خطوة مساعدة بلا تسمية ← إعادة الفحص لا تفتح شيئاً. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-risk';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WIDTHS = [390, 768, 1440];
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

async function raw(user, method, path, body) {
  return fetch(`${api}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${sign(user)}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function call(user, method, path, body) {
  const response = await raw(user, method, path, body);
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

/** لقطة صفحة ثابتة على المقاسات المطلوبة بعد ظهور ما يثبت تحميلها. */
async function shots(user, path, name, ready, widths = WIDTHS) {
  for (const width of widths) {
    const { context, page } = await open(user, width);
    await page.goto(`${origin}${path}`);
    await ready(page);
    await capture(page, name, width);
    await context.close();
  }
}

try {
  assert.equal((await (await fetch(`${api}/api/guidance-availability`)).json()).data.available, true, 'run the API with GUIDANCE_PREVIEW=true');
  const track = await prisma.guidanceTrack.findFirst({
    where: { slug: 'demo-backend-web', deletedAt: null },
    include: {
      versions: { where: { status: 'PUBLISHED' }, take: 1, include: { milestones: { orderBy: { position: 'asc' } }, levels: { orderBy: { position: 'asc' }, take: 1 }, rubrics: { take: 1 } } },
    },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0] && version.rubrics[0], 'run seed-guidance-demo.mjs first');
  const milestones = version.milestones.filter((m) => m.isRequired).slice(0, 2);

  const makeUser = async (role, fullName, tag) => {
    const user = await prisma.user.create({
      data: { email: `risk-${tag}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const idle = await makeUser('STUDENT', `غادة غائبة منذ أسبوع ${run}`, 'idle');
  const late = await makeUser('STUDENT', `فهد مشروعه متأخر ${run}`, 'late');
  const calm = await makeUser('STUDENT', `ليان بلا إشارة ${run}`, 'calm');
  const mentor = await makeUser('MENTOR', `ماجد مرشد المتابعة ${run}`, 'mentor');
  const otherMentor = await makeUser('MENTOR', `مرشد آخر ${run}`, 'other');
  const admin = await makeUser('ADMIN', `مشرف الإرشاد ${run}`, 'admin');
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
      data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص التعثّر البصري', assignedById: admin.id },
    });
    return enrollment;
  };
  const live = (startedDaysAgo) => ({ status: 'ACTIVE', startsAt: new Date(Date.now() - startedDaysAgo * DAY), endsAt: new Date(Date.now() + 40 * DAY) });
  await enroll(calm, live(1));
  // مشروع مرّ موعده بثمانية أيام والخطوة على الطالب.
  const lateEnrollment = await enroll(late, live(2));
  await prisma.guidanceProject.create({
    data: {
      enrollmentId: lateEnrollment.id,
      title: 'خدمة حجز عيادة',
      brief: 'خدمة حجز تمنع التداخل وتوثّق قراراتها',
      deliverables: 'مستودع واختبارات وملف قرارات',
      rubricId: version.rubrics[0].id,
      evidenceTypes: ['GIT_COMMIT'],
      status: 'BUILDING',
      dueAt: new Date(Date.now() - 8 * DAY - HOUR),
      assignedById: mentor.id,
    },
  });
  // خطة معتمدة عبر الـAPI (الخادم ينشئ حالات المراحل)، ثم تسعة أيام بلا أي نشاط.
  const idleEnrollment = await enroll(idle, { status: 'DIAGNOSIS' });
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: idleEnrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني خدمة حجز موثوقة مرحلة بعد مرحلة ثم المشروع النهائي',
      createdById: mentor.id,
      items: { create: milestones.map((m, i) => ({ milestoneId: m.id, position: i + 1, title: m.title, estimatedHours: m.estimatedHours, isRequired: m.isRequired, targetWeek: i + 1 })) },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(idle, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });
  await prisma.guidanceEnrollment.update({ where: { id: idleEnrollment.id }, data: { startsAt: new Date(Date.now() - 9 * DAY - HOUR) } });

  const flagsOf = (enrollmentId) => prisma.guidanceRiskFlag.findMany({ where: { enrollmentId }, orderBy: { createdAt: 'asc' } });
  const item = (page, student) => page.locator('.guidance-risk__list > li', { hasText: student.fullName });
  browser = await chromium.launch({ headless: true });

  // ─── المشرف يشغّل الفحص: تنبيهان بسببهما ودليلهما ومالك إجرائهما ───
  {
    const { context, page } = await open(admin, 1440);
    await page.goto(`${origin}/admin/guidance/risk`);
    await page.getByRole('button', { name: 'افحص الآن' }).click();
    await page.getByText(/اكتمل الفحص — اشتراكات نشطة: \S+ · تنبيهات جديدة: ٢ · ارتفعت درجتها: ٠\./).waitFor();
    await item(page, late).getByText('تأخّر تسليم المشروع النهائي ٨ أيام عن موعده').waitFor();
    await item(page, late).getByText('يحتاج تدخّلاً').waitFor();
    await item(page, idle).getByText('لا نشاط من الطالب منذ ٩ أيام').waitFor();
    await item(page, idle).getByText('يحتاج انتباهاً').waitFor();
    await item(page, idle).getByText(`مالك الإجراء: ${mentor.fullName}`, { exact: false }).waitFor();
    assert.equal(await item(page, calm).count(), 0, 'a student with no signal has no flag');
    // ما يحتاج تدخّلاً يتقدّم ما يحتاج انتباهاً.
    const names = await page.locator('.guidance-risk__list > li strong').allInnerTexts();
    assert.ok(names.indexOf(late.fullName) < names.indexOf(idle.fullName), 'the flag that needs intervention comes first');
    await capture(page, 'admin-risk-scanned', 1440);
    await page.getByLabel('ما يحتاج تدخّلاً أو حان موعد متابعته فقط').check();
    assert.equal(await item(page, idle).count(), 0, 'the filter hides flags that only need attention');
    await item(page, late).waitFor();
    await context.close();
  }
  assert.deepEqual((await flagsOf(lateEnrollment.id)).map((f) => [f.type, f.severity]), [['PROJECT_LATE', 'HIGH']]);
  assert.deepEqual((await flagsOf(idleEnrollment.id)).map((f) => [f.type, f.severity]), [['INACTIVITY', 'ATTENTION']]);
  await shots(admin, '/admin/guidance/risk', 'admin-risk', (page) => item(page, idle).getByText('أيام بلا نشاط').waitFor(), [390, 768]);

  // ─── لوحة الإدارة: السعة وما يحتاج قراراً والتعثّر ومستوى الخدمة ───
  await shots(admin, '/admin/guidance/overview', 'admin-overview', async (page) => {
    await page.getByRole('heading', { name: 'يحتاج قراراً الآن' }).waitFor();
    await page.locator('.guidance-dashboard__tasks > li', { hasText: 'طالب يحتاج تدخّلاً' }).waitFor();
    const row = page.locator('.guidance-admin__table tr', { hasText: mentor.fullName });
    await row.getByText('٣ من ٥').waitFor();
    await row.getByText('له سعة').waitFor();
    assert.equal(await row.locator('td[data-label="تعثّر"]').innerText(), '٢', "the mentor's open flags");
    await page.locator('.guidance-admin__table tr', { hasText: track.title }).first().waitFor();
    await page.getByText('غير مقاس — لا إجابات في المدة').waitFor();
    await page.getByText('غير محدّدة — حدّد تكلفة ساعة الجلسة في إعدادات الإرشاد.').waitFor();
  });
  {
    const { context, page } = await open(admin, 1440);
    await page.goto(`${origin}/admin/guidance/overview`);
    await page.locator('.guidance-dashboard__tasks > li', { hasText: 'طالب يحتاج تدخّلاً' }).getByRole('link', { name: 'افتح' }).click();
    await page.getByRole('heading', { name: 'تعثّر الإرشاد' }).waitFor();
    await context.close();
  }

  // ─── المرشد: التنبيهان في طابوره، ثم صفحة المتابعة ───
  await shots(
    mentor,
    '/mentor/guidance',
    'mentor-dashboard-risk',
    async (page) => {
      const tasks = page.locator('.guidance-dashboard__tasks').first().locator('> li');
      await tasks.first().getByText('تابِع الطالب: تأخّر تسليم المشروع النهائي ٨ أيام عن موعده').waitFor();
      await tasks.first().getByText('متابعة', { exact: true }).waitFor();
      await tasks.nth(1).getByText('تابِع الطالب: لا نشاط من الطالب منذ ٩ أيام').waitFor();
      const stat = page.locator('.guidance-dashboard__stats > div', { hasText: 'طلاب يحتاجون متابعة' }).locator('dd');
      assert.equal(await stat.innerText(), '٢', 'two students need follow-up');
    },
    [390, 1440],
  );
  await shots(mentor, '/mentor/guidance/risk', 'mentor-risk', async (page) => {
    await page.getByRole('heading', { name: 'مفتوحة (٢)' }).waitFor();
    await item(page, late).getByText('الموعد المتفق عليه').waitFor();
    assert.equal(await page.getByText('مالك الإجراء').count(), 0, 'the owner line is for the admin view');
  });
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance`);
    await page.locator('.guidance-dashboard__tasks > li', { hasText: late.fullName }).getByRole('link', { name: 'افتح' }).click();
    await page.getByRole('heading', { name: 'طلاب يحتاجون متابعة' }).waitFor();

    // تأجيل المتابعة: رفض الخادم بالعربية لا يمحو ما كُتب.
    await item(page, idle).getByRole('button', { name: 'أجّل المتابعة' }).click();
    const followDay = new Date(Date.now() + 3 * HOUR + 4 * DAY).toISOString().slice(0, 10);
    await page.locator('#risk-followup-day').fill(followDay);
    await page.locator('#risk-followup-note').fill('تم');
    await page.getByRole('button', { name: 'احفظ موعد المتابعة' }).click();
    await page.getByRole('alert').waitFor();
    await page.locator('.guidance-risk__form').getByText('اكتب ما تمّ حتى الآن').waitFor();
    assert.equal(await page.locator('#risk-followup-day').inputValue(), followDay, 'a refused follow-up keeps the chosen day');
    await capture(page, 'mentor-risk-followup-refused', 1440);
    const NOTE = 'راسلتها واتفقنا أن تبدأ المرحلة الأولى نهاية الأسبوع.';
    await page.locator('#risk-followup-note').fill(NOTE);
    await page.getByRole('button', { name: 'احفظ موعد المتابعة' }).click();
    await page.getByText('أُجّلت المتابعة وسُجّل ما تمّ.').waitFor();
    await item(page, idle).getByText(NOTE, { exact: false }).waitFor();
    assert.equal(await page.locator('#risk-followup-day').count(), 0, 'the form closes after saving');
    await context.close();
  }
  {
    const { context, page } = await open(mentor, 390);
    await page.goto(`${origin}/mentor/guidance/risk`);
    await item(page, late).getByRole('button', { name: 'وثّق التدخّل وأغلق' }).click();
    await page.locator('#risk-intervention').selectOption('PLAN_ADJUSTMENT');
    const RESOLUTION = 'اتفقنا على تقليص النطاق إلى الحجز والإلغاء فقط، وموعد جديد بعد أسبوع.';
    await page.locator('#risk-note').fill(RESOLUTION);
    await capture(page, 'mentor-risk-resolve-form', 390);
    await page.getByRole('button', { name: 'أغلق التنبيه' }).click();
    await page.getByText('أُغلق التنبيه ووُثّق التدخّل.').waitFor();
    await page.getByRole('heading', { name: 'مفتوحة (١)' }).waitFor();
    await page.getByRole('heading', { name: 'أُغلقت مؤخراً' }).waitFor();
    const closed = item(page, late);
    await closed.getByText(`تعديل واقعي للخطة: ${RESOLUTION}`, { exact: false }).waitFor();
    await closed.getByText(mentor.fullName, { exact: false }).waitFor();
    assert.equal(await closed.getByRole('button').count(), 0, 'a resolved flag takes no more actions');
    await capture(page, 'mentor-risk-resolved', 390);
    await context.close();
  }
  await shots(mentor, '/mentor/guidance/risk', 'mentor-risk-resolved', (page) => page.getByRole('heading', { name: 'أُغلقت مؤخراً' }).waitFor(), [1440]);
  const [resolved] = await flagsOf(lateEnrollment.id);
  assert.equal(resolved.status, 'RESOLVED');
  assert.equal(resolved.resolvedById, mentor.id);

  // ─── الطالبة: خطوة مساعدة بلا تسمية ولا درجة ───
  {
    const { context, page } = await open(idle, 390);
    await page.goto(`${origin}/student/notifications`);
    await page.getByText('خطوتك التالية بانتظارك').first().waitFor();
    const text = await page.locator('main').innerText();
    assert.doesNotMatch(text, /تعثّر|يحتاج انتباهاً|يحتاج تدخّلاً/, 'the student never sees risk labels');
    await capture(page, 'student-nudge', 390);
    await page.goto(`${origin}/student/guidance`);
    await page.locator('.guidance-dashboard__next').waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(), /تعثّر|يحتاج انتباهاً|يحتاج تدخّلاً/);
    await context.close();
  }

  // ─── إعادة الفحص لا تفتح شيئاً، والمشرف يرى المغلق بمن أغلقه، والعزل ───
  const rescan = await call(admin, 'POST', '/guidance/admin/risk-flags/scan');
  assert.deepEqual({ opened: rescan.opened, escalated: rescan.escalated }, { opened: 0, escalated: 0 }, 'a resolved or open event is not flagged again');
  assert.equal((await flagsOf(lateEnrollment.id)).length, 1);
  await shots(admin, '/admin/guidance/risk', 'admin-risk-after', async (page) => {
    await page.getByRole('heading', { name: 'أُغلقت مؤخراً' }).waitFor();
    await item(page, late).getByText('تعديل واقعي للخطة', { exact: false }).waitFor();
  }, [390, 1440]);
  {
    const { context, page } = await open(otherMentor, 390);
    await page.goto(`${origin}/mentor/guidance/risk`);
    await page.getByText('لا طالب من طلابك يحتاج متابعة الآن.').waitFor();
    await capture(page, 'mentor-risk-empty', 390);
    await context.close();
  }
  const [openFlag] = await flagsOf(idleEnrollment.id);
  assert.equal((await raw(otherMentor, 'POST', `/guidance/mentor/risk-flags/${openFlag.id}/resolve`, { intervention: 'REMINDER', note: 'إغلاق من مرشد غير معيَّن لهذا الطالب' })).status, 404);
  assert.equal((await raw(idle, 'GET', '/guidance/mentor/risk-flags')).status, 403, 'no student route to risk flags');
  assert.equal((await raw(mentor, 'POST', '/guidance/admin/risk-flags/scan')).status, 403);

  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance risk flags verified (scan, evidence and owner, admin overview, mentor queue, follow-up, documented resolution, student nudge, no duplicates, isolation) — screenshots in ${out}/`);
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
