// فحص بصري وسلوكي لرفع ملفات الأدلة (المرحلة ٤و) على API **حقيقي**.
//
//   1) GUIDANCE_PREVIEW=true PORT=4615 node apps/api/dist/main.js
//   2) WEB_OUT_PORT=4199 node scripts/serve-web-out.mjs
//   3) DATABASE_URL=postgresql://postgres@localhost:55432/etra_platform \
//      GUIDANCE_API=http://127.0.0.1:4615 node scripts/verify-guidance-evidence.mjs
//
// ينشئ طالبة بمرحلة تقبل «مستند معماري» ومرشدها، ثم: ملف مزيّف النوع يُرفض بالعربية ← ملف
// PDF يُرفع ويُزال ← يُرفع ويدخل التسليم مع رابط commit ← الطالبة تنزّله كما رفعته ← المرشد
// ينزّله من صفحة المراجعة ← مرشد آخر لا يصل إليه، ومسودة لم تُسلَّم لا يراها الفريق.
// يحذف ما أنشأه وحده.
import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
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
const out = 'output/guidance-evidence';
await mkdir(out, { recursive: true });
const run = randomUUID().slice(0, 8);
const userIds = [];
const enrollmentIds = [];
let mentorProfile;
let browser;
let lastPage = null;
const errors = [];
const serverErrors = [];

// PDF صغير صالح البنية، وصفحة HTML تدّعي أنها PDF.
const PDF = Buffer.concat([
  Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\n'),
  Buffer.from(`% booking service architecture ${run}\n`.repeat(60)),
  Buffer.from('trailer<</Root 1 0 R>>\n%%EOF\n'),
]);
const FAKE = Buffer.from('<html><body><script>alert(1)</script></body></html>');
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');
const FILE_NAME = 'تصميم قاعدة الحجز.pdf';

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
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, locale: 'ar-SA', acceptDownloads: true });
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

