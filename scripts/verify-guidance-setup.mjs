// Isolated loopback QA of the admin "start here" checklist and the guidance menu.
// Compiled API + exported web on a throwaway local database; synthetic accounts only.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client'), { PrismaPg } = require('@prisma/adapter-pg'), { Client } = require('pg');
const origin = 'http://127.0.0.1:4621', database = 'etra_guidance_setup_qa';
const db = `postgresql://etra@127.0.0.1:55434/${database}?sslmode=disable`;
const secret = 'guidance-setup-synthetic-local-qa-only-2026', run = randomUUID().slice(0, 8), DAY = 86_400_000;
const out = resolve(root, 'output/guidance-private/setup');
const env = { ...process.env, NODE_ENV: 'development', PORT: '4621', DATABASE_URL: db, MIGRATE_DATABASE_URL: db,
  DATABASE_URL_INTERNAL: '', LEGACY_DATABASE_URL: '', SHADOW_DATABASE_URL: '', JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: secret,
  REDIS_ENABLED: 'false', PAYMENT_GATEWAY: 'mock', GUIDANCE_PREVIEW: 'false', TABBY_ENABLED: 'false', TABBY_MODE: 'sandbox',
  WEB_ORIGIN: origin, API_PUBLIC_URL: origin + '/api', WEB_DIST: resolve(root, 'apps/web/out'), GUIDANCE_LAB_PILOT_USER_IDS: '',
  R2_ENDPOINT: '', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', R2_BUCKET_NAME: '',
  BUNNY_STREAM_LIBRARY_ID: '', BUNNY_STREAM_API_KEY: '', BUNNY_STREAM_TOKEN_KEY: '',
  SNDR_API_KEY: '', RESEND_API_KEY: '', MAIL_WEBHOOK_URL: '', PASSWORD_RESET_DELIVERY_URL: '',
  MESSAGE_CHANNEL_PROVIDER: 'none', LIFECYCLE_MODE: 'off', SENTRY_DSN: '', OPENROUTER_API_KEY: '' };
const result = { run, environment: 'local PostgreSQL18 + compiled API + actual built web', checks: [], captures: [], pageErrors: [], serverErrors: [] };
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db }) });
let server, browser, lastPage;
await mkdir(out, { recursive: true });
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function token(user) { const iat = Math.floor(Date.now() / 1000); const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: user.role, fullName: user.fullName, sessionVersion: user.sessionVersion, iat, exp: iat + 3600 })}`; return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`; }
async function api(user, method, path, body, expected = method === 'POST' ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token(user)}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text(); assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${text}`); return text ? JSON.parse(text).data : undefined;
}
async function user(role) { return prisma.user.create({ data: { email: `setup-${run}-${role.toLowerCase()}-${randomUUID().slice(0, 4)}@local.test`, fullName: `حساب تجهيز ${role} ${run}`, role, status: 'ACTIVE', emailVerifiedAt: new Date() } }); }
async function open(user, path, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : width === 768 ? 1024 : 1000 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  await context.addInitScript(({ t, u }) => { sessionStorage.setItem('etra-auth', '1'); sessionStorage.setItem('etra-access-token', t); sessionStorage.setItem('etra-user', JSON.stringify(u)); localStorage.setItem('etra-role', u.role.toLowerCase()); }, { t: token(user), u: { id: user.id, email: user.email, role: user.role, fullName: user.fullName } });
  await context.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    try {
      const response = await route.fetch({ url: origin + url.pathname + url.search, headers: { ...request.headers(), authorization: `Bearer ${token(user)}` }, maxRedirects: 0 });
      if (response.status() >= 500) result.serverErrors.push(`${request.method()} ${url.pathname}: ${response.status()}`);
      await route.fulfill({ response });
    } catch (error) { if (!/context disposed|Target .*closed|has been closed/i.test(String(error?.message ?? error))) throw error; }
  });
  const page = await context.newPage(); lastPage = page; page.on('pageerror', error => result.pageErrors.push(error.message)); await page.goto(origin + path, { waitUntil: 'networkidle' }); return { context, page };
}
async function capture(page, name) { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: horizontal overflow`); await page.screenshot({ path: resolve(out, `${name}.png`), fullPage: true }); result.captures.push(name); }
const check = text => { result.checks.push(text); console.log('PASS', text); };
const checklist = page => page.locator('.guidance-setup');
const step = (page, title) => checklist(page).locator('li').filter({ hasText: title });

