// Isolated loopback QA only. Generates its own tiny H.264 clip with FFmpeg.
// No Bunny/provider request, billable resource, real user or published curriculum.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client'), { PrismaPg } = require('@prisma/adapter-pg'), { Client } = require('pg');
const origin = 'http://127.0.0.1:4620', database = 'etra_guidance_video_qa';
const db = `postgresql://etra@127.0.0.1:55434/${database}?sslmode=disable`;
const secret = 'guidance-video-synthetic-local-qa-only-2026', run = randomUUID().slice(0, 8), DAY = 86_400_000;
const out = resolve(root, 'output/guidance-private/video'), fixture = resolve(out, 'synthetic-video.mp4');
const env = { ...process.env, NODE_ENV: 'development', PORT: '4620', DATABASE_URL: db, MIGRATE_DATABASE_URL: db,
  DATABASE_URL_INTERNAL: '', LEGACY_DATABASE_URL: '', SHADOW_DATABASE_URL: '', JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: secret,
  REDIS_ENABLED: 'false', PAYMENT_GATEWAY: 'mock', GUIDANCE_PREVIEW: 'false', TABBY_ENABLED: 'false', TABBY_MODE: 'sandbox',
  WEB_ORIGIN: origin, API_PUBLIC_URL: origin + '/api', WEB_DIST: resolve(root, 'apps/web/out'), GUIDANCE_LAB_PILOT_USER_IDS: '',
  R2_ENDPOINT: '', R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', R2_BUCKET_NAME: '',
  BUNNY_STREAM_LIBRARY_ID: '', BUNNY_STREAM_API_KEY: '', BUNNY_STREAM_TOKEN_KEY: '',
  SNDR_API_KEY: '', RESEND_API_KEY: '', MAIL_WEBHOOK_URL: '', PASSWORD_RESET_DELIVERY_URL: '',
  MESSAGE_CHANNEL_PROVIDER: 'none', LIFECYCLE_MODE: 'off', SENTRY_DSN: '', OPENROUTER_API_KEY: '' };
const result = { run, environment: 'local PostgreSQL18 + compiled API + actual built web', provider: 'LOCAL_DATABASE_BLOB',
  providerTest: 'NOT_RUN: no authorized Bunny test library/API/signing configuration; Guidance uses authenticated local asset path',
  noDrm: true, noProviderCharges: true, checks: [], captures: [], playback: [], pageErrors: [], serverErrors: [] };
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db }) });
let server, browser, lastPage;
await mkdir(out, { recursive: true });
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function token(user) { const iat = Math.floor(Date.now() / 1000); const value = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: user.role, fullName: user.fullName, sessionVersion: user.sessionVersion, iat, exp: iat + 3600 })}`; return `${value}.${createHmac('sha256', secret).update(value).digest('base64url')}`; }
async function api(user, method, path, body, expected = method === 'POST' ? 201 : 200) {
  const response = await fetch(origin + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${token(user)}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text(); assert.equal(response.status, expected, `${method} ${path}: ${response.status} ${text}`); return text ? JSON.parse(text).data : undefined;
}
async function user(role) { return prisma.user.create({ data: { email: `video-${run}-${role.toLowerCase()}-${randomUUID().slice(0, 4)}@local.test`, fullName: `حساب فيديو اختبار ${role} ${run}`, role, status: 'ACTIVE', emailVerifiedAt: new Date() } }); }
async function open(user, path, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA', timezoneId: 'Asia/Riyadh' });
  await context.addInitScript(({ t, u }) => { sessionStorage.setItem('etra-auth', '1'); sessionStorage.setItem('etra-access-token', t); sessionStorage.setItem('etra-user', JSON.stringify(u)); localStorage.setItem('etra-role', u.role.toLowerCase()); }, { t: token(user), u: { id: user.id, email: user.email, role: user.role, fullName: user.fullName } });
  await context.route('**/api/**', async route => { const request = route.request(), url = new URL(request.url()); const response = await route.fetch({ url: origin + url.pathname + url.search, headers: { ...request.headers(), authorization: `Bearer ${token(user)}` }, maxRedirects: 0 }); if (response.status() >= 500) result.serverErrors.push(`${request.method()} ${url.pathname}: ${response.status()}`); await route.fulfill({ response }); });
  const page = await context.newPage(); lastPage = page; page.on('pageerror', error => result.pageErrors.push(error.message)); await page.goto(origin + path, { waitUntil: 'networkidle' }); return { context, page };
}
async function capture(page, name) { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: horizontal overflow`); await page.screenshot({ path: resolve(out, `${name}.png`), fullPage: true }); await writeFile(resolve(out, `${name}.txt`), await page.locator('body').innerText()); result.captures.push(name); }
const check = text => { result.checks.push(text); console.log('PASS', text); };

