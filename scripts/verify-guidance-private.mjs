// Disposable local QA only. Actual exported web + compiled API + PostgreSQL; no provider calls.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { uploadEvidenceThroughUi } from './guidance-evidence-browser-checks.mjs';
import { verifyNetworkRuntimeThroughUi } from './guidance-network-runtime-browser-checks.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Client } = require('pg');
const origin = 'http://127.0.0.1:4618';
const db = 'postgresql://etra@127.0.0.1:55434/etra_guidance_private_qa?sslmode=disable';
const secret = 'local-guidance-private-qa-secret-2026';
const out = resolve(root, 'output/guidance-private/browser');
const run = randomUUID().slice(0, 8);
const DAY = 86_400_000;
let png;
const env = { ...process.env, NODE_ENV: 'development', PORT: '4618', DATABASE_URL: db, MIGRATE_DATABASE_URL: db,
  DATABASE_URL_INTERNAL: '', LEGACY_DATABASE_URL: '', SHADOW_DATABASE_URL: '', JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret, REDIS_ENABLED: 'false', PAYMENT_GATEWAY: 'mock', GUIDANCE_PREVIEW: 'false',
  TABBY_ENABLED: 'false', TABBY_MODE: 'sandbox', WEB_ORIGIN: origin, API_PUBLIC_URL: origin + '/api',
  R2_ENDPOINT: '', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', R2_BUCKET_NAME: '',
  SNDR_API_KEY: '', RESEND_API_KEY: '', MAIL_WEBHOOK_URL: '', PASSWORD_RESET_DELIVERY_URL: '',
  MESSAGE_CHANNEL_PROVIDER: 'none', LIFECYCLE_MODE: 'off', SENTRY_DSN: '', OPENROUTER_API_KEY: '',
  WEB_DIST: resolve(root, 'apps/web/out'), GUIDANCE_LAB_PILOT_USER_IDS: '' };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = user => {
  const iat = Math.floor(Date.now() / 1000);
  const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: user.role, fullName: user.fullName, sessionVersion: user.sessionVersion, iat, exp: iat + 3600 })}`;
  return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`;
};
const result = { run, environment: 'loopback PostgreSQL18 + actual built web/API', fixtures: 'Synthetic local users/content; no curriculum approval; no actual payment/provider or email', checks: [], captures: [], pageErrors: [], serverErrors: [] };
const check = message => { result.checks.push(message); console.log('PASS', message); };
let server, browser, lastPage;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db }) });
await mkdir(out, { recursive: true });
async function api(user, method, path, body, expected = method === 'POST' ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${token(user)}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text).data : undefined;
}
async function upload(user, versionId, name, visibility = 'LEARNER', milestoneKey) {
  const data = new FormData(); data.set('file', new Blob([png], { type: 'image/png' }), name); data.set('visibility', visibility);
  if (milestoneKey) data.set('milestoneKey', milestoneKey);
  const response = await fetch(`${origin}/api/guidance/content-versions/${versionId}/assets`, { method: 'POST', headers: { authorization: `Bearer ${token(user)}` }, body: data });
  const body = await response.text(); assert.equal(response.status, 201, body); return JSON.parse(body).data;
}
async function user(role, name) {
  return prisma.user.create({ data: { email: `private-${run}-${role.toLowerCase()}-${randomUUID().slice(0, 4)}@etra.test`, fullName: name, role, status: 'ACTIVE', emailVerifiedAt: new Date() } });
}
async function open(user, path, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  await context.addInitScript(({ t, u }) => {
    sessionStorage.setItem('etra-auth', '1'); sessionStorage.setItem('etra-access-token', t); sessionStorage.setItem('etra-user', JSON.stringify(u)); localStorage.setItem('etra-role', u.role.toLowerCase());
  }, { t: token(user), u: { id: user.id, email: user.email, role: user.role, fullName: user.fullName } });
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    try {
      const response = await route.fetch({ url: `${origin}${url.pathname}${url.search}`, headers: { ...request.headers(), authorization: `Bearer ${token(user)}` }, maxRedirects: 0 });
      if (response.status() >= 500) result.serverErrors.push(`${request.method()} ${url.pathname}: ${response.status()}`);
      await route.fulfill({ response });
    } catch (error) {
      // A background poll still in flight when its screen's context closes is not a product failure.
      if (!/context disposed|Target .*closed|has been closed/i.test(String(error?.message ?? error))) throw error;
    }
  });
  const page = await context.newPage(); lastPage = page;
  page.on('pageerror', error => result.pageErrors.push(error.message));
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  return { context, page };
}
async function capture(page, name) {
  await page.waitForLoadState('networkidle');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: horizontal overflow`);
  await writeFile(`${out}/${name}.txt`, await page.locator('body').innerText());
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); result.captures.push(name);
}
const localDate = millis => new Date(millis + 3 * 3_600_000).toISOString().slice(0, 16);

async function domainThroughUi(admin) {
  const screen = await open(admin, '/admin/guidance');
  await screen.page.getByRole('tab', { name: 'المجالات', exact: true }).click();
  await screen.page.getByLabel('اسم المجال', { exact: true }).fill(`مجال مخصص ${run}`);
  await screen.page.getByLabel('المعرّف الإنجليزي', { exact: true }).fill(`qa-domain-${run}`);
  await screen.page.getByLabel('الوصف', { exact: true }).fill('مجال اصطناعي محلي لا يعتمد على قائمة تخصصات ثابتة');
  const saved = screen.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/guidance/admin/domains');
  await screen.page.getByRole('button', { name: 'حفظ المجال', exact: true }).click();
  const response = await saved; assert.equal(response.status(), 201); const domain = (await response.json()).data;
  await screen.page.getByText(`qa-domain-${run}`, { exact: true }).waitFor();
  await capture(screen.page, 'admin-domain-created-1440'); await screen.context.close();
  return domain;
}
async function track(admin, suffix, domainId, throughUi = false) {
  const skillIds = [];
  for (const skill of ['a', 'b']) skillIds.push((await api(admin, 'POST', '/guidance/admin/skills', { slug: `qa-${run}-${suffix}-${skill}`, name: `مهارة تجربة ${run} ${suffix} ${skill}` })).id);
  let created;
  if (throughUi) {
    const screen = await open(admin, '/admin/guidance');
    await screen.page.getByRole('button', { name: 'مسار جديد +', exact: true }).click();
    await screen.page.getByLabel('عنوان المسار', { exact: true }).fill(`مسار تجربة خاصة ${run} ${suffix}`);
    await screen.page.getByLabel('المعرّف (إنجليزي)', { exact: true }).fill(`qa-private-${run}-${suffix}`);
    await screen.page.getByLabel('المجال', { exact: true }).selectOption(domainId);
    await screen.page.getByLabel('نوع التدريب واللابات', { exact: true }).selectOption('PROGRAMMING');
    const saved = screen.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/guidance/admin/tracks');
    await screen.page.getByRole('button', { name: 'إنشاء المسار وفتح مسودته', exact: true }).click();
    const response = await saved; assert.equal(response.status(), 201); created = (await response.json()).data;
    await screen.page.getByRole('heading', { name: 'الإصدار 1', exact: true }).waitFor(); await screen.context.close();
  } else created = await api(admin, 'POST', '/guidance/admin/tracks', { slug: `qa-private-${run}-${suffix}`, title: `مسار تجربة خاصة ${run} ${suffix}`, family: 'PROGRAMMING', domainId });
  const trackId = created.track.id, versionId = created.versionId;
  await api(admin, 'PUT', `/guidance/admin/versions/${versionId}/content`, {
    requirements: ['ملفات اختبار محلية اصطناعية وليست منهجًا معتمدًا'], levels: [{ key: 'L1', title: 'الأساسيات' }],
    skills: skillIds.map(skillId => ({ skillId, levelKey: 'L1', targetLevel: 3 })),
    rubrics: [{ key: 'r', title: 'معيار اختبار ربط', passingScore: 70, criteria: [{ title: 'إثبات مستقل', weight: 100, isCritical: true }] }],
    milestones: [{ key: 'm1', levelKey: 'L1', title: `مرحلة اختبار ${run}`, problem: 'إثبات حماية الملفات والتقدم', expectedOutput: 'دليل مستقل قابل للمراجعة', acceptanceCriteria: 'تحقق المتطلبات الحرجة', estimatedHours: 2, concept: 'محتوى تجربة محلية', demo: 'مثال اختبار الربط', practice: 'تطبيق اصطناعي', evidenceTypes: ['FILE'], rubricKey: 'r', skillIds,
      challenges: [{ key: 'baseline', title: 'تحدي التشخيص التجريبي', prompt: 'اشرح دليل عملك', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }] }],
  });
  return { trackId, versionId };
}
async function publish(admin, versionId) {
  for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) await api(admin, 'POST', `/guidance/admin/versions/${versionId}/transition`, { action }, 200);
}
async function mentorThroughUi(admin, mentor, main) {
  // Cold navigation must style the shared picker without ever visiting grants.
  await prisma.user.update({ where: { id: mentor.id }, data: { avatarUrl: `data:image/png;base64,${png.toString('base64')}` } });
  for (const width of [390, 768, 1440]) {
    const cold = await open(admin, '/admin/guidance/mentors', width);
    await cold.page.getByRole('button', { name: 'ضمّ مرشد', exact: true }).click();
    const picker = cold.page.locator('.account-picker');
    await picker.getByRole('searchbox').fill(mentor.email);
    await cold.page.waitForFunction(() => document.querySelectorAll('.account-picker [role="radio"]').length === 1);
    const candidate = picker.getByRole('radio').filter({ hasText: mentor.email });
    await candidate.waitFor();
    const image = candidate.locator('img');
    await image.waitFor();
    const imageBox = await image.boundingBox();
    assert.ok(imageBox && imageBox.width <= 40 && imageBox.height <= 40, `cold mentor avatar must stay40px at${width}`);
    assert.equal(await candidate.evaluate(element => getComputedStyle(element).display), 'grid');
    assert.equal(await picker.locator('.account-picker__list').evaluate(element => getComputedStyle(element).overflowY), 'auto');
    assert.ok(await cold.page.getByRole('button', { name: 'حفظ الملف', exact: true }).isDisabled());
    await candidate.focus();
    await cold.page.keyboard.press('Home');
    await cold.page.waitForFunction(() => document.querySelector('.account-picker [role="radio"]')?.getAttribute('aria-checked') === 'true');
    assert.equal(await candidate.getAttribute('aria-checked'), 'true');
    await picker.getByRole('searchbox').fill(`no-match-${run}`);
    await picker.getByText('لا حساب يطابق هذا البحث', { exact: true }).waitFor();
    await picker.getByRole('status').filter({ hasText: mentor.fullName }).waitFor();
    await picker.getByRole('searchbox').fill(mentor.email);
    await candidate.waitFor();
    const trackSearch = cold.page.getByLabel('تصفية المسارات', { exact: true });
    if (await trackSearch.count()) {
      await trackSearch.fill(`missing-track-${run}`);
      await cold.page.getByText('لا يوجد مسار يطابق البحث.', { exact: true }).waitFor();
      await trackSearch.fill(`مسار تجربة خاصة ${run} a`);
    }
    await cold.page.getByLabel(`مسار تجربة خاصة ${run} a`, { exact: true }).check();
    assert.ok(await cold.page.getByRole('button', { name: 'حفظ الملف', exact: true }).isEnabled());
    assert.equal(await cold.page.locator('.guidance-mentor-form__tracks').evaluate(element => getComputedStyle(element).overflowY), 'auto');
    await capture(cold.page, `cold-mentor-picker-${width}`);
    await cold.page.locator('.guidance-mentor-form').screenshot({ path: `${out}/mentor-form-${width}.png` });
    result.captures.push(`mentor-form-${width}`);
    await cold.page.reload({ waitUntil: 'networkidle' });
    await cold.page.getByRole('button', { name: 'ضمّ مرشد', exact: true }).click();
    assert.equal(await cold.page.locator('.account-picker').evaluate(element => getComputedStyle(element).display), 'grid');
    await cold.context.close();
  }
  check('Cold mentor navigation/reload stays styled at390/768/1440, large avatars remain40px, keyboard selection and no-result filtering preserve the chosen account');
  const screen = await open(admin, '/admin/guidance/mentors');
  await screen.page.getByRole('button', { name: 'ضمّ مرشد', exact: true }).click();
  // Mentor accounts are listed at once; filtering only narrows the ready list.
  const mentorPicker = screen.page.locator('.account-picker');
  await mentorPicker.getByRole('radio').first().waitFor();
  await mentorPicker.getByRole('searchbox').fill(mentor.email);
  await mentorPicker.getByRole('radio').filter({ hasText: mentor.email }).click();
  await mentorPicker.getByRole('status').filter({ hasText: mentor.fullName }).waitFor();
  await capture(screen.page, 'admin-mentor-picker-1440');
  await screen.page.getByLabel(`مسار تجربة خاصة ${run} a`, { exact: true }).check();
  await screen.page.getByLabel(`سعة مسار تجربة خاصة ${run} a`, { exact: true }).fill('5');
  await screen.page.getByLabel('أقصى عدد طلاب قائمين (١–٦٠)', { exact: true }).fill('10');
  await screen.page.getByLabel('وثّقت أهلية المرشد وتوفره', { exact: true }).check();
  await screen.page.getByLabel('العربية', { exact: true }).check();
  await screen.page.getByLabel('الأساسيات', { exact: true }).check();
  await screen.page.getByLabel('الدقائق المتاحة أسبوعياً للإرشاد', { exact: true }).fill('600');
  await screen.page.getByLabel('التوفر مؤكد حتى (بتوقيت الرياض)', { exact: true }).fill(new Date(Date.now() + 40 * DAY).toISOString().slice(0, 10));
  await screen.page.getByLabel('أساس التحقق من الأهلية والتوفر', { exact: true }).fill('إقرار QA محلي مصطنع لتخصص ولغة وتوفر حساب مخصص للاختبار');
  await screen.page.getByRole('button', { name: 'حفظ الملف', exact: true }).click();
  await screen.page.getByRole('heading', { name: 'ضمّ مرشد للإرشاد', exact: true }).waitFor({ state: 'detached' });
  await capture(screen.page, 'admin-mentor-assigned-1440'); await screen.context.close();
  const profile = await prisma.guidanceMentor.findUniqueOrThrow({ where: { userId: mentor.id }, include: { tracks: true } });
  assert.equal(profile.tracks.some(track => track.trackId === main.trackId), true);
  return profile;
}
async function authorAndPublishThroughUi(admin, mentor, main) {
  const author = await open(mentor, `/mentor/guidance/content/versions/${main.versionId}`);
  await author.page.locator('#requirements').fill(`محتوى أعده المرشد من الواجهة ${run}\nحاسوب وأدوات اختبار محلية`);
  await author.page.getByRole('link', { name: 'صفحة المسار', exact: true }).click();
  const unsaved = author.page.getByRole('dialog', { name: 'تعديلات غير محفوظة', exact: true });
  await unsaved.waitFor();
  await unsaved.getByRole('button', { name: 'إلغاء والبقاء', exact: true }).click();
  assert.equal(await author.page.locator('#requirements').inputValue(), `محتوى أعده المرشد من الواجهة ${run}\nحاسوب وأدوات اختبار محلية`);
  assert.ok(author.page.url().endsWith(`/versions/${main.versionId}`));
  check('Unsaved curriculum navigation opened the ETRA dialog and cancelling retained the author draft on the same version');
  await author.page.locator('#change-note').fill(`تحرير المرشد التجريبي ${run} — لا منهج تجاري معتمد`);
  await author.page.getByRole('button', { name: 'حفظ الإصدار', exact: true }).click();
  await author.page.getByRole('button', { name: 'حفظ الإصدار', exact: true }).waitFor();
  const submit = author.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/versions/${main.versionId}/submit`));
  await author.page.getByRole('button', { name: 'إرسال للمراجعة', exact: true }).click();
  assert.ok([200, 201].includes((await submit).status()));
  await capture(author.page, 'mentor-content-submitted-1440'); await author.context.close();
  const reviewer = await open(admin, `/admin/guidance/versions/${main.versionId}`);
  await reviewer.page.getByRole('button', { name: 'اعتماد', exact: true }).click();
  await reviewer.page.getByRole('button', { name: 'نشر', exact: true }).waitFor();
  await reviewer.page.getByRole('button', { name: 'نشر', exact: true }).click();
  await reviewer.page.getByRole('dialog', { name: 'نشر إصدار المحتوى', exact: true }).getByRole('button', { name: 'انشر الإصدار', exact: true }).click();
  await reviewer.page.getByText('منشور', { exact: true }).first().waitFor();
  await capture(reviewer.page, 'admin-content-published-private-1440'); await reviewer.context.close();
  assert.equal((await prisma.guidanceTrack.findUniqueOrThrow({ where: { id: main.trackId } })).launchState, 'PREPARATION');
  check('Admin created domain/track and explicitly assigned mentor through UI; mentor saved/submitted content and admin approved/published without opening sales');
}
async function planFixture(enrollmentId, versionId, mentor, mentorProfile, admin) {
  const stage = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId, key: 'm1' } });
  await prisma.guidanceMentorAssignment.create({ data: { enrollmentId, mentorId: mentorProfile.id, assignedById: admin.id, reason: 'تعيين QA محلي صريح' } });
  const plan = await prisma.guidancePlan.create({ data: { enrollmentId, version: 1, startLevelKey: 'L1', createdById: mentor.id, summary: 'خطة QA محلية لحماية الأصول', items: { create: { milestoneId: stage.id, position: 1, title: stage.title, estimatedHours: stage.estimatedHours, isRequired: true, targetWeek: 1 } } } });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE', proposedAt: new Date(), approvedAt: new Date() } });
  await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId, milestoneId: stage.id, position: 1, status: 'IN_PROGRESS', startedAt: new Date() } });
  return { stage, plan };
}
async function submitFileThroughUi(actor, path, label, fileName, captureName) {
  const screen = await open(actor, path, 390);
  await uploadEvidenceThroughUi(screen.page, { fileName, bytes: png });
  await screen.page.getByLabel('ملاحظة للمرشد (اختيارية)', { exact: true }).fill(`دليل QA اصطناعي ${run} — ${fileName} — ليس عمل طالب حقيقي`);
  const submitted = screen.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/submissions'));
  await screen.page.getByRole('button', { name: label, exact: true }).click();
  const response = await submitted; const body = await response.text(); assert.equal(response.status(), 201, body);
  await screen.page.getByText('بانتظار مراجعة المرشد.', { exact: true }).first().waitFor();
  await capture(screen.page, captureName); await screen.context.close();
  return JSON.parse(body).data;
}
async function reviewMilestoneThroughUi(mentor, submissionId, decision, name) {
  const screen = await open(mentor, `/mentor/guidance/reviews/${submissionId}`, 1440);
  await screen.page.locator('select[id^="crit-"]').first().selectOption(decision === 'PASSED' ? '4' : '1');
  await screen.page.getByLabel('القرار', { exact: true }).selectOption(decision);
  await screen.page.getByLabel('ملاحظتك للطالب', { exact: true }).fill(decision === 'PASSED'
    ? `دليل الاختبار ${run} يستوفي معيار الإثبات المستقل؛ أضفت شرح تحقق واضحًا وأثر التعديل ظاهر في النسخة الثانية.`
    : `المعيار غير المستوفى هو إثبات مستقل؛ أضف نتيجة تحقق بعد تعديل الملف ثم أعد التسليم، ويمكنك التحقق بمقارنة المخرج بمعيار القبول المعلن.`);
  await screen.page.getByRole('button', { name: 'احفظ المراجعة', exact: true }).click();
  await screen.page.getByText(decision === 'PASSED' ? 'سُجّل الاجتياز: فُتحت المرحلة التالية للطالب وسُجّلت أدلة المهارات.' : 'أُرسل طلب التعديل للطالب بملاحظتك.', { exact: true }).waitFor();
  await capture(screen.page, name); await screen.context.close();
}
async function learningJourneyThroughUi(admin, mentor, learner, outsider, grant, learning) {
  const path = `/student/guidance/${grant.enrollmentId}/milestones/${learning.stage.id}`;
  const first = await submitFileThroughUi(learner, path, 'سلّم المرحلة', `evidence-first-${run}.png`, 'student-first-evidence-390');
  await reviewMilestoneThroughUi(mentor, first.submissionId, 'CHANGES_REQUESTED', 'mentor-changes-requested-1440');
  assert.equal((await prisma.guidanceMilestoneProgress.findUniqueOrThrow({ where: { enrollmentId_milestoneId: { enrollmentId: grant.enrollmentId, milestoneId: learning.stage.id } } })).status, 'CHANGES_REQUESTED');
  const second = await submitFileThroughUi(learner, path, 'سلّم المرحلة', `evidence-revised-${run}.png`, 'student-revised-evidence-390');
  assert.notEqual(first.submissionId, second.submissionId);
  await reviewMilestoneThroughUi(mentor, second.submissionId, 'PASSED', 'mentor-milestone-passed-1440');
  assert.equal((await prisma.guidanceMilestoneProgress.findUniqueOrThrow({ where: { enrollmentId_milestoneId: { enrollmentId: grant.enrollmentId, milestoneId: learning.stage.id } } })).status, 'PASSED');
  assert.equal(await prisma.guidanceSubmission.count({ where: { enrollmentId: grant.enrollmentId, kind: 'MILESTONE' } }), 2);
  await api(outsider, 'GET', `/guidance/enrollments/${grant.enrollmentId}/milestones/${learning.stage.id}`, undefined, 404);
  check('Student uploaded immutable evidence, mentor requested changes, student resubmitted and mentor passed the rubric through actual UI; private progress updated and outsider remained denied');

  const before = await open(mentor, `/mentor/guidance/students/${grant.enrollmentId}/completion`, 1440);
  await before.page.getByRole('heading', { name: 'شروط التخرج', exact: true }).waitFor();
  assert.equal(await before.page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة', exact: true }).isDisabled(), true);
  assert.equal(await prisma.guidanceCertificate.count({ where: { enrollmentId: grant.enrollmentId } }), 0);
  await capture(before.page, 'certificate-blocked-without-project-1440'); await before.context.close();

  const project = await open(mentor, `/mentor/guidance/students/${grant.enrollmentId}/project`, 1440);
  await project.page.getByLabel('عنوان المشروع', { exact: true }).fill(`مشروع QA خاص ${run}`);
  await project.page.getByLabel('السيناريو', { exact: true }).fill(`سيناريو اختبار محلي ${run} لملف خاص يثبت خطوات التحقق وعزل مخرجات الطالب، ولا يمثل محتوى مسار معتمدًا للإطلاق العام.`);
  await project.page.getByLabel('المخرجات المطلوبة', { exact: true }).fill('ملف دليل مستقل يوضح المطلوب وطريقة التحقق ونتيجة الاختبار؛ الملفات اصطناعية محلية وموسومة بوضوح.');
  await project.page.locator('#pj-ev-GIT_COMMIT').uncheck();
  await project.page.locator('#pj-ev-FILE').check();
  await project.page.getByRole('button', { name: 'أسنِد المشروع', exact: true }).click();
  await project.page.getByText('أُسند المشروع ووصل الطالب إشعار به.', { exact: true }).waitFor();
  await capture(project.page, 'mentor-project-assigned-1440'); await project.context.close();
  await submitFileThroughUi(learner, `/student/guidance/${grant.enrollmentId}/project`, 'سلّم المشروع', `project-evidence-${run}.png`, 'student-project-submitted-390');
  const projectReview = await open(mentor, `/mentor/guidance/students/${grant.enrollmentId}/project`, 1440);
  await projectReview.page.locator('select[id^="crit-"]').first().selectOption('4');
  await projectReview.page.getByLabel('القرار', { exact: true }).selectOption('PASSED');
  await projectReview.page.getByLabel('ملاحظتك للطالب', { exact: true }).fill(`مراجعة المشروع الاختباري ${run}: المخرج يستوفي معيار الإثبات المستقل ويوضح ما تغير وكيف تحققنا منه؛ لا اعتماد لمنهج أو عمل عميل حقيقي.`);
  await projectReview.page.getByRole('button', { name: 'احفظ المراجعة', exact: true }).click();
  await projectReview.page.getByText('حُفظت المراجعة وأُبلغ الطالب بالخطوة التالية.', { exact: true }).waitFor();
  await capture(projectReview.page, 'mentor-project-passed-1440'); await projectReview.context.close();
  assert.equal((await prisma.guidanceProject.findUniqueOrThrow({ where: { enrollmentId: grant.enrollmentId } })).status, 'PASSED');

  const completion = await open(mentor, `/mentor/guidance/students/${grant.enrollmentId}/completion`, 1440);
  await completion.page.getByLabel('ما أنجزه الطالب', { exact: true }).fill(`أكمل حساب الاختبار ${run} تسليم المرحلة مع دورة طلب تعديل وإعادة تسليم ثم المشروع النهائي وفق معيار معلن، وجميع المخرجات اصطناعية محلية.`);
  await completion.page.getByLabel('نقاط التطوير', { exact: true }).fill('يحتاج هذا السيناريو الاصطناعي إلى محتوى فريق إترا المعتمد ومعايرة مراجعين قبل استخدامه في تعليم طلاب حقيقيين.');
  await completion.page.getByLabel('أسئلة التحقق من الفهم ونتيجتها', { exact: true }).fill('ما الدليل على استيفاء معيار القبول؟ أشار الحساب التجريبي إلى نتيجة التحقق وأثر التعديل؛ هذا نص اختبار آلي وليس جلسة تحقق مع شخص حقيقي.');
  assert.equal(await completion.page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة', exact: true }).isEnabled(), true);
  completion.page.once('dialog', dialog => dialog.accept());
  const assessed = completion.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/final-assessment'));
  await completion.page.getByRole('button', { name: 'احفظ التقييم وأصدر الشهادة', exact: true }).click();
  const assessment = await assessed; assert.equal(assessment.status(), 201, await assessment.text());
  await capture(completion.page, 'mentor-final-assessment-1440'); await completion.context.close();
  assert.equal(await prisma.guidanceCertificate.count({ where: { enrollmentId: grant.enrollmentId } }), 1);
  for (const width of [390, 768, 1440]) {
    const report = await open(learner, `/student/guidance/${grant.enrollmentId}/report`, width);
    await report.page.getByRole('button', { name: 'اطبع الشهادة أو احفظها PDF', exact: true }).waitFor();
    await capture(report.page, `student-earned-certificate-${width}`); await report.context.close();
  }
  await api(outsider, 'GET', `/guidance/enrollments/${grant.enrollmentId}/report`, undefined, 404);
  check('Project assigned/submitted/reviewed and final assessment issued exactly one synthetic certificate through UI; certificate was disabled before passing project and report remained private at390/768/1440');
}

try {
  const localDb = new Client({ host: '127.0.0.1', port: 55434, user: 'etra', database: 'postgres' });
  await localDb.connect();
  if (!(await localDb.query("SELECT 1 FROM pg_database WHERE datname='etra_guidance_private_qa'")).rowCount) await localDb.query('CREATE DATABASE etra_guidance_private_qa');
  await localDb.end();
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--filter', '@etra/api', 'db:deploy'], { cwd: root, env, stdio: 'pipe', shell: process.platform === 'win32' });
  const log = createWriteStream(`${out}/api.log`);
  server = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); server.stdout.pipe(log); server.stderr.pipe(log);
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error(`QA API exited ${server.exitCode}; inspect api.log`);
    try { const response = await fetch(origin + '/api/health'); if (response.ok) { ready = true; break } } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  assert.ok(ready, 'local QA API did not become ready');
  const admin = await user('ADMIN', `إدارة تجربة ${run}`), mentor = await user('MENTOR', `مرشد تجربة ${run}`), learner = await user('STUDENT', `طالب تجربة ${run}`), outsider = await user('STUDENT', `حساب غير ممنوح ${run}`), paid = await user('STUDENT', `اشتراك اختبار ${run}`);
  // Production path: the admin setting, never the development preview bypass.
  await api(admin, 'PATCH', '/settings/admin', { 'guidance.service.enabled': true });
  browser = await chromium.launch({ headless: true });
  const domain = await domainThroughUi(admin);
  const engineering = (await api(admin, 'GET', '/guidance/admin/domains')).find(row => row.slug === 'software-engineering');
  assert.equal(engineering?.name, 'هندسة البرمجيات');
  result.networkRuntime = [];
  for (const width of [390, 1440]) {
    const network = await open(admin, '/admin/guidance?new=1&family=NETWORKS&from=network-labs', width);
    assert.equal(await network.page.getByLabel('نوع التدريب واللابات', { exact: true }).inputValue(), 'NETWORKS');
    await network.page.getByLabel('عنوان المسار', { exact: true }).fill(`مسار شبكات QA ${run} ${width}`);
    await network.page.getByLabel('المعرّف (إنجليزي)', { exact: true }).fill(`qa-network-${run}-${width}`);
    await network.page.getByLabel('المجال', { exact: true }).selectOption(domain.id);
    await network.page.getByRole('button', { name: 'إنشاء المسار وإعداد اللابات', exact: true }).click();
    await network.page.waitForURL(/\/admin\/guidance\/network-labs\?trackId=/);
    const runtime = await verifyNetworkRuntimeThroughUi(network.page);
    result.networkRuntime.push({ width, ...runtime });
    assert.equal((await prisma.guidanceTrack.findUniqueOrThrow({ where: { id: runtime.trackId } })).launchState, 'PREPARATION');
    assert.equal((await prisma.networkLabDefinition.findUniqueOrThrow({ where: { id: runtime.labId } })).version, 0);
    await capture(network.page, `admin-network-runtime-${width}`);
    await network.context.close();
  }
  check('Admin created correctly typed network tracks through catalog, returned directly to authoring and solved actual API-backed network previews at390/1440; no mentor self-assignment or public publication');
  const main = await track(admin, 'a', domain.id, true), other = await track(admin, 'b', domain.id);
  const fixturePage = await browser.newPage();
  png = Buffer.from(await fixturePage.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 220;
    const c = canvas.getContext('2d');
    c.fillStyle = '#f3edff'; c.fillRect(0, 0, 640, 220);
    c.fillStyle = '#5433b5'; c.font = 'bold 28px Arial'; c.textAlign = 'center';
    c.fillText('اختبار حماية المحتوى', 320, 48);
    for (const x of [70, 390]) { c.fillStyle = '#ffffff'; c.fillRect(x, 80, 180, 90); c.strokeStyle = '#9678da'; c.lineWidth = 3; c.strokeRect(x, 80, 180, 90); }
    c.fillStyle = '#382271'; c.font = '22px Arial'; c.fillText('ملف محمي', 160, 132); c.fillText('حساب مخوّل', 480, 132);
    c.strokeStyle = '#5433b5'; c.lineWidth = 4; c.beginPath(); c.moveTo(270, 125); c.lineTo(370, 125); c.stroke();
    c.fillStyle = '#625b72'; c.font = '16px Arial'; c.fillText('LOCAL QA — SYNTHETIC CONTENT', 320, 202);
    return canvas.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await fixturePage.close();
  const asset = await upload(admin, main.versionId, `learner-${run}.png`, 'LEARNER', 'm1');
  await upload(admin, main.versionId, `staff-solution-${run}.png`, 'STAFF');
  const mentorProfile = await mentorThroughUi(admin, mentor, main);
  await authorAndPublishThroughUi(admin, mentor, main); await publish(admin, other.versionId);
  for (const id of [main.trackId, other.trackId]) await api(admin, 'PUT', `/guidance/admin/tracks/${id}/launch`, { launchState: 'PRIVATE', emergencyDisabled: false, reason: 'تجربة QA خاصة لا تفتح البيع العام' });
  const pkg = await api(admin, 'POST', '/guidance/admin/packages', { slug: `qa-private-${run}`, name: `Basic تجربة شهرية ${run}`, tier: 'BASIC' });
  const version = await api(admin, 'POST', `/guidance/admin/packages/${pkg.id}/versions`, {});
  const entitlements = [{ key: 'mentor.sessions.total', value: 2 }, { key: 'mentor.session_minutes', value: 30 }, { key: 'mentor.response_business_hours', value: 10 }, { key: 'project.resubmission_cycles', value: 1 }, { key: 'labs.workspace_access', value: 1 }];
  await api(admin, 'PUT', `/guidance/admin/package-versions/${version.id}`, { price: 349, billingModel: 'MONTHLY', durationWeeks: 4, creditRolloverPolicy: 'EXPIRE_UNUSED', summary: 'باقة QA محلية اصطناعية للاختبار فقط', outcome: 'إثبات ربط الشهري دون خصم حقيقي', entitlements });
  await api(admin, 'POST', `/guidance/admin/package-versions/${version.id}/publish`, undefined, 200);
  const denied = await open(outsider, '/student/guidance', 390);
  await denied.page.getByRole('heading', { name: 'الصفحة غير موجودة', exact: true }).waitFor();
  assert.equal(await denied.page.locator('nav a[href*="guidance"]').count(), 0);
  assert.equal(await denied.page.locator('nav a[href*="network-labs"]').count(), 0);
  await capture(denied.page, 'ungranted-direct-390'); await denied.context.close();
  await api(outsider, 'GET', '/guidance/tracks', undefined, 404);
  await api(outsider, 'GET', '/network-labs/scenarios', undefined, 404);
  await api(outsider, 'POST', '/network-labs/attempts', { scenarioId: 'shutdown' }, 404);
  check('Ungranted account sees no Guidance or network-lab navigation, and direct web/API routes (including free network labs) are denied');

  const a = await open(admin, '/admin/guidance/access');
  // Students are listed at once; the admin picks a card instead of typing an exact email.
  const studentPicker = a.page.locator('.account-picker');
  await studentPicker.getByRole('radio').first().waitFor();
  await studentPicker.getByRole('searchbox').fill(learner.email);
  await studentPicker.getByRole('radio').filter({ hasText: learner.email }).click();
  await capture(a.page, 'admin-student-picker-1440');
  await a.page.getByLabel('المسار الممنوح', { exact: true }).selectOption(main.trackId);
  await a.page.getByLabel('الباقة (تحدد الجلسات والاستحقاقات)', { exact: true }).selectOption(version.id);
  await a.page.getByLabel('بداية الوصول (بتوقيت جهازك)', { exact: true }).fill(localDate(Date.now() - 3_600_000));
  await a.page.getByLabel('نهاية الوصول (بتوقيت جهازك)', { exact: true }).fill(localDate(Date.now() + 14 * DAY));
  await a.page.getByLabel('سبب المنح (يظهر في السجل)', { exact: true }).fill(`INTERNAL_TEST متصفح ${run}`);
  const paymentCount = await prisma.payment.count(), invoiceCount = await prisma.invoice.count();
  await a.page.getByRole('button', { name: `منح ${learner.fullName} الوصول`, exact: true }).click();
  await a.page.getByText(`تم منح ${learner.fullName} وصولاً تجريبياً دون إنشاء دفعة أو فاتورة`, { exact: true }).waitFor();
  const grant = await prisma.guidanceAccessGrant.findFirstOrThrow({ where: { userId: learner.id, trackId: main.trackId } });
  assert.equal(await prisma.payment.count(), paymentCount); assert.equal(await prisma.invoice.count(), invoiceCount);
  const grantCard = a.page.locator('section.guidance-access__item').filter({ hasText: learner.email });
  await grantCard.getByLabel('نهاية الوصول الجديدة (بتوقيت جهازك)', { exact: true }).fill(localDate(Date.now() + 20 * DAY));
  await grantCard.getByLabel('سبب التمديد أو السحب', { exact: true }).fill('تمديد تجربة متصفح محلية دون إضافة أرصدة');
  await grantCard.getByRole('button', { name: 'تمديد المنح', exact: true }).click();
  await a.page.getByText('تم تمديد نفس المنح دون إعادة الأرصدة', { exact: true }).waitFor();
  assert.equal(await prisma.guidanceEnrollment.count({ where: { userId: learner.id, trackId: main.trackId } }), 1);
  await capture(a.page, 'admin-grant-created-extended-1440');
  await a.context.close();
  const adminMobile = await open(admin, '/admin/guidance/access', 390); await adminMobile.page.getByRole('heading', { name: 'الوصول الخاص وإطلاق المسارات', exact: true }).waitFor(); await capture(adminMobile.page, 'admin-grants-390'); await adminMobile.context.close();
  check('Admin searched an existing student, created and extended dated entitlement grant in actual UI without payment/invoice');

  await prisma.guidanceEnrollment.update({ where: { id: grant.enrollmentId }, data: { status: 'ACTIVE' } });
  const learning = await planFixture(grant.enrollmentId, main.versionId, mentor, mentorProfile, admin);
  const dashboard = await open(learner, '/student/guidance', 390);
  let failNext = true;
  const dashboardPattern = `**/guidance/enrollments/${grant.enrollmentId}/dashboard`;
  await dashboard.page.route(dashboardPattern, route => {
    if (!failNext) return route.fallback();
    failNext = false;
    return route.fulfill({ status: 503, json: { message: 'Synthetic temporary dashboard failure' } });
  });
  await dashboard.page.reload({ waitUntil: 'networkidle' });
  await dashboard.page.getByRole('button', { name: 'أعد تحميل الخطوة التالية', exact: true }).click();
  await dashboard.page.locator('.guidance-dashboard__next').waitFor();
  await capture(dashboard.page, 'student-next-action-recovered-390'); await dashboard.context.close();
  check('A temporary next-step failure showed an actionable retry and recovered without losing enrollment navigation');
  await api(learner, 'GET', `/guidance/tracks/qa-private-${run}-b`, undefined, 404);
  for (const width of [390, 768, 1440]) {
    const s = await open(learner, `/student/guidance/${grant.enrollmentId}/milestones/${learning.stage.id}`, width);
    await s.page.getByRole('heading', { name: 'ملفات المحتوى المحمية', exact: true }).waitFor();
    assert.equal(await s.page.getByText(`staff-solution-${run}.png`, { exact: true }).count(), 0);
    await s.page.getByRole('button', { name: 'عرض المحتوى', exact: true }).first().click();
    await s.page.getByRole('img', { name: `learner-${run}.png`, exact: true }).waitFor();
    await capture(s.page, `private-student-asset-${width}`); await s.context.close();
  }
  check('Granted student accessed only their track, previewed real protected image at390/768/1440 and never received staff solution');
  await learningJourneyThroughUi(admin, mentor, learner, outsider, grant, learning);

  const next = await api(mentor, 'POST', `/guidance/mentor/content/tracks/${main.trackId}/versions`, {});
  const m = await open(mentor, `/mentor/guidance/content/versions/${next.id}`);
  await m.page.getByRole('heading', { name: 'ملفات المحتوى المحمية', exact: true }).waitFor();
  const uploadPanel = m.page.locator('.etra-card').filter({ has: m.page.getByRole('heading', { name: 'ملفات المحتوى المحمية', exact: true }) });
  await uploadPanel.getByLabel('ملف PDF أو صورة أو مقطع MP4 (٢٠ ميغابايت كحد أقصى)').setInputFiles({ name: `mentor-${run}.png`, mimeType: 'image/png', buffer: png });
  await uploadPanel.getByLabel('جمهور الملف', { exact: true }).selectOption('STAFF');
  await uploadPanel.getByRole('button', { name: 'رفع الملف إلى المسودة', exact: true }).click();
  await m.page.getByText('تم حفظ ملف ثابت في إصدار المحتوى', { exact: true }).waitFor();
  await capture(m.page, 'assigned-mentor-content-1440'); await m.context.close();
  await api(mentor, 'GET', `/guidance/mentor/content/versions/${other.versionId}`, undefined, 404);
  check('Assigned mentor opened own draft editor and uploaded a protected staff file through UI; other-track author access denied');

  // Explicit synthetic paid-state fixture for UI only. Payment SQL rows below
  // are marked as fixtures; signed gateway settlement is covered by PostgreSQL tests.
  const startsAt = new Date(Date.now() - DAY), endsAt = new Date(Date.now() + 10 * DAY);
  const paidEnrollment = await prisma.guidanceEnrollment.create({ data: { userId: paid.id, trackId: main.trackId, trackVersionId: main.versionId, packageId: pkg.id, packageVersionId: version.id, status: 'ACTIVE', accessOrigin: 'PURCHASE', startsAt, endsAt, paidAt: startsAt, price: 349, entitlementSnapshot: entitlements } });
  const subscription = await prisma.guidanceSubscription.create({ data: { enrollmentId: paidEnrollment.id, packageVersionId: version.id, entitlementSnapshot: entitlements, price: 349, currency: 'SAR', billingAnchorDay: startsAt.getUTCDate(), startsAt, endsAt, graceEndsAt: new Date(endsAt.getTime() + 3 * DAY), creditRolloverPolicy: 'EXPIRE_UNUSED' } });
  const syntheticPayment = await prisma.payment.create({ data: { userId: paid.id, type: 'ONE_TIME', status: 'PAID', provider: 'MOCK', amount: 349, paidAt: startsAt, metadata: { product: 'guidance_package', syntheticTestFixture: true } } });
  const period = await prisma.guidanceBillingPeriod.create({ data: { enrollmentId: paidEnrollment.id, subscriptionId: subscription.id, paymentId: syntheticPayment.id, sequence: 1, purpose: 'INITIAL', status: 'ACTIVE', startsAt, endsAt, paidAt: startsAt, price: 349, currency: 'SAR', entitlementSnapshot: entitlements, packageVersionId: version.id, idempotencyKey: `qa-${run}-initial`, creditRolloverPolicy: 'EXPIRE_UNUSED' } });
  await prisma.guidanceEnrollmentPayment.create({ data: { enrollmentId: paidEnrollment.id, paymentId: syntheticPayment.id, billingPeriodId: period.id, purpose: 'PURCHASE', amount: 349, status: 'PAID', idempotencyKey: `qa-${run}-payment` } });
  await prisma.guidanceSubscription.update({ where: { id: subscription.id }, data: { currentPeriodId: period.id } });
  const paidLearning = await planFixture(paidEnrollment.id, main.versionId, mentor, mentorProfile, admin);
  const b = await open(paid, `/student/guidance/${paidEnrollment.id}/subscription`, 390);
  await b.page.getByRole('heading', { name: 'اشتراك الإرشاد', exact: true }).waitFor();
  assert.ok(await b.page.getByRole('button', { name: 'تجديد شهر بالسعر الموضح', exact: true }).isDisabled());
  await b.page.getByRole('button', { name: 'طلب تجميد أو استرداد', exact: true }).click();
  await b.page.getByLabel('نوع الطلب', { exact: true }).selectOption('FREEZE');
  await b.page.getByLabel('سبب الطلب', { exact: true }).fill(`تجميد تجربة متصفح ${run}`);
  await b.page.getByRole('button', { name: 'إرسال الطلب', exact: true }).click();
  await b.page.getByText('وصل طلبك إلى الإدارة. لم يحدث خصم أو استرداد مالي.', { exact: true }).waitFor();
  await capture(b.page, 'monthly-freeze-request-390'); await b.context.close();
  const review = await open(admin, '/admin/guidance/subscription-requests');
  const requestCard = review.page.locator('.etra-card').filter({ hasText: paid.email });
  await requestCard.getByRole('button', { name: 'موافقة', exact: true }).click();
  await requestCard.getByLabel('سبب القرار والتنسيق مع المرشد', { exact: true }).fill(`اعتماد تجميد محلي بالتنسيق الاختباري ${run}`);
  await requestCard.getByRole('button', { name: 'حفظ القرار', exact: true }).click();
  await requestCard.getByText('الخدمات متوقفة، والمدة المتبقية محفوظة.', { exact: false }).waitFor();
  await capture(review.page, 'admin-freeze-approval-1440');
  const paused = await open(paid, '/student/guidance', 390);
  await paused.page.getByText('اشتراكك مجمّد. المدة المتبقية والتقدم محفوظان، ويعود المحتوى والخدمات بعد استئناف الاشتراك من الإدارة.', { exact: true }).waitFor();
  assert.equal(await paused.page.locator(`a[href="/student/guidance/${paidEnrollment.id}/milestones"]`).count(), 0);
  assert.equal(await paused.page.locator(`a[href="/student/guidance/${paidEnrollment.id}/plan"]`).count(), 0);
  assert.equal(await paused.page.locator(`a[href="/student/guidance/${paidEnrollment.id}/subscription"]`).count(), 1);
  await capture(paused.page, 'paused-student-next-step-390'); await paused.context.close();
  const frozen = await prisma.guidanceEnrollment.findUniqueOrThrow({ where: { id: paidEnrollment.id } }); assert.equal(frozen.status, 'PAUSED');
  assert.equal(await prisma.guidancePlan.count({ where: { id: paidLearning.plan.id } }), 1);
  await requestCard.getByRole('button', { name: 'استئناف المدة المتبقية', exact: true }).click();
  await requestCard.getByLabel('سبب القرار والتنسيق مع المرشد', { exact: true }).fill('استئناف اختباري دون فقد التقدم أو مضاعفة المدة');
  await requestCard.getByRole('button', { name: 'حفظ القرار', exact: true }).click();
  await requestCard.getByText('استُؤنفت الخدمة', { exact: false }).waitFor(); await review.context.close();
  check('Monthly management disabled unearned renewal, student requested freeze and admin approved/resumed without resetting learning or calling provider');

  const graceEnd = new Date(Date.now() - DAY);
  await prisma.guidanceEnrollment.update({ where: { id: paidEnrollment.id }, data: { status: 'EXPIRED', endsAt: graceEnd } });
  await prisma.guidanceSubscription.update({ where: { id: subscription.id }, data: { status: 'EXPIRED', endsAt: graceEnd, graceEndsAt: new Date(graceEnd.getTime() + 3 * DAY) } });
  const g = await open(paid, `/student/guidance/${paidEnrollment.id}/milestones/${paidLearning.stage.id}`, 390);
  await g.page.getByRole('heading', { name: 'ملفات المحتوى المحمية', exact: true }).waitFor();
  assert.equal(await g.page.getByRole('heading', { name: 'سلّم المرحلة', exact: true }).count(), 0);
  await capture(g.page, 'three-day-grace-read-only-390'); await g.context.close();
  const tooLate = new Date(Date.now() - 4 * DAY);
  await prisma.guidanceEnrollment.update({ where: { id: paidEnrollment.id }, data: { endsAt: tooLate } });
  await api(paid, 'GET', `/guidance/enrollments/${paidEnrollment.id}/content-assets`, undefined, 404);
  check('Grace allowed content read without new stage submission, then closed after three days');

  const active = await open(learner, `/student/guidance/${grant.enrollmentId}/milestones/${learning.stage.id}`, 1440);
  await active.page.getByRole('button', { name: 'عرض المحتوى', exact: true }).first().click();
  await active.page.getByRole('img', { name: `learner-${run}.png`, exact: true }).waitFor();
  const revoke = await open(admin, '/admin/guidance/access', 390);
  const grantRow = revoke.page.locator('section.guidance-access__item').filter({ hasText: learner.email });
  await grantRow.getByLabel('سبب التمديد أو السحب', { exact: true }).fill('سحب تجربة متصفح مع حفظ الأعمال');
  await grantRow.getByRole('button', { name: 'سحب الوصول', exact: true }).click();
  const confirmation = revoke.page.getByRole('dialog', { name: 'سحب الوصول الخاص', exact: true });
  await confirmation.waitFor();
  await revoke.page.keyboard.press('Escape');
  assert.equal((await prisma.guidanceAccessGrant.findUniqueOrThrow({ where: { id: grant.id } })).status, 'ACTIVE');
  await grantRow.getByRole('button', { name: 'سحب الوصول', exact: true }).click();
  await capture(revoke.page, 'grant-revoke-confirmation-390');
  const revoked = revoke.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith(`/access-grants/${grant.id}/revoke`));
  await confirmation.getByRole('button', { name: 'نعم، اسحب الوصول', exact: true }).click();
  assert.equal((await revoked).status(), 201);
  await revoke.context.close();
  check('Grant revocation required an ETRA confirmation, Escape kept access active, and explicit confirmation revoked the exact grant');
  await active.page.getByRole('img', { name: `learner-${run}.png`, exact: true }).waitFor({ state: 'detached', timeout: 25_000 });
  const bytes = await fetch(`${origin}/api/guidance/content-assets/${asset.id}?enrollmentId=${grant.enrollmentId}`, { headers: { authorization: `Bearer ${token(learner)}` } }); assert.equal(bytes.status, 404);
  await capture(active.page, 'revoked-live-preview-1440'); await active.context.close();
  assert.equal(await prisma.guidancePlan.count({ where: { id: learning.plan.id } }), 1);
  check('Revocation blocked fresh file bytes and stopped an already-open protected preview within its15second verification interval; progress retained');
  assert.deepEqual(result.pageErrors, []); assert.deepEqual(result.serverErrors, []);
  check('No page exceptions, API5xx or horizontal overflow in captured real screens'); result.status = 'PASS';
} catch (error) {
  await lastPage?.screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => {});
  if (lastPage) await writeFile(`${out}/failure.txt`, await lastPage.locator('body').innerText().catch(() => 'Page unavailable'));
  result.status = 'FAIL'; result.error = String(error.stack ?? error); console.error(result.error); process.exitCode = 1;
} finally {
  await writeFile(`${out}/report.json`, JSON.stringify(result, null, 2));
  await browser?.close(); await prisma.$disconnect(); server?.kill();
}