try {
  const c = new Client({ host: '127.0.0.1', port: 55434, user: 'etra', database: 'postgres' }); await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`); await c.query(`CREATE DATABASE ${database}`); await c.end();
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--filter', '@etra/api', 'db:deploy'], { cwd: root, env, stdio: 'pipe', shell: process.platform === 'win32' });
  const log = createWriteStream(resolve(out, 'api.log'));
  server = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); server.stdout.pipe(log); server.stderr.pipe(log);
  let ready = false; for (let i = 0; i < 90; i++) { if (server.exitCode !== null) throw new Error('QA API exited: see api.log'); try { if ((await fetch(origin + '/api/health')).ok) { ready = true; break; } } catch {} await new Promise(r => setTimeout(r, 500)); } assert.ok(ready);
  const admin = await user('ADMIN'), mentor = await user('MENTOR'), learner = await user('STUDENT');
  browser = await chromium.launch({ headless: true });

  // 1. Switch off: checklist without an error box, two menu groups, step one is next.
  for (const width of [1440, 768, 390]) {
    const s = await open(admin, '/admin/guidance/overview', width);
    await checklist(s.page).getByRole('heading', { name: 'ابدأ هنا: تجهيز التجربة الخاصة' }).waitFor();
    assert.equal(await s.page.locator('.guidance-admin [role="alert"]').count(), 0, 'no error box while the service is off');
    assert.equal(await step(s.page, 'شغّل خدمة الإرشاد').getByText('الخطوة التالية').count(), 1);
    if (width === 1440) {
      for (const title of ['إرشاد إترا: التجهيز', 'إرشاد إترا: التشغيل اليومي']) assert.ok(await s.page.getByText(title, { exact: true }).count() > 0, `menu group ${title}`);
    }
    await capture(s.page, `setup-off-${width}`); await s.context.close();
  }
  check('Switch off: checklist shown without error box at 1440/768/390, step one marked next, two menu groups');

  // 2. Turn the service on from the dashboard itself.
  const on = await open(admin, '/admin/guidance/overview');
  await step(on.page, 'شغّل خدمة الإرشاد').getByRole('button', { name: 'شغّل الإرشاد الآن' }).click();
  await step(on.page, 'أضف مساراً ومجاله').getByText('الخطوة التالية').waitFor();
  assert.equal((await prisma.setting.findUnique({ where: { key: 'guidance.service.enabled' } }))?.value, true);
  assert.equal(await prisma.setting.count({ where: { key: 'guidance.enabled' } }), 0, 'legacy key never written');
  await on.page.locator('.guidance-dashboard__stats').waitFor();
  await capture(on.page, 'setup-service-on-1440'); await on.context.close();
  check('Dashboard button turned on guidance.service.enabled (legacy key untouched); dashboard figures appeared');

  // 3. Real setup through the API; the checklist follows live data.
  const skillIds = [];
  for (const key of ['a', 'b']) skillIds.push((await api(admin, 'POST', '/guidance/admin/skills', { slug: `setup-${run}-${key}`, name: `مهارة تجهيز ${key} ${run}` })).id);
  const created = await api(admin, 'POST', '/guidance/admin/tracks', { slug: `setup-${run}`, title: `مسار تجهيز ${run}`, family: 'PROGRAMMING' });
  await prisma.guidanceMentor.create({ data: { userId: mentor.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 5, tracks: { create: { trackId: created.track.id } } } });
  const mid = await open(admin, '/admin/guidance/overview', 1440);
  await step(mid.page, 'راجع المحتوى واعتمده وانشره').getByText('الخطوة التالية').waitFor();
  assert.equal(await step(mid.page, 'اربط مرشداً بالمسار').getByText('١ ربط').count(), 1);
  await capture(mid.page, 'setup-midway-1440'); await mid.context.close();
  await api(admin, 'PUT', `/guidance/admin/versions/${created.versionId}/content`, {
    requirements: ['محتوى اصطناعي للتحقق المحلي'], levels: [{ key: 'L1', title: 'تجهيز' }],
    skills: skillIds.map(skillId => ({ skillId, levelKey: 'L1', targetLevel: 3 })),
    rubrics: [{ key: 'r', title: 'معيار', passingScore: 70, criteria: [{ title: 'دليل', weight: 100, isCritical: true }] }],
    milestones: [{ key: 'm1', levelKey: 'L1', title: `مرحلة تجهيز ${run}`, problem: 'فحص خطوات تجهيز التجربة الخاصة', expectedOutput: 'دليل قابل للمراجعة', acceptanceCriteria: 'اكتمال الخطوات', estimatedHours: 1, concept: 'محتوى QA', demo: 'مثال اصطناعي', practice: 'اختبار تجهيز', evidenceTypes: ['FILE'], rubricKey: 'r', skillIds,
      challenges: [{ key: 'baseline', title: 'تشخيص اختباري', prompt: 'اشرح دليلك الاصطناعي', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }] }],
  });
  for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) await api(admin, 'POST', `/guidance/admin/versions/${created.versionId}/transition`, { action }, 200);
  const pkg = await api(admin, 'POST', '/guidance/admin/packages', { slug: `setup-${run}`, name: `باقة تجهيز ${run}`, tier: 'BASIC' });
  const offer = await api(admin, 'POST', `/guidance/admin/packages/${pkg.id}/versions`, {});
  await api(admin, 'PUT', `/guidance/admin/package-versions/${offer.id}`, { price: 99, billingModel: 'MONTHLY', durationWeeks: 4, creditRolloverPolicy: 'EXPIRE_UNUSED', summary: 'عرض اصطناعي', outcome: 'تحقق محلي', entitlements: [{ key: 'mentor.sessions.total', value: 1 }] });
  await api(admin, 'POST', `/guidance/admin/package-versions/${offer.id}/publish`, undefined, 200);
  await api(admin, 'PUT', `/guidance/admin/tracks/${created.track.id}/launch`, { launchState: 'PRIVATE', emergencyDisabled: false, reason: 'تجربة تجهيز محلية' });
  const before = await open(admin, '/admin/guidance/overview', 390);
  await step(before.page, 'امنح الحسابات المختارة').getByText('الخطوة التالية').waitFor();
  await capture(before.page, 'setup-before-grant-390'); await before.context.close();
  await api(admin, 'POST', '/guidance/admin/access-grants', { userId: learner.id, trackId: created.track.id, packageVersionId: offer.id, startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + 7 * DAY).toISOString(), reason: 'INTERNAL_TEST setup checklist', requestKey: randomUUID() });
  check('Steps followed live data: track, mentor link, published content, monthly package, PRIVATE launch and grant');

  // 4. Complete: collapsed confirmation that can be expanded again.
  const done = await open(admin, '/admin/guidance/overview', 1440);
  await done.page.getByText('التجربة الخاصة جاهزة', { exact: true }).waitFor();
  await capture(done.page, 'setup-complete-1440');
  await done.page.getByRole('button', { name: 'عرض الخطوات', exact: true }).click();
  assert.equal(await checklist(done.page).locator('li.is-done').count(), 7);
  await done.context.close();
  check('Complete setup collapses to a ready line with access management and an expandable step list');

  assert.deepEqual(result.pageErrors, []); assert.deepEqual(result.serverErrors, []); result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL'; result.error = error.stack ?? String(error); console.error(result.error);
  if (lastPage && !lastPage.isClosed()) await lastPage.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString(); await writeFile(resolve(out, 'report.json'), JSON.stringify(result, null, 2));
  await browser?.close(); await prisma.$disconnect(); server?.kill();
}
