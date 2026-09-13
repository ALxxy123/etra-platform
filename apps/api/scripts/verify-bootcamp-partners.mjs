#!/usr/bin/env node
/**
 * تحقّق حيّ من شركاء المعسكرات عبر HTTP حقيقي.
 *
 *   pnpm --filter @etra/api build && pnpm build:web
 *   DATABASE_URL='postgresql://…' node apps/api/scripts/verify-bootcamp-partners.mjs [--keep]
 *
 * يشغّل `dist/main.js` خادماً فعلياً (حرّاس المصادقة والأدوار، والمُحقِّق،
 * وحقن الوسوم في HTML) ويزرع البيانات بالبادئة `partnerverify-`، ثم يسلك
 * المسار كاملاً: إنشاء شريك ⇒ ربطه بمعسكر ⇒ ظهوره للزائر والطالب ⇒ المرشد
 * لا يمسّه ⇒ وسوم المشاركة ⇒ الشهادة تُجمِّده ⇒ الأرشفة لا تغيّرها.
 *
 * ⚠️ لقاعدة تطوير أو رمية وحدها. `--keep` يُبقي البيانات للفحص البصري.
 */

import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('✖ DATABASE_URL مطلوب.');
  process.exit(1);
}

const KEEP = process.argv.includes('--keep');
const PREFIX = 'partnerverify-';
const PORT = Number(process.env.VERIFY_PORT ?? 4199);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = process.env.JWT_ACCESS_SECRET ?? 'verify-bootcamp-partners-secret';
const here = dirname(fileURLToPath(import.meta.url));

const checks = [];
function check(label, condition, detail = '') {
  checks.push({ label, ok: Boolean(condition) });
  console.log(`${condition ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const jwt = new JwtService({ secret: SECRET });
const token = (user) =>
  jwt.sign(
    { sub: user.id, email: user.email, role: user.role, fullName: user.fullName, sessionVersion: user.sessionVersion },
    { expiresIn: '1h' },
  );

async function call(method, path, { as, body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(as ? { authorization: `Bearer ${token(as)}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* HTML أو PDF */
  }
  return { status: response.status, data: json?.data ?? json, text, response };
}

async function waitForServer(child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`الخادم خرج مبكراً (${child.exitCode})`);
    try {
      const res = await fetch(`${BASE}/robots.txt`);
      if (res.ok) return;
    } catch {
      /* لم يستمع بعد */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('لم يستمع الخادم خلال دقيقة');
}

