// Local, disposable QA only: real built web + API + PostgreSQL; no external delivery.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { LAB_TEMPLATES } = require('@etra/guidance-labs');
const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''));
const origin = 'http://127.0.0.1:4618';
const db = 'postgresql://etra@127.0.0.1:55434/etra_guidance_qa?sslmode=disable';
const secret = 'local-guidance-launch-qa-secret-2026';
const out = resolve('output/guidance-launch/browser');
const run = randomUUID().slice(0, 8);
const env = { ...process.env, NODE_ENV: 'development', PORT: '4618', DATABASE_URL: db, MIGRATE_DATABASE_URL: db,
  DATABASE_URL_INTERNAL: '', LEGACY_DATABASE_URL: '', SHADOW_DATABASE_URL: '', JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret, REDIS_ENABLED: 'false', PAYMENT_GATEWAY: 'mock', GUIDANCE_PREVIEW: 'true',
  TABBY_ENABLED: 'false', TABBY_MODE: 'sandbox', WEB_ORIGIN: origin, API_PUBLIC_URL: origin + '/api',
  R2_ENDPOINT: '', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', R2_BUCKET_NAME: '',
  SNDR_API_KEY: '', RESEND_API_KEY: '', MAIL_WEBHOOK_URL: '', PASSWORD_RESET_DELIVERY_URL: '',
  MESSAGE_CHANNEL_PROVIDER: 'none', LIFECYCLE_MODE: 'off', SENTRY_DSN: '', OPENROUTER_API_KEY: '',
  WEB_DIST: resolve('apps/web/out'), GUIDANCE_LAB_PILOT_USER_IDS: '' };