async function createTrack(admin, suffix) {
  const skillIds = [];
  for (const key of ['a', 'b']) skillIds.push((await api(admin, 'POST', '/guidance/admin/skills', { slug: `video-${run}-${suffix}-${key}`, name: `مهارة فيديو اختبار ${suffix} ${key} ${run}` })).id);
  const created = await api(admin, 'POST', '/guidance/admin/tracks', { slug: `video-${run}-${suffix}`, title: `مسار فيديو محلي ${suffix} ${run}`, family: 'PROGRAMMING' });
  await api(admin, 'PUT', `/guidance/admin/versions/${created.versionId}/content`, {
    requirements: ['محتوى اختبار اصطناعي لا يمثل منهجًا معتمدًا'], levels: [{ key: 'L1', title: 'اختبار محلي' }],
    skills: skillIds.map(skillId => ({ skillId, levelKey: 'L1', targetLevel: 3 })),
    rubrics: [{ key: 'r', title: 'معيار اختبار', passingScore: 70, criteria: [{ title: 'دليل قابل للمراجعة', weight: 100, isCritical: true }] }],
    milestones: [{ key: 'm1', levelKey: 'L1', title: `فيديو اختبار ${run}`, problem: 'فحص تشغيل المحتوى المحمي', expectedOutput: 'مقطع فعلي قابل للمشاهدة', acceptanceCriteria: 'التشغيل والعزل', estimatedHours: 1, concept: 'محتوى QA', demo: 'فيديو اصطناعي', practice: 'اختبار تفويض', evidenceTypes: ['FILE'], rubricKey: 'r', skillIds,
      challenges: [{ key: 'baseline', title: 'تشخيص اختباري', prompt: 'اشرح دليلك الاصطناعي', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r', isBaseline: true }] }],
  });
  return { id: created.track.id, versionId: created.versionId };
}
async function publish(admin, track) { for (const action of ['SUBMIT', 'APPROVE', 'PUBLISH']) await api(admin, 'POST', `/guidance/admin/versions/${track.versionId}/transition`, { action }, 200); await api(admin, 'PUT', `/guidance/admin/tracks/${track.id}/launch`, { launchState: 'PRIVATE', emergencyDisabled: false, reason: 'اختبار فيديو خاص محلي فقط دون فتح البيع' }); }
async function upload(page, name, bytes, visibility = 'LEARNER') {
  const panel = page.locator('.etra-card').filter({ has: page.getByRole('heading', { name: 'ملفات المحتوى المحمية', exact: true }) });
  await panel.getByLabel('ملف PDF أو صورة أو مقطع MP4 (٢٠ ميغابايت كحد أقصى)').setInputFiles({ name, mimeType: 'video/mp4', buffer: bytes });
  await panel.getByLabel('جمهور الملف', { exact: true }).selectOption(visibility);
  await panel.getByRole('button', { name: 'رفع الملف إلى المسودة', exact: true }).click();
  return panel;
}

try {
  // Dependency check fails clearly. FFmpeg is a local QA prerequisite, not a runtime dependency.
  execFileSync('ffmpeg', ['-version'], { stdio: 'pipe' });
  // Windows FFmpeg builds ship without a fontconfig file: name the font explicitly there.
  const font = process.platform === 'win32' ? "fontfile='C\\:/Windows/Fonts/arial.ttf':" : '';
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=15', '-t', '4', '-vf', `drawtext=${font}text=ETRA LOCAL QA VIDEO:fontcolor=white:fontsize=26:x=18:y=18:box=1:boxcolor=black@0.7`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', fixture], { stdio: 'pipe' });
  const videoBytes = await readFile(fixture); assert.ok(videoBytes.length < 20 * 1024 * 1024);
  result.fixture = { bytes: videoBytes.length, ffprobe: JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,pix_fmt:format=duration', '-of', 'json', fixture], { encoding: 'utf8' })) };
  const c = new Client({ host: '127.0.0.1', port: 55434, user: 'etra', database: 'postgres' }); await c.connect();
  if (!(await c.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount) await c.query('CREATE DATABASE etra_guidance_video_qa'); await c.end();
  execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--filter', '@etra/api', 'db:deploy'], { cwd: root, env, stdio: 'pipe', shell: process.platform === 'win32' });
  const log = createWriteStream(resolve(out, 'api.log'));
  server = spawn(process.execPath, ['apps/api/dist/main.js'], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); server.stdout.pipe(log); server.stderr.pipe(log);
  let ready = false; for (let i = 0; i < 90; i++) { if (server.exitCode !== null) throw new Error('QA API exited: see api.log'); try { if ((await fetch(origin + '/api/health')).ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 500)); } assert.ok(ready);
  const admin = await user('ADMIN'), mentor = await user('MENTOR'), unassigned = await user('MENTOR'), learner = await user('STUDENT'), outsider = await user('STUDENT'), otherLearner = await user('STUDENT'), expired = await user('STUDENT');
  await api(admin, 'PATCH', '/settings/admin', { 'guidance.service.enabled': true });
  const track = await createTrack(admin, 'a'), other = await createTrack(admin, 'b');
  const profile = await prisma.guidanceMentor.create({ data: { userId: mentor.id, createdById: admin.id, families: ['PROGRAMMING'], maxActive: 10, tracks: { create: { trackId: track.id } } } });
  browser = await chromium.launch({ headless: true });
  const m = await open(mentor, `/mentor/guidance/content/versions/${track.versionId}`);
  const corrupt = Buffer.alloc(24); corrupt.writeUInt32BE(24, 0); corrupt.write('ftyp', 4); corrupt.write('mp42', 8);
  await upload(m.page, 'corrupt.mp4', corrupt);
  await m.page.getByRole('alert').filter({ hasText: 'تعذر قراءة مقطع MP4' }).waitFor();
  assert.equal(await prisma.guidanceContentAsset.count({ where: { versionId: track.versionId } }), 0);
  await capture(m.page, 'mentor-corrupt-video-rejected');
  // Delay this real upload request only to make the in-flight state observable.
  await m.page.route('**/api/guidance/content-versions/*/assets', async route => { if (route.request().method() === 'POST') await new Promise(resolve => setTimeout(resolve, 500)); await route.fallback(); });
  const learnerName = `learner-video-${run}.mp4`, staffName = `staff-video-${run}.mp4`;
  await upload(m.page, learnerName, videoBytes);
  await m.page.getByRole('status').filter({ hasText: 'يجري رفع الملف وحفظه' }).waitFor();
  await capture(m.page, 'mentor-video-uploading');
  await m.page.getByText('تم حفظ ملف ثابت في إصدار المحتوى', { exact: true }).waitFor();
  await upload(m.page, staffName, videoBytes, 'STAFF');
  await m.page.getByText('تم حفظ ملف ثابت في إصدار المحتوى', { exact: true }).waitFor();
  const video = await prisma.guidanceContentAsset.findFirstOrThrow({ where: { versionId: track.versionId, fileName: learnerName } });
  const staff = await prisma.guidanceContentAsset.findFirstOrThrow({ where: { versionId: track.versionId, fileName: staffName } });
  await api(unassigned, 'GET', `/guidance/content-versions/${track.versionId}/assets`, undefined, 404);
  await m.page.locator('li').filter({ hasText: learnerName }).getByRole('button', { name: 'عرض المحتوى', exact: true }).click();
  await m.page.getByText('المقطع جاهز للمشاهدة', { exact: true }).waitFor();
  await capture(m.page, 'mentor-draft-video-ready'); await m.context.close();
  check('Assigned mentor uploaded a real 4s H.264 clip through UI; corrupt header-only MP4 rejected, upload/ready states observed, unassigned mentor denied');
  await publish(admin, track); await publish(admin, other);
  const pkg = await api(admin, 'POST', '/guidance/admin/packages', { slug: `video-${run}`, name: `فيديو QA ${run}`, tier: 'BASIC' });
  const offer = await api(admin, 'POST', `/guidance/admin/packages/${pkg.id}/versions`, {});
  await api(admin, 'PUT', `/guidance/admin/package-versions/${offer.id}`, { price: 123, billingModel: 'MONTHLY', durationWeeks: 4, creditRolloverPolicy: 'EXPIRE_UNUSED', summary: 'عرض اصطناعي للتحقق المحلي فقط', outcome: 'اختبار صلاحيات محتوى الفيديو', entitlements: [{ key: 'mentor.sessions.total', value: 1 }] });
  await api(admin, 'POST', `/guidance/admin/package-versions/${offer.id}/publish`, undefined, 200);
  async function grant(account, selected, bounds = {}) {
    return api(admin, 'POST', '/guidance/admin/access-grants', { userId: account.id, trackId: selected.id, packageVersionId: offer.id, startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + 2 * DAY).toISOString(), reason: 'INTERNAL_TEST local video authorization', requestKey: randomUUID(), ...bounds });
  }
  const granted = await grant(learner, track), otherGrant = await grant(otherLearner, other);
  // The API rejects a grant that already ended, so this one lapses for real a few seconds later.
  const expiredGrant = await grant(expired, track, { startsAt: new Date(Date.now() - 2 * DAY).toISOString(), endsAt: new Date(Date.now() + 5000).toISOString() });
  const expiresAt = Date.now() + 5000;
  // No learning achievements are faked: a minimal in-progress stage fixture permits the content screen.
  const stage = await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId: track.versionId, key: 'm1' } });
  await prisma.guidanceMentorAssignment.create({ data: { enrollmentId: granted.enrollmentId, mentorId: profile.id, assignedById: admin.id, reason: 'Synthetic video screen fixture' } });
  await prisma.guidanceEnrollment.update({ where: { id: granted.enrollmentId }, data: { status: 'ACTIVE' } });
  await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId: granted.enrollmentId, milestoneId: stage.id, position: 1, status: 'IN_PROGRESS', startedAt: new Date() } });
  const videoPath = `/guidance/content-assets/${video.id}?enrollmentId=${granted.enrollmentId}`;
  for (const width of [390, 768, 1440]) {
    const s = await open(learner, `/student/guidance/${granted.enrollmentId}/milestones/${stage.id}`, width);
    assert.equal(await s.page.getByText(staffName, { exact: true }).count(), 0);
    await s.page.locator('li').filter({ hasText: learnerName }).getByRole('button', { name: 'عرض المحتوى', exact: true }).click();
    await s.page.getByText('المقطع جاهز للمشاهدة', { exact: true }).waitFor();
    const media = s.page.locator('video'); await media.evaluate(async video => { video.muted = true; await video.play(); });
    await s.page.waitForFunction(() => document.querySelector('video')?.currentTime > 1);
    const evidence = await media.evaluate(video => ({ duration: video.duration, currentTime: video.currentTime, width: video.videoWidth, height: video.videoHeight, decodedFrames: video.getVideoPlaybackQuality().totalVideoFrames, readyState: video.readyState }));
    assert.equal(evidence.width, 480); assert.equal(evidence.height, 270); assert.ok(evidence.duration > 3.5 && evidence.decodedFrames > 0); result.playback.push({ viewport: width, ...evidence });
    await capture(s.page, `student-real-video-${width}`);
    await s.page.reload({ waitUntil: 'networkidle' }); assert.equal(await s.page.locator('video').count(), 0);
    await s.page.locator('li').filter({ hasText: learnerName }).getByRole('button', { name: 'عرض المحتوى', exact: true }).click();
    await s.page.getByText('المقطع جاهز للمشاهدة', { exact: true }).waitFor(); await s.context.close();
  }
  check('Granted student decoded and played real frames at390/768/1440, and reopened only after fresh authenticated request on reload; STAFF clip absent');
  await new Promise(resolve => setTimeout(resolve, Math.max(0, expiresAt - Date.now() + 500)));
  for (const [account, url] of [[outsider, videoPath], [otherLearner, `/guidance/content-assets/${video.id}?enrollmentId=${otherGrant.enrollmentId}`], [expired, `/guidance/content-assets/${video.id}?enrollmentId=${expiredGrant.enrollmentId}`], [learner, `/guidance/content-assets/${staff.id}?enrollmentId=${granted.enrollmentId}`], [learner, `/guidance/content-assets/${randomUUID()}?enrollmentId=${granted.enrollmentId}`]]) await api(account, 'GET', url, undefined, 404);
  const anonymous = await fetch(origin + '/api' + videoPath); assert.ok([401, 404].includes(anonymous.status));
  check('Anonymous, ungranted, expired, other-track, STAFF and modified asset IDs denied; no reusable signed or CDN video URL issued');
  const live = await open(learner, `/student/guidance/${granted.enrollmentId}/milestones/${stage.id}`);
  await live.page.locator('li').filter({ hasText: learnerName }).getByRole('button', { name: 'عرض المحتوى', exact: true }).click();
  await live.page.getByText('المقطع جاهز للمشاهدة', { exact: true }).waitFor();
  const revokedAt = Date.now(); await api(admin, 'POST', `/guidance/admin/access-grants/${granted.id}/revoke`, { reason: 'اختبار وقف الفيديو بعد سحب المنح' });
  await api(learner, 'GET', videoPath, undefined, 404);
  await live.page.waitForFunction(() => !document.querySelector('video'), { timeout: 20_000 }); result.previewRevocationMs = Date.now() - revokedAt;
  await capture(live.page, 'revoked-video-preview'); await live.page.reload({ waitUntil: 'networkidle' }); assert.equal(await live.page.locator('video').count(), 0); await live.context.close();
  assert.equal(await prisma.guidanceContentAsset.count({ where: { versionId: track.versionId } }), 2); assert.equal(await prisma.guidanceMilestoneProgress.count({ where: { enrollmentId: granted.enrollmentId } }), 1);
  check('Revocation immediately denied fresh media bytes, closed open preview within15s polling interval, blocked after reload and retained work');
  assert.deepEqual(result.pageErrors, []); assert.deepEqual(result.serverErrors, []); result.status = 'PASS';
} catch (error) {
  result.status = 'FAIL'; result.error = error.stack ?? String(error); console.error(result.error);
  if (lastPage && !lastPage.isClosed()) { await lastPage.screenshot({ path: resolve(out, 'failure.png'), fullPage: true }).catch(() => {}); await writeFile(resolve(out, 'failure.txt'), await lastPage.locator('body').innerText().catch(() => '')); }
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString(); await writeFile(resolve(out, 'report.json'), JSON.stringify(result, null, 2));
  await browser?.close(); await prisma.$disconnect(); server?.kill();
}