async function cleanup() {
  const courses = await prisma.course.findMany({ where: { slug: { startsWith: PREFIX } }, select: { id: true } });
  const courseIds = courses.map((c) => c.id);
  await prisma.certificate.deleteMany({ where: { courseId: { in: courseIds } } });
  await prisma.payment.deleteMany({ where: { courseId: { in: courseIds } } });
  await prisma.notification.deleteMany({ where: { user: { email: { startsWith: PREFIX } } } });
  await prisma.enrollment.deleteMany({ where: { courseId: { in: courseIds } } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.partner.deleteMany({ where: { slug: { startsWith: PREFIX } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
}

async function main() {
  await cleanup();

  const [admin, mentor, student] = await Promise.all(
    [
      ['admin', 'مدير التحقّق', 'ADMIN'],
      ['mentor', 'مرشد التحقّق', 'MENTOR'],
      ['student', 'متعلّمة التحقّق', 'STUDENT'],
    ].map(([key, fullName, role]) =>
      prisma.user.create({
        data: { email: `${PREFIX}${key}@example.test`, fullName, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
      }),
    ),
  );
  const course = await prisma.course.create({
    data: {
      slug: `${PREFIX}netsec`,
      title: 'معسكر أمن الشبكات',
      shortDescription: 'من أساسيات الشبكات إلى اختبار الاختراق الأخلاقي.',
      description: 'معسكر تطبيقي مباشر.',
      kind: 'BOOTCAMP',
      status: 'PUBLISHED',
      price: 1200,
      compareAtPrice: 1800,
      seats: 30,
      mentorId: mentor.id,
      startsAt: new Date(Date.now() + 10 * 86_400_000),
      endsAt: new Date(Date.now() + 40 * 86_400_000),
      features: ['شهادة إتمام', 'مشروع تطبيقي'],
    },
  });
  const enrollment = await prisma.enrollment.create({
    data: { studentId: student.id, courseId: course.id, mentorId: mentor.id, status: 'ACTIVE' },
  });
  // الشهادة لا تصدر لمعسكر مدفوع بلا دفعة مسدّدة — الحارس نفسه في الإصدار.
  await prisma.payment.create({
    data: { userId: student.id, courseId: course.id, type: 'ONE_TIME', status: 'PAID', provider: 'MOYASAR', amount: 1200, paidAt: new Date() },
  });

  const webDist = resolve(here, '../../web/out');
  const server = spawn(process.execPath, [resolve(here, '../dist/main.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(PORT),
      JWT_ACCESS_SECRET: SECRET,
      WEB_ORIGIN: 'https://etra.sa',
      WEB_DIST: webDist,
      LIFECYCLE_MODE: 'off',
      REDIS_ENABLED: 'false',
      SNDR_API_KEY: '',
      RESEND_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => (serverLog += chunk));
  server.stderr.on('data', (chunk) => (serverLog += chunk));

  try {
    await waitForServer(server);
    check('الخادم الحقيقي يستمع', true, BASE);

    // ─────────── إنشاء الشركاء ───────────
    const denied = await call('POST', '/api/partners', { as: mentor, body: { name: 'جهة', slug: `${PREFIX}x` } });
    check('المرشد لا ينشئ شريكاً (٤٠٣)', denied.status === 403, String(denied.status));

    const uni = await call('POST', '/api/partners', {
      as: admin,
      body: {
        name: 'جامعة الملك سعود',
        slug: `${PREFIX}ksu`,
        websiteUrl: 'https://ksu.edu.sa',
        bio: 'جامعة سعودية رائدة في التعليم والبحث العلمي.',
        published: true,
      },
    });
    check('الأدمن ينشئ شريكاً منشوراً', uni.status === 201 && uni.data?.publishedAt, String(uni.status));
    const bank = await call('POST', '/api/partners', {
      as: admin,
      body: { name: 'بنك التنمية', slug: `${PREFIX}bank`, published: false },
    });
    check('وشريكاً بلا صفحة عامة', bank.status === 201 && bank.data?.publishedAt === null);

    const dup = await call('POST', '/api/partners', { as: admin, body: { name: 'مكرّر', slug: `${PREFIX}ksu` } });
    check('slug مكرّر ⇒ ٤٠٩', dup.status === 409, String(dup.status));
    const badSite = await call('POST', '/api/partners', {
      as: admin,
      body: { name: 'خبيث', slug: `${PREFIX}evil`, websiteUrl: 'javascript:alert(1)' },
    });
    check('رابط javascript: يُرفض (٤٠٠)', badSite.status === 400, String(badSite.status));

    // ─────────── الربط بالمعسكر ───────────
    const tooMany = await call('PATCH', `/api/courses/${course.id}`, {
      as: admin,
      body: {
        partners: [uni.data.id, bank.data.id, uni.data.id].map((partnerId) => ({ partnerId, type: 'PARTNERSHIP' })),
      },
    });
    check('تكرار الشريك يُرفض من المُحقِّق (٤٠٠)', tooMany.status === 400, String(tooMany.status));

    const linked = await call('PATCH', `/api/courses/${course.id}`, {
      as: admin,
      body: {
        partners: [
          { partnerId: uni.data.id, type: 'PARTNERSHIP' },
          { partnerId: bank.data.id, type: 'SPONSORSHIP' },
        ],
      },
    });
    check('الأدمن يربط شريكين بنوعين', linked.status === 200, String(linked.status));

    const mentorEdit = await call('PATCH', `/api/courses/${course.id}`, {
      as: mentor,
      body: { title: 'معسكر أمن الشبكات', partners: [] },
    });
    const rowsAfterMentor = await prisma.coursePartner.count({ where: { courseId: course.id } });
    check('المرشد يعدّل المعسكر ولا يفكّ الشركاء', mentorEdit.status === 200 && rowsAfterMentor === 2, `${mentorEdit.status}, rows=${rowsAfterMentor}`);

    // ─────────── ما يراه الزائر ───────────
    const list = await call('GET', '/api/courses/bootcamps');
    const listed = list.data?.find((b) => b.course.id === course.id);
    check('قائمة المعسكرات تحمل الشركاء بالترتيب', listed?.partners?.map((p) => p.type).join() === 'PARTNERSHIP,SPONSORSHIP');
    check('الشريك غير المنشور بلا رابط صفحة', listed?.partners?.[1]?.hasPage === false && listed?.partners?.[0]?.hasPage === true);
    check('لا أختام نشر ولا أرشفة في العرض العام', listed && !('archivedAt' in listed.partners[0]));

    const detail = await call('GET', `/api/courses/bootcamps/${course.slug}`);
    check('صفحة المعسكر تحمل الشركاء', detail.data?.partners?.length === 2);

    const page = await call('GET', `/api/partners/${PREFIX}ksu`);
    check('صفحة الشريك المنشور ومعسكراته', page.status === 200 && page.data?.bootcamps?.[0]?.course?.id === course.id);
    const hiddenPage = await call('GET', `/api/partners/${PREFIX}bank`);
    check('صفحة الشريك غير المنشور ⇒ ٤٠٤', hiddenPage.status === 404, String(hiddenPage.status));

    const html = await call('GET', `/bootcamps/${course.slug}`);
    check('og:title بصياغة الشراكة', html.text.includes('معسكر أمن الشبكات — بالشراكة مع جامعة الملك سعود · برعاية بنك التنمية'));
    const ld = html.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const parsed = ld ? JSON.parse(ld) : null;
    check('JSON-LD: Course بمقدّم وشريك وراعٍ', parsed?.['@type'] === 'Course' && parsed?.contributor?.[0]?.name === 'جامعة الملك سعود' && parsed?.sponsor?.[0]?.name === 'بنك التنمية');
    const csp = html.response.headers.get('content-security-policy') ?? '';
    check('صفحة HTML ما زالت بسياسة CSP', csp.includes('script-src'));

    const partnerHtml = await call('GET', `/partners/${PREFIX}ksu`);
    check('وسوم صفحة الشريك', partnerHtml.text.includes('جامعة الملك سعود — شركاء إترا'));
    const sitemap = await call('GET', '/sitemap.xml');
    check('خريطة الموقع: المنشور فيها وغير المنشور لا', sitemap.text.includes(`/partners/${PREFIX}ksu`) && !sitemap.text.includes(`/partners/${PREFIX}bank`));

    // ─────────── داخل حساب الطالب ───────────
    const mine = await call('GET', '/api/courses/bootcamps/mine/list', { as: student });
    check('«معسكراتي» تحمل الشركاء', mine.data?.[0]?.partners?.length === 2);
    const enrolled = await call('GET', `/api/courses/bootcamps/${course.id}/enrolled`, { as: student });
    check('صفحة المعسكر للمشترك تحمل الشركاء', enrolled.data?.partners?.length === 2, String(enrolled.status));
    const myCourses = await call('GET', '/api/enrollments/my-courses', { as: student });
    const card = myCourses.data?.[0]?.course;
    check('بطاقة الرئيسية: الاسم والنوع وحدهما', card?.partners?.[0]?.partner?.name === 'جامعة الملك سعود' && !('bio' in (card?.partners?.[0]?.partner ?? {})));

    // ─────────── الشهادة تُجمِّد الشراكة ───────────
    const issued = await call('POST', '/api/certificates/admin/issue', { as: admin, body: { enrollmentId: enrollment.id } });
    check('إصدار الشهادة', issued.status === 201 || issued.status === 200, String(issued.status));
    const certificate = await prisma.certificate.findUnique({ where: { enrollmentId: enrollment.id } });
    check('اللقطة مجمّدة في الشهادة', Array.isArray(certificate?.partnersSnapshot) && certificate.partnersSnapshot.length === 2);

    const pdf = await fetch(`${BASE}/api/certificates/document/${certificate.verificationCode}/pdf`);
    const pdfBytes = Buffer.from(await pdf.arrayBuffer());
    check('PDF الشهادة يُولَّد', pdf.status === 200 && pdfBytes.subarray(0, 5).toString() === '%PDF-', `${pdfBytes.length} bytes`);
    if (KEEP) {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(resolve(process.env.VERIFY_OUT ?? '.', 'partner-certificate.pdf'), pdfBytes);
    }

    // ─────────── الأرشفة ───────────
    const archived = await call('POST', `/api/partners/${uni.data.id}/archive`, { as: admin });
    check('أرشفة الشريك', archived.status === 200 && archived.data?.archivedAt);
    const afterArchive = await call('GET', `/api/courses/bootcamps/${course.slug}`);
    check('المؤرشف يبقى على معسكره بلا رابط صفحة', afterArchive.data?.partners?.[0]?.name === 'جامعة الملك سعود' && afterArchive.data?.partners?.[0]?.hasPage === false);
    const archivedPage = await call('GET', `/api/partners/${PREFIX}ksu`);
    check('صفحة المؤرشف ⇒ ٤٠٤', archivedPage.status === 404);
    const verify = await call('GET', `/api/certificates/verify/${certificate.verificationCode}`);
    check('التحقّق من الشهادة ما زال يعرض الشراكة كما صدرت', verify.data?.partners?.[0]?.name === 'جامعة الملك سعود');
    const resave = await call('PATCH', `/api/courses/${course.id}`, {
      as: admin,
      body: {
        partners: [
          { partnerId: uni.data.id, type: 'PARTNERSHIP' },
          { partnerId: bank.data.id, type: 'SPONSORSHIP' },
        ],
      },
    });
    check('حفظ المعسكر بشريكه المؤرشف القائم مقبول', resave.status === 200, String(resave.status));

    const other = await prisma.course.create({
      data: { slug: `${PREFIX}other`, title: 'معسكر آخر', kind: 'BOOTCAMP', status: 'DRAFT' },
    });
    const newArchivedLink = await call('PATCH', `/api/courses/${other.id}`, {
      as: admin,
      body: { partners: [{ partnerId: uni.data.id, type: 'PARTNERSHIP' }] },
    });
    check('ربط مؤرشف بمعسكر جديد ⇒ ٤٠٠', newArchivedLink.status === 400, String(newArchivedLink.status));

    const hardDelete = await prisma.partner.delete({ where: { id: bank.data.id } }).then(
      () => false,
      () => true,
    );
    check('القاعدة تمنع حذف شريك مرتبط (Restrict)', hardDelete);

    if (KEEP) {
      // الشريك يعود منشوراً للفحص البصري.
      await call('POST', `/api/partners/${uni.data.id}/unarchive`, { as: admin });
      console.log(`\nℹ️ البيانات باقية: /bootcamps/${course.slug} · /partners/${PREFIX}ksu`);
      console.log(`   رمز أدمن: ${token(admin)}`);
      console.log(`   رمز طالب: ${token(student)}`);
    }
  } catch (error) {
    check('تشغيل التحقّق بلا استثناء', false, String(error?.stack ?? error));
    console.log(serverLog.slice(-3000));
  } finally {
    server.kill();
    if (!KEEP) {
      await cleanup();
      const left = await prisma.partner.count({ where: { slug: { startsWith: PREFIX } } });
      check('نُظّفت بيانات التحقّق', left === 0, `partners=${left}`);
    }
    await prisma.$disconnect();
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} نجح`);
  process.exit(failed.length ? 1 : 0);
}

main();