await mkdir(out, { recursive: true });
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const token = (u) => {
  const iat = Math.floor(Date.now() / 1000);
  const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: u.role, fullName: u.fullName, sessionVersion: u.sessionVersion, iat, exp: iat + 3600 })}`;
  return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`;
};
let server, browser, lastPage;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db }) });
const result = { run, environment: 'local PostgreSQL18 + actual exported web/API', checks: [], captures: [], pageErrors: [], serverErrors: [] };
const check = (s) => { result.checks.push(s); console.log('PASS', s); };
async function api(user, method, path, body, expected = method === 'POST' ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${token(user)}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  assert.equal(response.status, expected, `${method} ${path} ${response.status} ${text}`);
  return text ? JSON.parse(text).data : undefined;
}
async function user(role, name) {
  return prisma.user.create({ data: { email: `launch-${run}-${role.toLowerCase()}-${randomUUID().slice(0, 4)}@etra.test`, fullName: name, role, status: 'ACTIVE', emailVerifiedAt: new Date() } });
}
async function open(u, path, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA' });
  await context.addInitScript(({ t, u }) => {
    sessionStorage.setItem('etra-auth', '1'); sessionStorage.setItem('etra-access-token', t); sessionStorage.setItem('etra-user', JSON.stringify(u)); localStorage.setItem('etra-role', u.role.toLowerCase());
  }, { t: token(u), u: { id: u.id, email: u.email, role: u.role, fullName: u.fullName } });
  // Use actual API without changing the built artifact's deployment URL configuration.
  await context.route('**/api/**', async (route) => {
    const incoming = route.request(), url = new URL(incoming.url());
    try {
      const response = await route.fetch({ url: `${origin}${url.pathname}${url.search}`, headers: { ...incoming.headers(), authorization: `Bearer ${token(u)}` }, maxRedirects: 0 });
      if (response.status() >= 500) result.serverErrors.push(`${incoming.method()} ${url.pathname}: ${response.status()}`);
      await route.fulfill({ response });
    } catch (e) { if (!/disposed|closed/i.test(String(e))) throw e; }
  });
  const page = await context.newPage(); lastPage = page;
  page.on('pageerror', (e) => result.pageErrors.push(e.message));
  await page.goto(origin + path, { waitUntil: 'networkidle' });
  return { context, page };
}
async function capture(page, name) {
  await page.waitForLoadState('networkidle');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: horizontal overflow`);
  await writeFile(`${out}/${name}.txt`, await page.locator('body').innerText());
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  result.captures.push(name);
}
try {
  const pgRequire = createRequire(new URL('../apps/api/package.json', import.meta.url));
  const { Client } = pgRequire('pg');
  const adminDb = new Client({ host: '127.0.0.1', port: 55434, user: 'etra', database: 'postgres' });
  await adminDb.connect();
  if (!(await adminDb.query("SELECT 1 FROM pg_database WHERE datname='etra_guidance_qa'")).rowCount) await adminDb.query('CREATE DATABASE etra_guidance_qa');
  await adminDb.end();
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--filter', '@etra/api', 'db:deploy'], { cwd: root, env, stdio: 'pipe', shell: process.platform === 'win32' });
  const log = createWriteStream(`${out}/api.log`);
  server = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.pipe(log); server.stderr.pipe(log);
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error(`QA API exited ${server.exitCode}; inspect api.log`);
    try { const r = await fetch(origin + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const admin = await user('ADMIN', 'إدارة تجربة الإطلاق'), mentor = await user('MENTOR', 'مرشد تجربة الإطلاق'), learner = await user('STUDENT', 'طالب تجربة الإطلاق'), buyer = await user('STUDENT', 'مشترك تجربة الإطلاق');
  const skillIds = [];
  for (const suffix of ['code', 'validation']) skillIds.push((await api(admin, 'POST', '/guidance/admin/skills', { slug: `qa-${run}-${suffix}`, name: `مهارة ${suffix}` })).id);
  const created = await api(admin, 'POST', '/guidance/admin/tracks', { slug: `qa-launch-${run}`, title: `Backend — تجربة إطلاق إرشاد إترا ${run}`, family: 'PROGRAMMING' });
  const trackId = created.track.id, versionId = created.versionId;
  await api(admin, 'PUT', `/guidance/admin/versions/${versionId}/content`, {
    requirements: ['حاسوب شخصي وبيئة Node محلية'], levels: [{ key: 'L1', title: 'الأساسيات' }],
    skills: skillIds.map((skillId) => ({ skillId, levelKey: 'L1', targetLevel: 3 })),
    rubrics: [{ key: 'r', title: 'صحة العمل ودليله', passingScore: 70, criteria: [{ title: 'الصحة', weight: 100, isCritical: true }] }],
    milestones: [{ key: 'm1', levelKey: 'L1', title: 'تحقق من حساب المصروفات', problem: 'إثبات نتيجة الكود بدليل قابل للمراجعة', expectedOutput: 'كود واختبار وشرح', acceptanceCriteria: 'اجتياز المتطلبات الحرجة مع دليل قابل للتتبع', estimatedHours: 2,
      concept: 'الاختبارات وحدود الحالة', demo: 'مثال جمع صحيح', practice: 'اختبر حالة طرفية', evidenceTypes: ['LAB_RESULT'], rubricKey: 'r', skillIds,
      challenges: [{ key: 'baseline', title: 'التحدي الأساسي', prompt: 'اشرح ما الذي يضمن صحة البرنامج', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }] }],
  });
  for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) await api(admin, 'POST', `/guidance/admin/versions/${versionId}/transition`, { action }, 200);
  const pkg = await api(admin, 'POST', '/guidance/admin/packages', { slug: `qa-${run}-basic`, name: `Basic تجربة ${run}`, tier: 'BASIC' });
  const version = await api(admin, 'POST', `/guidance/admin/packages/${pkg.id}/versions`, {});
  const entitlements = [{ key: 'mentor.sessions.total', value: 2 }, { key: 'mentor.session_minutes', value: 30 }, { key: 'mentor.response_business_hours', value: 48 }, { key: 'project.resubmission_cycles', value: 1 }, { key: 'labs.workspace_access', value: 1 }];
  await api(admin, 'PUT', `/guidance/admin/package-versions/${version.id}`, { price: 349, durationWeeks: 4, summary: 'تجربة QA محلية لرحلة متصلة بمراجعة المرشد', outcome: 'إثبات عمل برمجي بأدلة راجعها المرشد', entitlements });
  await api(admin, 'POST', `/guidance/admin/package-versions/${version.id}/publish`, undefined, 200);
  const mentorProfile = await prisma.guidanceMentor.create({ data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, eligibility: { languages: ['ar'], tracks: [{ trackId, levelKeys: ['L1'] }], weeklyMinutes: 240, availableUntil: new Date(Date.now() + 86400_000 * 30).toISOString(), verificationNote: 'إقرار اصطناعي لبيئة QA المحلية المعزولة' }, tracks: { create: { trackId } } } });
  const enrollment = await prisma.guidanceEnrollment.create({ data: { userId: learner.id, trackId, trackVersionId: versionId, packageId: pkg.id, packageVersionId: version.id, status: 'ACTIVE', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 28 * 86400_000), paidAt: new Date(), entitlementSnapshot: entitlements } });
  await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, assignedById: admin.id, reason: 'تعيين اصطناعي لرحلة QA المحلية' } });
  const stage = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } });
  const plan = await prisma.guidancePlan.create({ data: { enrollmentId: enrollment.id, version: 1, startLevelKey: 'L1', createdById: mentor.id, summary: 'خطة QA المحلية لتتبع التسليم والأدلة', items: { create: { milestoneId: stage.id, position: 1, title: stage.title, estimatedHours: stage.estimatedHours, isRequired: true, targetWeek: 1 } } } });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE', proposedAt: new Date(), approvedAt: new Date() } });
  await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId: enrollment.id, milestoneId: stage.id, position: 1, status: 'IN_PROGRESS', startedAt: new Date() } });
  const def = structuredClone(LAB_TEMPLATES.find((t) => t.definition.title.startsWith('JavaScript ·')).definition);
  def.title = 'QA · حساب المصروفات';
  const lab = await prisma.guidanceLabDefinition.create({ data: { trackId, createdById: admin.id, title: def.title, family: def.family, kind: def.kind, draft: def, published: def, publishedAt: new Date(), version: 1 } });
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 768, 1440]) {
    const p = await open(buyer, '/guidance/plans', width);
    await p.page.getByRole('button', { name: `اشترك في Basic تجربة ${run}`, exact: true }).waitFor();
    assert.ok(await p.page.getByRole('button', { name: `اشترك في Basic تجربة ${run}`, exact: true }).isDisabled());
    await p.page.locator('label.guidance-choice').filter({ hasText: run }).getByRole('radio').check();
    await p.page.getByRole('article').filter({ hasText: `Basic تجربة ${run}` }).getByRole('checkbox').check();
    assert.ok(await p.page.getByRole('button', { name: `اشترك في Basic تجربة ${run}`, exact: true }).isEnabled());
    await capture(p.page, `plans-consent-${width}`); await p.context.close();
  }
  check('Plans checkout disabled until explicit policy acceptance at 390/768/1440');
  const s = await open(learner, '/student/guidance/labs');
  await s.page.getByRole('button', { name: 'ابدأ المختبر ←', exact: true }).click();
  await s.page.getByLabel('شرح العمل والنتائج').fill('شرح QA: راجعت حالات الإدخال والنتيجة؛ هذا اختبار ربط وليس اعتماداً تربوياً للحل.');
  await s.page.getByRole('button', { name: 'حفظ العمل', exact: true }).click();
  await s.page.getByRole('button', { name: 'تسليم للمرشد', exact: true }).waitFor({ state: 'visible' });
  await s.page.waitForFunction(() => !Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'تسليم للمرشد')?.disabled);
  await s.page.getByRole('button', { name: 'تسليم للمرشد', exact: true }).click();
  await s.page.getByRole('button', { name: 'تأكيد التسليم', exact: true }).click();
  await s.page.getByText('بانتظار مراجعة المرشد', { exact: false }).first().waitFor();
  const attempt = await prisma.guidanceLabAttempt.findFirstOrThrow({ where: { userId: learner.id, labId: lab.id }, orderBy: { createdAt: 'desc' } });
  assert.equal(attempt.status, 'submitted'); assert.equal(attempt.enrollmentId, enrollment.id);
  await capture(s.page, 'student-submitted-1440'); await s.context.close();
  check('Student saved and submitted real enrollment-bound lab via built UI');
  const m = await open(mentor, `/mentor/guidance/labs?attemptId=${attempt.id}&panel=reviews`);
  await m.page.getByText('تسليمات المسار', { exact: true }).waitFor();
  await capture(m.page, 'reviewer-only-1440');
  assert.equal(await m.page.getByText('قائمة اعتماد اللاب قبل النشر', { exact: true }).count(), 0);
  await m.context.close();
  check('Assigned mentor without author grant sees own learner review and no author editor');
  await api(mentor, 'POST', `/guidance-labs/studio/reviews/${attempt.id}`, { revision: attempt.revision, verdict: 'reviewed', feedback: 'راجعت المصدر والمتطلبات في تجربة QA وأثبتت أن النتيجة تحفظ من الخادم.', criteria: def.rubric.map((c) => ({ id: c.id, points: c.weight, comment: 'مستوفى في اختبار الربط' })) });
  for (const width of [390, 768, 1440]) {
    const e = await open(learner, `/student/guidance/${enrollment.id}/milestones/${stage.id}`, width);
    await e.page.getByLabel('نتيجة لاب ناجحة راجعها المرشد').waitFor();
    await e.page.getByLabel('نتيجة لاب ناجحة راجعها المرشد').selectOption(attempt.id);
    await capture(e.page, `stage-lab-evidence-${width}`);
    await e.context.close();
  }
  check('Reviewed lab available as real stage evidence picker at 390/768/1440');
  const a = await open(admin, '/admin/guidance/mentors');
  await capture(a.page, 'mentor-eligibility-admin-1440'); await a.context.close();
  check('Mentor eligibility admin screen renders against real API');
  assert.deepEqual(result.pageErrors, []); assert.deepEqual(result.serverErrors, []);
  check('No browser page exceptions, 5xx responses or horizontal overflow in captures');
  result.status = 'PASS';
} catch (e) {
  await lastPage?.screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => {});
  if (lastPage) await writeFile(`${out}/failure.txt`, await lastPage.locator('body').innerText().catch(() => 'Page unavailable'));
  result.status = 'FAIL'; result.error = String(e.stack ?? e); console.error(result.error); process.exitCode = 1;
} finally {
  await writeFile(`${out}/report.json`, JSON.stringify(result, null, 2));
  await browser?.close(); await prisma.$disconnect(); server?.kill();
}
