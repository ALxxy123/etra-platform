// فحص بصري وسلوكي لأسئلة الطالب لمرشده ومستوى الخدمة (المرحلة ٤د) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-inquiries.mjs
//
// ينشئ ثلاثة طلاب بثلاث باقات (أسئلة مرتبطة بالمراحل، مراسلة مباشرة، بلا أسئلة) ومرشدهم
// ومشرفاً، ثم: الطالب يسأل عن مرحلته من صفحتها ← السؤال في طابور المرشد بمهلته ← المرشد
// يطلب معلومة فيتوقف العدّاد ويصير «الإجراء التالي» للطالب ← الطالب يجيب ← المرشد يجيب ←
// الطالب يغلق. وسؤال تجاوز مهلته يتصدّر قائمة المرشد ويراه المشرف. يحذف ما أنشأه وحده.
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
const out = 'output/guidance-inquiries';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const DAY = 86_400_000;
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
      versions: { where: { status: 'PUBLISHED' }, take: 1, include: { milestones: { orderBy: { position: 'asc' } }, levels: { orderBy: { position: 'asc' }, take: 1 } } },
    },
  });
  const pkg = await prisma.guidancePackage.findFirst({
    where: { slug: 'demo-pro', archivedAt: null },
    include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } },
  });
  const version = track?.versions[0];
  assert.ok(version && pkg?.versions[0], 'run seed-guidance-demo.mjs first');
  const milestones = version.milestones.filter((m) => m.isRequired).slice(0, 2);
  const first = milestones[0];

  // لقطة الاستحقاقات بمفتاحَي الأسئلة كما تنشرها الباقات الثلاث.
  const KEYS = ['mentor.response_business_hours', 'mentor.direct_messaging'];
  const snapshot = (hours, direct) => [
    ...pkg.versions[0].entitlements.filter((e) => !KEYS.includes(e.key)),
    ...(hours ? [{ key: KEYS[0], value: hours }] : []),
    ...(direct ? [{ key: KEYS[1], value: 1 }] : []),
  ];

  const makeUser = async (role, fullName, tag) => {
    const user = await prisma.user.create({
      data: { email: `inquiries-${tag}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const basic = await makeUser('STUDENT', `ريم طالبة الأسئلة ${run}`, 'basic');
  const pro = await makeUser('STUDENT', `سلمان مراسلة مباشرة ${run}`, 'pro');
  const bare = await makeUser('STUDENT', `نورة بلا أسئلة ${run}`, 'bare');
  const mentor = await makeUser('MENTOR', `ماجد مرشد الأسئلة ${run}`, 'mentor');
  const otherMentor = await makeUser('MENTOR', `مرشد آخر ${run}`, 'other');
  const admin = await makeUser('ADMIN', `مشرف الإرشاد ${run}`, 'admin');
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });

  const enroll = async (student, entitlementSnapshot, data) => {
    const enrollment = await prisma.guidanceEnrollment.create({
      data: {
        userId: student.id,
        trackId: track.id,
        trackVersionId: version.id,
        packageId: pkg.id,
        packageVersionId: pkg.versions[0].id,
        entitlementSnapshot,
        price: pkg.versions[0].price,
        paidAt: new Date(),
        ...data,
      },
    });
    enrollmentIds.push(enrollment.id);
    await prisma.guidanceMentorAssignment.create({
      data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص الأسئلة البصري', assignedById: admin.id },
    });
    return enrollment;
  };
  const live = { status: 'ACTIVE', startsAt: new Date(Date.now() - 3 * DAY), endsAt: new Date(Date.now() + 40 * DAY) };
  const proEnrollment = await enroll(pro, snapshot(24, true), live);
  const bareEnrollment = await enroll(bare, snapshot(0, false), live);
  const basicEnrollment = await enroll(basic, snapshot(48, false), { status: 'DIAGNOSIS' });
  // خطة يعتمدها الطالب عبر الـAPI: الخادم ينشئ حالات المراحل ويبدأ المدة.
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: basicEnrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني خدمة حجز موثوقة مرحلة بعد مرحلة ثم المشروع النهائي',
      createdById: mentor.id,
      items: { create: milestones.map((m, i) => ({ milestoneId: m.id, position: i + 1, title: m.title, estimatedHours: m.estimatedHours, isRequired: m.isRequired, targetWeek: i + 1 })) },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(basic, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });

  const studentBase = `/student/guidance/${basicEnrollment.id}`;
  const SUBJECT = 'خطأ ٤٠٩ عند الحجز المتزامن';
  const BODY = 'أحصل على ٤٠٩ في الطلب الثاني مع أن الموعد مختلف. جرّبت إعادة ترتيب الفهرس ولم يتغيّر شيء — أين أبحث؟';
  browser = await chromium.launch({ headless: true });

  // ─── الطالب: من صفحة المرحلة إلى نموذج السؤال والمرحلة مختارة ───
  await shots(basic, `${studentBase}/inquiries`, 'student-ask', async (page) => {
    await page.getByText('أسئلة مرتبطة بمراحل خطتك، ويردّ خلال ٤٨ ساعة عمل', { exact: false }).waitFor();
    await page.getByText('لا أسئلة بعد.').waitFor();
  });
  let inquiryId;
  {
    const { context, page } = await open(basic, 1440);
    await page.goto(`${origin}/student/guidance`);
    await page.getByRole('link', { name: 'أسئلتي لمرشدي' }).waitFor();
    await page.goto(`${origin}${studentBase}/milestones/${first.id}`);
    await page.getByRole('link', { name: 'اسأل مرشدك عنها' }).click();
    await page.locator('#iq-milestone').waitFor();
    assert.equal(await page.locator('#iq-milestone').inputValue(), first.id, 'the milestone the student came from is preselected');
    assert.equal(await page.locator('#iq-milestone option').count(), 2, 'only open plan milestones (and the placeholder) can be asked about');

    // رفض الخادم يُعرض بالعربية ولا يمحو ما كتبه الطالب.
    await page.locator('#iq-subject').fill('خطأ');
    await page.locator('#iq-body').fill(BODY);
    await page.getByRole('button', { name: 'أرسل السؤال' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByText('اكتب عنواناً قصيراً للسؤال').waitFor();
    assert.equal(await page.locator('#iq-body').inputValue(), BODY, 'a refused question keeps what the student wrote');
    await capture(page, 'student-ask-refused', 1440);

    await page.locator('#iq-subject').fill(SUBJECT);
    await page.getByRole('button', { name: 'أرسل السؤال' }).click();
    await page.getByText('أُرسل سؤالك لمرشدك.', { exact: false }).waitFor();
    const item = page.locator('.guidance-dashboard__tasks > li', { hasText: SUBJECT });
    await item.getByText(/يردّ مرشدك قبل /).waitFor();
    await item.getByText(first.title).waitFor();
    assert.equal(await page.locator('#iq-subject').inputValue(), '', 'the form clears after a sent question');
    await capture(page, 'student-asked', 1440);
    inquiryId = (await prisma.guidanceInquiry.findFirstOrThrow({ where: { enrollmentId: basicEnrollment.id } })).id;
    await context.close();
  }
  await shots(basic, `${studentBase}/inquiries`, 'student-asked', (page) => page.getByText(/يردّ مرشدك قبل /).waitFor(), [390, 768]);

  // ─── المرشد: السؤال في طابوره بمهلته، ثم يطلب معلومة فيتوقف العدّاد ───
  const questionStat = (page) => page.locator('.guidance-dashboard__stats > div', { hasText: 'أسئلة تنتظر ردّي' }).locator('dd');
  await shots(mentor, '/mentor/guidance', 'mentor-dashboard-question', async (page) => {
    const task = page.locator('.guidance-dashboard__tasks > li', { hasText: `أجب سؤال الطالب: ${SUBJECT}` }).first();
    await task.getByText(/مهلة الردّ: بقي \S+ ساعة عمل/).waitFor();
    await task.getByText('سؤال', { exact: true }).waitFor();
    assert.equal(await questionStat(page).innerText(), '١', 'one question waits for the mentor');
  });
  await shots(mentor, `/mentor/guidance/inquiries/${inquiryId}`, 'mentor-thread', async (page) => {
    await page.getByRole('heading', { name: SUBJECT }).waitFor();
    await page.getByText(BODY).waitFor();
    await page.locator('#iq-answer').waitFor();
  });
  {
    const { context, page } = await open(mentor, 1440);
    await page.goto(`${origin}/mentor/guidance`);
    await page.locator('.guidance-dashboard__tasks > li', { hasText: SUBJECT }).first().getByRole('link', { name: 'افتح' }).click();
    await page.getByRole('heading', { name: SUBJECT }).waitFor();
    await page.getByText(basic.fullName, { exact: false }).first().waitFor();
    await page.locator('#iq-answer').fill('أرسل لي تعريف الفهرس الفريد كما هو في الهجرة، ومخرج الاختبار الفاشل كاملاً.');
    await page.getByRole('button', { name: 'اطلب معلومة من الطالب' }).click();
    await page.getByText('طُلبت المعلومة من الطالب وتوقّف عدّاد المهلة حتى يردّ.').waitFor();
    await page.getByText('بانتظار معلومة من الطالب').waitFor();
    assert.equal(await page.locator('#iq-answer').count(), 0, 'no answer form while the question waits on the student');
    await capture(page, 'mentor-thread-info-requested', 1440);
    await context.close();
  }
  const paused = await prisma.guidanceInquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  assert.equal(paused.status, 'WAITING_STUDENT');
  assert.equal(paused.cycleStartedAt, null, 'the clock stops while the mentor waits for the student');

  // ─── الطالب: طلب المعلومة يصير إجراءه التالي، ويجيب فيُستأنف العدّاد ───
  {
    const { context, page } = await open(basic, 390);
    await page.goto(`${origin}/student/guidance`);
    const next = page.locator('.guidance-dashboard__next.is-act');
    await next.getByText('مرشدك يحتاج معلومة ليجيب سؤالك').waitFor();
    await next.getByText(`«${SUBJECT}» — مهلة الردّ متوقفة حتى تجيبه.`).waitFor();
    await capture(page, 'student-next-info', 390);
    await next.getByRole('link', { name: 'ابدأ الآن' }).click();
    await page.waitForURL(`**${studentBase}/inquiries/${inquiryId}`);
    await page.getByRole('heading', { name: 'أجب مرشدك' }).waitFor();
    await page.getByText('طلب معلومة', { exact: false }).first().waitFor();
    // الطالب يرى الاسم الأول لمرشده فقط.
    assert.equal(await page.getByText(mentor.fullName).count(), 0, 'the student sees the mentor first name only');
    await page.locator('.guidance-inquiry__messages').getByText('ماجد', { exact: true }).waitFor();
    await capture(page, 'student-thread-info', 390);
    await context.close();
  }
  await shots(basic, `${studentBase}/inquiries/${inquiryId}`, 'student-thread-info', (page) => page.getByRole('heading', { name: 'أجب مرشدك' }).waitFor(), [768]);
  {
    const { context, page } = await open(basic, 1440);
    await page.goto(`${origin}${studentBase}/inquiries/${inquiryId}`);
    await page.getByRole('heading', { name: 'أجب مرشدك' }).waitFor();
    await capture(page, 'student-thread-info', 1440);
    await page.locator('#iq-reply').fill('الفهرس: UNIQUE(doctor_id, starts_at). والاختبار يفشل عند حجزين متداخلين بمدتين مختلفتين.');
    await page.getByRole('button', { name: 'أرسل', exact: true }).click();
    await page.getByText('أُرسلت رسالتك لمرشدك.').waitFor();
    await page.getByText('بانتظار المرشد').waitFor();
    await page.getByRole('heading', { name: 'أضف متابعة' }).waitFor();
    await context.close();
  }
  const resumed = await prisma.guidanceInquiry.findUniqueOrThrow({ where: { id: inquiryId } });
  assert.equal(resumed.status, 'WAITING_MENTOR');
  assert.ok(resumed.cycleStartedAt, 'the clock resumes when the student answers');

  // ─── المرشد يجيب، والطالب يرى الإجابة ثم يغلق سؤاله ───
  {
    const { context, page } = await open(mentor, 768);
    await page.goto(`${origin}/mentor/guidance/inquiries/${inquiryId}`);
    await page.locator('#iq-answer').fill('الفهرس لا يشمل المدة: استبدله بقيد استبعاد على (الطبيب، المدى الزمني) ليُرفض التداخل لا التطابق وحده.');
    await page.getByRole('button', { name: 'أرسل الإجابة' }).click();
    await page.getByText('أُرسلت إجابتك للطالب.').waitFor();
    await page.getByText('أُجيب', { exact: true }).waitFor();
    await page.getByRole('heading', { name: 'توضيح إضافي' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'اطلب معلومة من الطالب' }).count(), 0, 'no information request after the answer');
    await capture(page, 'mentor-thread-answered', 768);
    await context.close();
  }
  await shots(basic, `${studentBase}/inquiries/${inquiryId}`, 'student-thread-answered', async (page) => {
    await page.getByText(/أُجيب — أول ردّ بعد /).waitFor();
    assert.equal(await page.locator('.guidance-inquiry__messages > li').count(), 4, 'question, information request, follow-up and answer');
  });
  {
    const { context, page } = await open(basic, 390);
    await page.goto(`${origin}${studentBase}/inquiries/${inquiryId}`);
    await page.getByRole('button', { name: 'تمّ — أغلق السؤال' }).click();
    await page.getByText('أُغلق السؤال.').waitFor();
    await page.getByText('مغلق', { exact: true }).waitFor();
    assert.equal(await page.locator('#iq-reply').count(), 0, 'a closed question takes no more messages');
    await capture(page, 'student-thread-closed', 390);
    await context.close();
  }

  // ─── مراسلة مباشرة تجاوزت مهلتها، وسؤال جديد بمهلته: الأقرب موعداً أولاً ───
  const LATE = 'كيف أرتّب مراجعة الأسبوع القادم؟';
  const FRESH = 'هل أضيف اختبار التزامن الآن؟';
  const lateId = (await call(pro, 'POST', `/guidance/enrollments/${proEnrollment.id}/inquiries`, { subject: LATE, body: 'عندي اختباران في الجامعة الأسبوع القادم وأريد ترتيب المراحل حولهما.' })).inquiryId;
  await call(basic, 'POST', `/guidance/enrollments/${basicEnrollment.id}/inquiries`, { subject: FRESH, body: 'أنهيت نقطة الحجز وأفكّر في اختبار التزامن قبل التسليم — هل هذا وقته؟', milestoneId: first.id });
  // ما يسجّله المجدول بعد أيام عمل بلا ردّ: تصعيد ثم تجاوز.
  await prisma.guidanceInquiry.update({
    where: { id: lateId },
    data: { cycleStartedAt: new Date(Date.now() - 14 * DAY), escalatedAt: new Date(Date.now() - 9 * DAY), breachedAt: new Date(Date.now() - 8 * DAY) },
  });

  await shots(
    pro,
    `/student/guidance/${proEnrollment.id}/inquiries`,
    'student-direct-overdue',
    async (page) => {
      await page.getByText('مراسلة مباشرة مع مرشدك، ويردّ خلال ٢٤ ساعة عمل', { exact: false }).waitFor();
      await page.getByText('تأخّر الردّ عن مهلته — أُبلغ المشرف ليتابع سؤالك.').waitFor();
      assert.equal(await page.locator('#iq-milestone option').first().innerText(), 'سؤال عام — بلا مرحلة');
    },
    [390, 1440],
  );
  await shots(mentor, '/mentor/guidance/inquiries', 'mentor-inquiries', async (page) => {
    const rows = page.locator('.guidance-dashboard__tasks > li');
    await rows.first().getByText(LATE).waitFor();
    await rows.first().getByText(/تجاوز المهلة بـ\S+ ساعة عمل/).waitFor();
    await rows.nth(1).getByText(FRESH).waitFor();
    await rows.nth(2).getByText(SUBJECT).waitFor();
    assert.equal(await rows.count(), 3);
  });
  await shots(mentor, '/mentor/guidance', 'mentor-dashboard-overdue', async (page) => {
    const tasks = page.locator('.guidance-dashboard__tasks').first().locator('> li');
    await tasks.first().getByText(`أجب سؤال الطالب: ${LATE}`).waitFor();
    await tasks.first().getByText(/مهلة الردّ: تجاوز المهلة/).waitFor();
    assert.equal(await questionStat(page).innerText(), '٢', 'two questions wait for the mentor');
  }, [390, 1440]);

  // ─── المشرف: كل الأسئلة بمرشدها، والتصفية بالمتأخر، والقراءة بلا ردّ ───
  await shots(admin, '/admin/guidance/inquiries', 'admin-inquiries', async (page) => {
    const rows = page.locator('.guidance-dashboard__tasks > li');
    await rows.filter({ hasText: LATE }).getByText(`المرشد: ${mentor.fullName}`, { exact: false }).waitFor();
    await rows.filter({ hasText: LATE }).getByText('تجاوز المهلة', { exact: false }).first().waitFor();
  });
  {
    const { context, page } = await open(admin, 390);
    await page.goto(`${origin}/admin/guidance/inquiries`);
    const mine = page.locator('.guidance-dashboard__tasks > li', { hasText: run });
    await mine.first().waitFor();
    assert.equal(await mine.count(), 3, 'the admin sees every question of this run');
    await page.getByLabel('ما اقترب من مهلته أو تجاوزها فقط').check();
    assert.equal(await mine.count(), 1, 'the filter keeps the late question only');
    await capture(page, 'admin-inquiries-late', 390);
    await mine.first().getByRole('link', { name: 'افتح' }).click();
    await page.getByRole('heading', { name: LATE }).waitFor();
    await page.getByText(`المرشد: ${mentor.fullName}`, { exact: false }).waitFor();
    assert.equal(await page.locator('#iq-answer').count(), 0, 'the admin reads the thread and does not answer for the mentor');
    await capture(page, 'admin-thread', 390);
    await context.close();
  }
  await shots(admin, `/admin/guidance/inquiries/${lateId}`, 'admin-thread', (page) => page.getByRole('heading', { name: LATE }).waitFor(), [1440]);

  // ─── باقة بلا أسئلة: يُقال ذلك صراحة ولا يُعرض نموذج ───
  await shots(
    bare,
    `/student/guidance/${bareEnrollment.id}/inquiries`,
    'student-not-included',
    async (page) => {
      await page.getByText('باقتك لا تشمل أسئلة للمرشد خارج الجلسات — اطرح أسئلتك في جلستك القادمة.').waitFor();
      assert.equal(await page.locator('#iq-subject').count(), 0, 'no question form outside the package');
    },
    [390],
  );

  // ─── العزل: سؤال طالب آخر، ومرشد غير معيَّن ───
  assert.equal((await raw(pro, 'GET', `/guidance/inquiries/${inquiryId}`)).status, 404, "another student's question");
  assert.equal((await raw(otherMentor, 'GET', `/guidance/mentor/inquiries/${inquiryId}`)).status, 404, 'a mentor who is not assigned');
  assert.equal((await raw(otherMentor, 'POST', `/guidance/mentor/inquiries/${lateId}/reply`, { body: 'إجابة من مرشد غير معيَّن لهذا الطالب' })).status, 404);
  assert.equal((await raw(bare, 'POST', `/guidance/enrollments/${bareEnrollment.id}/inquiries`, { subject: SUBJECT, body: BODY })).status, 409, 'a package without questions');

  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance inquiries verified (ask from a milestone, SLA clock pause and resume, answer, close, overdue for mentor and admin, package limits, isolation) — screenshots in ${out}/`);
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
