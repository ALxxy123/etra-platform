// Phase 2a browser checks against a real LOCAL API. Requires the demo catalog and
// packages, a GUIDANCE_PREVIEW API on 4615, and the exported web app on 4199.
// Creates uniquely named test users/enrollment, then removes only its fixtures.
// DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const origin = process.env.WEB_TEST_URL ?? 'http://127.0.0.1:4199';
const api = process.env.GUIDANCE_API ?? 'http://127.0.0.1:4615';
const dbUrl = process.env.DATABASE_URL;
for (const value of [origin, api, dbUrl]) {
  assert.ok(value && ['localhost', '127.0.0.1'].includes(new URL(value).hostname), 'local resources only');
}
const secret = /^JWT_ACCESS_SECRET="?([^"\r\n]+)"?/m.exec(readFileSync('apps/api/.env', 'utf8'))?.[1];
assert.ok(secret, 'local JWT_ACCESS_SECRET required');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });
const out = 'output/guidance-mentoring';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const userIds = [];
let enrollment;
let secondEnrollment;
let browser;
const errors = [];
const serverErrors = [];
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function sign(user) {
  const now = Math.floor(Date.now() / 1000);
  const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, sessionVersion: user.sessionVersion ?? 0, email: user.email, role: user.role, fullName: user.fullName, iat: now, exp: now + 1800 })}`;
  return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`;
}
async function request(user, path, method = 'GET', body) {
  const response = await fetch(`${api}/api${path}`, {
    method, headers: { authorization: `Bearer ${sign(user)}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = response.status === 204 ? null : await response.json();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(payload)}`);
  return payload?.data ?? payload;
}
async function open(user, width) {
  const token = sign(user);
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA' });
  await context.addInitScript(([t, u]) => {
    sessionStorage.setItem('etra-auth', '1');
    sessionStorage.setItem('etra-access-token', t);
    sessionStorage.setItem('etra-user', JSON.stringify(u));
    localStorage.setItem('etra-role', u.role.toLowerCase());
  }, [token, { id: user.id, email: user.email, role: user.role, fullName: user.fullName }]);
  await context.route('**/api/**', async (route) => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, headers: { ...incoming.headers(), authorization: `Bearer ${token}` }, maxRedirects: 0 });
    if (response.status() >= 500) serverErrors.push(`${incoming.method()} ${url.pathname}: ${response.status()}`);
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  return { context, page };
}
async function capture(page, name, width) {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 1, `${name} ${width}: horizontal overflow ${overflow}`);
  await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
}
try {
  assert.equal((await (await fetch(`${api}/api/guidance-availability`)).json()).data.available, true);
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null } });
  assert.ok(admin, 'local admin required');
  const track = await prisma.guidanceTrack.findFirst({ where: { slug: 'demo-backend-web', deletedAt: null }, include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } } });
  const pkg = await prisma.guidancePackage.findFirst({ where: { archivedAt: null }, include: { versions: { where: { status: 'PUBLISHED' }, take: 1 } } });
  assert.ok(track?.versions[0] && pkg?.versions[0], 'published demo track/package required');
  const makeUser = async (role, fullName) => {
    const user = await prisma.user.create({ data: { email: `mentoring-${role.toLowerCase()}-${userIds.length}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() } });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `طالب المطابقة ${run}`);
  const mentor = await makeUser('MENTOR', `سالم مرشد الفحص ${run}`);
  const otherMentor = await makeUser('MENTOR', `فهد مرشد البديل ${run}`);
  const secondStudent = await makeUser('STUDENT', `طالب الانتقال ${run}`);
  const version = track.versions[0];
  const attempt = await prisma.guidanceAssessmentAttempt.create({ data: { userId: student.id, status: 'COMPLETED', stage: 'SKILLS', rulesVersion: 'v1', goal: 'تطوير مهارات الخادم', background: 'BEGINNER', weeklyHours: 8, trackVersionId: version.id, completedAt: new Date() } });
  const result = await prisma.guidanceAssessmentResult.create({ data: { attemptId: attempt.id, userId: student.id, trackVersionId: version.id, rulesVersion: 'v1', skills: [], brief: { track: { title: track.title, slug: track.slug, version: version.version }, recommendedLevel: { key: 'foundation', title: 'الأساسيات' }, overallConfidence: 'LOW', measuredCount: 1, totalSkills: 2, strengths: ['التحليل'], gaps: [{ name: 'تصميم API', estimatedLevel: 1, targetLevel: 3 }], unmeasured: ['اختبار الأنظمة'], duration: { hours: 32, weeklyHours: 8, minWeeks: 4, maxWeeks: 6 }, sampleOutputs: [], requirements: [] } } });
  enrollment = await prisma.guidanceEnrollment.create({ data: { userId: student.id, trackId: track.id, trackVersionId: version.id, packageId: pkg.id, packageVersionId: pkg.versions[0].id, status: 'PENDING_MATCH', entitlementSnapshot: pkg.versions[0].entitlements, price: pkg.versions[0].price, paidAt: new Date(), assessmentResultId: result.id } });
  secondEnrollment = await prisma.guidanceEnrollment.create({ data: { userId: secondStudent.id, trackId: track.id, trackVersionId: version.id, packageId: pkg.id, packageVersionId: pkg.versions[0].id, status: 'PENDING_MATCH', entitlementSnapshot: pkg.versions[0].entitlements, price: pkg.versions[0].price, paidAt: new Date() } });
  browser = await chromium.launch({ headless: true });
  // Onboard through the UI, then assign from the matching screen.
  {
    const { context, page } = await open(admin, 1440);
    await page.goto(`${origin}/admin/guidance/mentors`);
    await page.getByRole('heading', { name: 'مرشدو الإرشاد' }).waitFor();
    await page.getByRole('button', { name: 'ضمّ مرشد', exact: true }).click();
    await page.getByLabel('ابحث عن حساب مرشد').fill(mentor.email);
    await page.getByRole('button', { name: 'بحث', exact: true }).click();
    await page.getByLabel('الحساب', { exact: true }).selectOption(mentor.id);
    await page.getByLabel('البرمجة').check();
    await page.getByLabel(track.title, { exact: true }).check();
    await page.getByLabel('أقصى عدد طلاب قائمين (١–٦٠)').fill('3');
    await page.getByRole('button', { name: 'حفظ الملف' }).click();
    await page.getByRole('heading', { name: mentor.fullName, exact: true }).waitFor();
    const mentorCard = page.locator('.guidance-editor__section', { has: page.getByRole('heading', { name: mentor.fullName, exact: true }) });
    await mentorCard.getByRole('button', { name: 'تعديل الملف' }).click();
    await page.getByLabel('نبذة المرشد').fill('مرشد متخصص في بناء الخوادم واختبارها');
    await page.getByLabel('أقصى عدد طلاب قائمين (١–٦٠)').fill('4');
    await page.getByRole('button', { name: 'حفظ الملف' }).click();
    await page.getByText('مرشد متخصص في بناء الخوادم واختبارها', { exact: true }).waitFor();
    await capture(page, 'admin-mentors', 1440);
    await page.goto(`${origin}/admin/guidance/matching?enrollmentId=${enrollment.id}`);
    await page.getByText('تقريره المجاني:', { exact: false }).waitFor();
    await page.getByLabel('سبب اعتماد التعيين').fill('خبرته في المسار وسعته تسمح بمتابعة الطالب');
    const candidate = page.locator('.guidance-editor__nested', { hasText: mentor.fullName });
    await candidate.getByRole('button', { name: 'اعتماد التعيين', exact: true }).click();
    await page.getByText('حُفظ التعيين', { exact: false }).waitFor();
    await context.close();
  }
  const first = await prisma.guidanceMentor.findUniqueOrThrow({ where: { userId: mentor.id } });
  assert.equal(first.maxActive, 4, 'profile edit persisted');
  assert.equal(first.bio, 'مرشد متخصص في بناء الخوادم واختبارها');
  const assigned = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
  assert.equal(assigned.status, 'DIAGNOSIS');
  assert.equal(assigned.startsAt, null, 'assignment must not start duration');
  const replacement = await request(admin, '/guidance/admin/mentors', 'POST', { userId: otherMentor.id, families: [track.family], trackIds: [track.id], maxActive: 3 });
  for (const width of [1440, 768, 390]) {
    for (const [user, path, name, ready] of [
      [admin, '/admin/guidance/mentors', 'admin-mentors', mentor.fullName],
      [admin, `/admin/guidance/matching?enrollmentId=${enrollment.id}`, 'admin-matching', 'تقريره المجاني:'],
      [mentor, '/mentor/guidance/students', 'mentor-students', student.fullName],
      [student, '/student/guidance', 'student-guidance', 'سالم'],
    ]) {
      const { context, page } = await open(user, width);
      await page.goto(`${origin}${path}`);
      await page.getByText(ready, { exact: false }).first().waitFor();
      if (path === '/admin/guidance/mentors') {
        await page.locator('.guidance-editor__section', { has: page.getByRole('heading', { name: mentor.fullName, exact: true }) }).getByRole('button', { name: 'تعديل الملف' }).click();
        await page.getByLabel('حالة الاستقبال').waitFor();
        await capture(page, 'admin-mentor-editor', width);
        await page.getByRole('button', { name: 'إغلاق', exact: true }).click();
      }
      if (user.role === 'STUDENT') assert.ok(!(await page.locator('main').innerText()).includes(mentor.fullName), 'only first name shown to student');
      await capture(page, name, width);
      await context.close();
    }
  }
  // A second assignment through the UI must use the observed current mentor.
  {
    const { context, page } = await open(admin, 1440);
    await page.goto(`${origin}/admin/guidance/matching?enrollmentId=${enrollment.id}`);
    await page.getByLabel('سبب تغيير المرشد').fill('تغيير المرشد لتناسب خبرته مع متابعة الطالب');
    const candidate = page.locator('.guidance-editor__nested', { hasText: otherMentor.fullName });
    await candidate.getByRole('button', { name: 'اعتماد تغيير المرشد', exact: true }).click();
    await page.getByText('حُفظ التعيين', { exact: false }).waitFor();
    await context.close();
  }
  assert.equal((await request(mentor, '/guidance/mentor/students')).length, 0, 'old mentor loses access');
  assert.ok((await request(otherMentor, '/guidance/mentor/students')).some((row) => row.enrollmentId === enrollment.id && row.brief), 'new mentor sees report');
  const active = await prisma.guidanceMentorAssignment.findMany({ where: { enrollmentId: enrollment.id, status: 'ACTIVE' } });
  assert.equal(active.length, 1);
  assert.equal(active[0].mentorId, replacement.id);
  assert.notEqual(active[0].mentorId, first.id);
  // Delayed mutation for A must not clear B's detail after SPA history navigation.
  {
    const { context, page } = await open(admin, 1440);
    let release;
    let responseStarted;
    const started = new Promise((resolve) => { responseStarted = resolve; });
    const delayed = new Promise((resolve) => { release = resolve; });
    await page.route(`**/api/guidance/admin/enrollments/${enrollment.id}/assign`, async (route) => {
      const incoming = route.request();
      const response = await route.fetch({ url: `${api}/api/guidance/admin/enrollments/${enrollment.id}/assign`, headers: { ...incoming.headers(), authorization: `Bearer ${sign(admin)}` } });
      responseStarted();
      await delayed;
      await route.fulfill({ response });
    });
    await page.goto(`${origin}/admin/guidance/matching?enrollmentId=${enrollment.id}`);
    await page.getByLabel('سبب تغيير المرشد').fill('إعادة التعيين بعد مراجعة توفر المرشد');
    await page.locator('.guidance-editor__nested', { hasText: mentor.fullName }).getByRole('button', { name: 'اعتماد تغيير المرشد', exact: true }).click();
    await started;
    await page.evaluate((id) => {
      history.pushState({}, '', `/admin/guidance/matching?enrollmentId=${id}`);
      dispatchEvent(new PopStateEvent('popstate'));
    }, secondEnrollment.id);
    const selected = page.getByRole('heading', { name: `${secondStudent.fullName} — ${track.title}`, exact: true });
    await selected.waitFor();
    const mutationResponse = page.waitForResponse((response) => response.url().endsWith(`/enrollments/${enrollment.id}/assign`) && response.request().method() === 'POST');
    release();
    await mutationResponse;
    // Wait for the state update resulting from the deferred response.
    await page.waitForTimeout(350);
    assert.equal(await selected.count(), 1, 'A completion must preserve selected B detail');
    // Removing the selection while a GET is pending must return to a usable queue.
    await page.evaluate((id) => {
      history.pushState({}, '', `/admin/guidance/matching?enrollmentId=${id}`);
      dispatchEvent(new PopStateEvent('popstate'));
    }, enrollment.id);
    await page.getByLabel('سبب تغيير المرشد').waitFor();
    let releaseDetail;
    let detailStarted;
    const detailStart = new Promise((resolve) => { detailStarted = resolve; });
    const heldDetail = new Promise((resolve) => { releaseDetail = resolve; });
    await page.route(`**/api/guidance/admin/enrollments/${secondEnrollment.id}/matches`, async (route) => {
      const response = await route.fetch({ url: `${api}/api/guidance/admin/enrollments/${secondEnrollment.id}/matches`, headers: { ...route.request().headers(), authorization: `Bearer ${sign(admin)}` } });
      detailStarted();
      await heldDetail;
      await route.fulfill({ response });
    });
    await page.evaluate((id) => {
      history.pushState({}, '', `/admin/guidance/matching?enrollmentId=${id}`);
      dispatchEvent(new PopStateEvent('popstate'));
    }, secondEnrollment.id);
    await detailStart;
    await page.evaluate(() => {
      history.pushState({}, '', '/admin/guidance/matching');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    const detailResponse = page.waitForResponse((response) => response.url().endsWith(`/enrollments/${secondEnrollment.id}/matches`));
    releaseDetail();
    await detailResponse;
    await page.waitForTimeout(350);
    assert.equal(await page.getByText('جارٍ تحميل أو حفظ المطابقة…', { exact: true }).count(), 0, 'unselecting pending detail must release queue busy state');
    assert.ok(await page.getByRole('button', { name: 'التقرير والترشيحات', exact: true }).first().isEnabled(), 'queue remains actionable after unselect');
    assert.equal(await page.locator('#assignment-reason').count(), 0, 'unselected detail is closed');
    await context.close();
  }
  assert.deepEqual(errors, [], 'browser exceptions');
  assert.deepEqual(serverErrors, [], 'API 5xx');
  await writeFile(`${out}/results.json`, JSON.stringify({ success: true, widths: [390, 768, 1440], errors, serverErrors, onboarding: true, assignment: true, reassignment: true, durationNotStarted: true }, null, 2));
  console.log('Mentoring UI: onboarding, editing, assignment, reassignment, ownership, selection race and 390/768/1440 passed.');
} catch (error) {
  await writeFile(`${out}/results.json`, JSON.stringify({ success: false, error: String(error), errors, serverErrors }, null, 2));
  throw error;
} finally {
  await browser?.close();
  // Delete only records belonging to this run; never reset the development DB.
  const enrollmentIds = [enrollment?.id, secondEnrollment?.id].filter(Boolean);
  await prisma.guidanceMentorAssignment.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
  await prisma.guidanceEnrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  const mentors = await prisma.guidanceMentor.findMany({ where: { userId: { in: userIds } }, select: { id: true } });
  const mentorIds = mentors.map((m) => m.id);
  await prisma.guidanceAudit.deleteMany({ where: { entityId: { in: [...mentorIds, ...enrollmentIds] } } });
  await prisma.guidanceMentorTrack.deleteMany({ where: { mentorId: { in: mentorIds } } });
  await prisma.guidanceMentor.deleteMany({ where: { id: { in: mentorIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.guidanceAssessmentAttempt.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