/** ينزّل الملف من زرّه ويعيد بصمته — التنزيل بجلسة المستخدم لا برابط عام. */
async function downloadedSha(page, scope) {
  const [download] = await Promise.all([page.waitForEvent('download'), scope.getByRole('button', { name: 'نزّل الملف' }).click()]);
  assert.equal(download.suggestedFilename(), FILE_NAME, 'the download keeps the Arabic file name');
  return sha(await readFile(await download.path()));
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
  // مرحلة تقبل وثيقة معمارية مع commit — أولى في خطة هذه الطالبة.
  const milestone = version.milestones.find((m) => m.evidenceTypes.includes('ARCHITECTURE_DOC') && m.evidenceTypes.includes('GIT_COMMIT'));
  assert.ok(milestone, 'the demo track needs a milestone that accepts ARCHITECTURE_DOC');

  const makeUser = async (role, fullName, tag) => {
    const user = await prisma.user.create({
      data: { email: `evidence-${tag}-${run}@etra.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
    userIds.push(user.id);
    return user;
  };
  const student = await makeUser('STUDENT', `دانة طالبة الأدلة ${run}`, 'student');
  const mentor = await makeUser('MENTOR', `ماجد مرشد الأدلة ${run}`, 'mentor');
  const otherMentor = await makeUser('MENTOR', `مرشد آخر ${run}`, 'other');
  const admin = await makeUser('ADMIN', `مشرف الإرشاد ${run}`, 'admin');
  mentorProfile = await prisma.guidanceMentor.create({
    data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 5, createdById: admin.id, tracks: { create: [{ trackId: track.id }] } },
  });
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
      status: 'DIAGNOSIS',
    },
  });
  enrollmentIds.push(enrollment.id);
  await prisma.guidanceMentorAssignment.create({
    data: { enrollmentId: enrollment.id, mentorId: mentorProfile.id, reason: 'تعيين لفحص ملفات الأدلة البصري', assignedById: admin.id },
  });
  const plan = await prisma.guidancePlan.create({
    data: {
      enrollmentId: enrollment.id,
      version: 1,
      startLevelKey: version.levels[0].key,
      summary: 'نبني API الحجز بتصميم موثّق ثم نختبره تحت التزامن',
      createdById: mentor.id,
      items: { create: [{ milestoneId: milestone.id, position: 1, title: milestone.title, estimatedHours: milestone.estimatedHours, isRequired: milestone.isRequired, targetWeek: 1 }] },
    },
  });
  await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'PROPOSED', proposedAt: new Date() } });
  await call(student, 'POST', `/guidance/plans/${plan.id}/approve`, { expectedRevision: 0 });
  const milestoneApi = `/guidance/enrollments/${enrollment.id}/milestones/${milestone.id}`;
  await call(student, 'POST', `${milestoneApi}/start`, {});
  const pageUrl = `${origin}/student/guidance/${enrollment.id}/milestones/${milestone.id}`;
  const drafts = () => prisma.guidanceEvidenceFile.count({ where: { enrollmentId: enrollment.id, submissionId: null } });

  browser = await chromium.launch({ headless: true });

  /** صفّ ثانٍ بنوع «مستند معماري»: فيه حقل الرابط وحقل رفع الملف. */
  async function docRow(page) {
    await page.goto(pageUrl);
    await page.getByRole('button', { name: 'دليل آخر' }).click();
    await page.locator('#ev-type-1').selectOption('ARCHITECTURE_DOC');
    await page.locator('#ev-file-1').waitFor();
    return page.locator('.guidance-editor__row').nth(1);
  }

  // ─── الرفع والإزالة على المقاسين الصغيرين: الملف مسودة، وإزالته تعيد حقل الرفع ───
  for (const width of [390, 768]) {
    const { context, page } = await open(student, width);
    const row = await docRow(page);
    // الكود يثبته commit: لا حقل ملف في صفّه.
    assert.equal(await page.locator('#ev-file-0').count(), 0, 'a commit row takes no file');
    await page.locator('#ev-file-1').setInputFiles({ name: FILE_NAME, mimeType: 'application/pdf', buffer: PDF });
    await row.getByText(FILE_NAME).waitFor();
    await row.getByRole('button', { name: 'أزل الملف' }).waitFor();
    assert.equal(await page.locator('#ev-url-1').count(), 0, 'the link field gives way to the uploaded file');
    assert.equal(await drafts(), 1);
    await capture(page, 'student-file-uploaded', width);
    await row.getByRole('button', { name: 'أزل الملف' }).click();
    await page.locator('#ev-file-1').waitFor();
    await page.locator('#ev-url-1').waitFor();
    assert.equal(await drafts(), 0, 'removing the file deletes the draft');
    await context.close();
  }

  // ─── ١٤٤٠: ملف مزيّف يُرفض بالعربية، ثم الرفع والتسليم والتنزيل ───
  let submissionId;
  {
    const { context, page } = await open(student, 1440);
    const row = await docRow(page);
    // صفحة HTML باسم PDF: الخادم يقرأ المحتوى لا الاسم.
    await page.locator('#ev-file-1').setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: FAKE });
    await row.getByRole('alert').filter({ hasText: 'الصيغ المقبولة: PDF أو PNG أو JPG أو WEBP' }).waitFor();
    assert.equal(await drafts(), 0, 'a refused file is not stored');
    await capture(page, 'student-file-refused', 1440);
    // وصيغة لا تُقبل تُرفض قبل الرفع.
    await page.locator('#ev-file-1').setInputFiles({ name: 'work.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\u0003\u0004') });
    await row.getByRole('alert').filter({ hasText: 'الصيغ المقبولة' }).waitFor();

    await page.locator('#ev-file-1').setInputFiles({ name: FILE_NAME, mimeType: 'application/pdf', buffer: PDF });
    await row.getByText(FILE_NAME).waitFor();
    assert.equal(await row.getByRole('alert').count(), 0, 'the error clears after a good upload');
    await page.locator('#ev-url-0').fill('https://github.com/dana/booking');
    await page.locator('#ev-sha-0').fill('4be19c07aa2');
    await capture(page, 'student-file-uploaded', 1440);
    await page.getByRole('button', { name: 'سلّم المرحلة' }).click();
    await page.getByText(/سُلّمت المرحلة/).waitFor();
    const attempt = page.locator('.guidance-admin__list li', { hasText: FILE_NAME }).first();
    await attempt.getByRole('button', { name: 'نزّل الملف' }).waitFor();
    await capture(page, 'student-file-submitted', 1440);
    assert.equal(await downloadedSha(page, attempt), sha(PDF), 'the student downloads the bytes she uploaded');
    await context.close();
  }
  const submission = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: enrollment.id, kind: 'MILESTONE' } });
  submissionId = submission.id;
  const stored = submission.evidence.find((e) => e.file);
  assert.equal(stored.file.sha256, sha(PDF), 'the submission snapshot carries the file hash');
  assert.equal(stored.file.name, FILE_NAME);
  assert.equal(await drafts(), 0, 'the file is attached, not a draft');
  {
    const { context, page } = await open(student, 390);
    await page.goto(pageUrl);
    await page.locator('.guidance-admin__list li', { hasText: FILE_NAME }).first().waitFor();
    await capture(page, 'student-file-submitted', 390);
    await context.close();
  }

  // ─── المرشد: الملف في صفحة المراجعة، وينزّله كما رُفع ───
  for (const width of [390, 768, 1440]) {
    const { context, page } = await open(mentor, width);
    await page.goto(`${origin}/mentor/guidance/reviews/${submissionId}`);
    const item = page.locator('.guidance-admin__list li', { hasText: FILE_NAME }).first();
    await item.getByRole('button', { name: 'نزّل الملف' }).waitFor();
    await item.getByText('مستند معماري', { exact: false }).waitFor();
    await capture(page, 'mentor-review-file', width);
    if (width === 1440) assert.equal(await downloadedSha(page, item), sha(PDF), 'the mentor downloads the same bytes');
    await context.close();
  }

  // ─── العزل: مرشد آخر، ومسودة لم تُسلَّم، والتسليم ثابت ───
  const fileId = stored.file.id;
  assert.equal((await raw(otherMentor, 'GET', `/guidance/mentor/evidence-files/${fileId}`)).status, 404, 'a mentor who is not assigned');
  assert.equal((await raw(admin, 'GET', `/guidance/mentor/evidence-files/${fileId}`)).status, 200, 'the admin reads a submitted file');
  assert.equal((await raw(student, 'DELETE', `/guidance/evidence-files/${fileId}`)).status, 409, 'a submitted file cannot be removed');
  const form = new FormData();
  form.append('file', new Blob([PDF], { type: 'application/pdf' }), 'draft.pdf');
  const draftResponse = await fetch(`${api}/api/guidance/enrollments/${enrollment.id}/evidence-files`, { method: 'POST', headers: { authorization: `Bearer ${sign(student)}` }, body: form });
  assert.equal(draftResponse.status, 201);
  const draft = (await draftResponse.json()).data;
  assert.equal((await raw(mentor, 'GET', `/guidance/mentor/evidence-files/${draft.id}`)).status, 404, 'the mentor does not see a draft');
  assert.equal((await raw(student, 'GET', `/guidance/evidence-files/${draft.id}`)).status, 200, 'the owner reads her draft');
  const headers = (await raw(student, 'GET', `/guidance/evidence-files/${fileId}`)).headers;
  assert.match(headers.get('content-disposition') ?? '', /^attachment;/);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');

  assert.deepEqual(errors, [], `page errors:\n${errors.join('\n')}`);
  assert.deepEqual(serverErrors, [], `API 5xx:\n${serverErrors.join('\n')}`);
  console.log(`✔ guidance evidence files verified (content-sniffed upload, removal, submission snapshot, student and mentor download, draft privacy, isolation) — screenshots in ${out}/`);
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
