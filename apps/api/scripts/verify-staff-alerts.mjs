#!/usr/bin/env node
/**
 * تحقّق حيّ من تنبيهات الفريق عند انضمام مشترك جديد.
 *
 *   pnpm --filter @etra/api build
 *   DATABASE_URL='postgresql://…' node apps/api/scripts/verify-staff-alerts.mjs
 *
 * يشغّل سياق Nest كاملاً على القاعدة المعطاة — فيُختبر ربط الوحدات واستعلامات
 * Prisma وقوالب البريد معاً، لا خدمةٌ معزولة بمحاكيات.
 *
 * البريد يُلتقط بخادم محلي عبر `MAIL_WEBHOOK_URL`، فلا رسالة تخرج إلى صندوق
 * حقيقي. والبيانات المزروعة كلها بالبادئة `staffalert-` وتُحذف في النهاية —
 * يُتحقق من الحذف بالعدّ لا بالافتراض.
 */

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('✖ DATABASE_URL مطلوب.');
  process.exit(1);
}

const PREFIX = 'staffalert-';
const PORT = 8099;
const captured = [];

const mailbox = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    try {
      captured.push(JSON.parse(body));
    } catch {
      captured.push({ parseError: body.slice(0, 200) });
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});

const checks = [];
function check(label, condition, detail = '') {
  checks.push({ label, ok: Boolean(condition), detail });
  console.log(`${condition ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  await new Promise((resolve) => mailbox.listen(PORT, '127.0.0.1', resolve));

  // البيئة تُضبط قبل تحميل الوحدة: `ConfigModule` يقرأها عند الإقلاع.
  process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${PORT}/mail`;
  process.env.STAFF_ALERTS = 'on';
  process.env.STAFF_ALERT_EMAILS = 'ops@etra.test';
  process.env.LIFECYCLE_MODE = 'off';
  delete process.env.SNDR_API_KEY;
  delete process.env.RESEND_API_KEY;
  process.env.JWT_ACCESS_SECRET ??= 'verify-staff-alerts-secret-key';

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../dist/app.module.js');
  const { StaffAlertsService } = await import('../dist/modules/staff-alerts/staff-alerts.service.js');
  const { PrismaService } = await import('../dist/database/prisma/prisma.service.js');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  const alerts = app.get(StaffAlertsService);
  check('وحدة التنبيهات تُحلّ من حاوية Nest', Boolean(alerts));

  const ids = { admin: null, mentor: null, student: null, course: null, enrollment: null };
  try {
    const admin = await prisma.user.create({
      data: {
        email: `${PREFIX}admin@example.test`,
        fullName: 'مدير التحقّق',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });
    const mentor = await prisma.user.create({
      data: {
        email: `${PREFIX}mentor@example.test`,
        fullName: 'مرشد التحقّق',
        role: 'MENTOR',
        status: 'ACTIVE',
      },
    });
    const student = await prisma.user.create({
      data: {
        email: `${PREFIX}student@example.test`,
        fullName: 'متعلّم التحقّق',
        phone: '0512345678',
        role: 'STUDENT',
        status: 'ACTIVE',
      },
    });
    const course = await prisma.course.create({
      data: {
        slug: `${PREFIX}camp`,
        title: 'معسكر التحقّق من التنبيهات',
        description: 'بيانات تحقّق تُحذف بعد التشغيل.',
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        price: 1499,
        seats: 10,
        mentorId: mentor.id,
        startsAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });
    const enrollment = await prisma.enrollment.create({
      data: { studentId: student.id, courseId: course.id, mentorId: mentor.id, status: 'ACTIVE' },
    });
    Object.assign(ids, {
      admin: admin.id,
      mentor: mentor.id,
      student: student.id,
      course: course.id,
      enrollment: enrollment.id,
    });

    // ─────────── الجولة الأولى: منحة (لا دفعة، فالمفتاح من معرّف المنحة) ───────────
    const grantId = randomUUID();
    await alerts.enrollmentActivated({
      enrollmentId: enrollment.id,
      joinMethod: 'GRANT',
      sourceId: grantId,
    });

    const to = captured.map((message) => message.to);
    check('وصل بريد الأدمن', to.includes(`${PREFIX}admin@example.test`));
    check('وصل بريد المرشد', to.includes(`${PREFIX}mentor@example.test`));
    check('وصل البريد التشغيلي الإضافي', to.includes('ops@etra.test'));
    check('لم يُرسل شيء للمتعلّم', !to.includes(`${PREFIX}student@example.test`));

    const adminMail = captured.find((m) => m.to === `${PREFIX}admin@example.test`);
    const mentorMail = captured.find((m) => m.to === `${PREFIX}mentor@example.test`);
    check('العنوان يحمل اسم المعسكر', adminMail?.subject?.includes('معسكر التحقّق من التنبيهات'));
    check('المتن يحمل اسم المشترك وبريده', adminMail?.text?.includes('متعلّم التحقّق') && adminMail?.text?.includes(`${PREFIX}student@example.test`));
    check('المقاعد المتبقية محسوبة (١٠ − ١ = ٩)', adminMail?.text?.includes('٩'), adminMail?.text?.match(/المقاعد المتبقية: .*/)?.[0]);
    check('المنحة موصوفة منحةً لا بيعاً', adminMail?.text?.includes('مقعد ممنوح'));
    check('لا مبلغ في بريد المنحة', !adminMail?.text?.includes('المبلغ:'));
    check('جوال المشترك للأدمن وحده', adminMail?.text?.includes('0512345678') && !mentorMail?.text?.includes('0512345678'));
    check('زرّ الأدمن يفتح لوحة المعسكر', adminMail?.html?.includes(`/admin/bootcamps/${course.id}`));
    check('زرّ المرشد يفتح ملف المتعلّم', mentorMail?.html?.includes(`/mentor/students/${student.id}`));

    const notifications = await prisma.notification.count({
      where: { dedupeKey: { startsWith: `staff-alert:enrollment:${enrollment.id}:${grantId}:` } },
    });
    check('إشعار داخل المنصة لكل مستلم له حساب (أدمن + مرشد)', notifications === 2, `العدد ${notifications}`);

    // ─────────── الجولة الثانية: نفس الحدث — لا تكرار ───────────
    const before = captured.length;
    await alerts.enrollmentActivated({
      enrollmentId: enrollment.id,
      joinMethod: 'GRANT',
      sourceId: grantId,
    });
    check('إعادة الحدث نفسه لا تُرسل شيئاً', captured.length === before, `${captured.length - before} رسالة زائدة`);

    // ─────────── الجولة الثالثة: حدث مصدر مختلف يُنبّه من جديد ───────────
    await alerts.enrollmentActivated({
      enrollmentId: enrollment.id,
      joinMethod: 'GRANT',
      sourceId: randomUUID(),
    });
    check('حدث مصدر جديد يُنبّه من جديد', captured.length > before, `${captured.length - before} رسالة`);

    // ─────────── الشراء: المبلغ والكوبون يُقرآن من الدفعة ───────────
    captured.length = 0;
    const payment = await prisma.payment.create({
      data: {
        userId: student.id,
        courseId: course.id,
        type: 'ONE_TIME',
        status: 'PAID',
        amount: 1299,
        currency: 'SAR',
        paidAt: new Date(),
      },
    });
    await alerts.enrollmentActivated({ enrollmentId: enrollment.id, joinMethod: 'PURCHASE' });
    const paidMail = captured.find((m) => m.to === `${PREFIX}admin@example.test`);
    const paidMentorMail = captured.find((m) => m.to === `${PREFIX}mentor@example.test`);
    check('بريد الشراء يحمل المبلغ المدفوع', paidMail?.text?.includes('1299.00 SAR'));
    check('بريد المرشد لا يحمل المبلغ', paidMentorMail && !paidMentorMail.text.includes('1299.00'));
    check(
      'مفتاح منع التكرار مبنيّ على الدفعة',
      (await prisma.notification.count({
        where: { dedupeKey: { startsWith: `staff-alert:enrollment:${enrollment.id}:${payment.id}:` } },
      })) === 2,
    );

    // ─────────── اشتراك المنصة: الأدمن وحدهم ───────────
    captured.length = 0;
    const subscription = await prisma.subscription.create({
      data: {
        userId: student.id,
        plan: 'YEARLY',
        status: 'ACTIVE',
        amount: 899,
        currency: 'SAR',
        startedAt: new Date(),
        currentPeriodEnd: new Date(Date.now() + 365 * 86_400_000),
      },
    });
    await alerts.subscriptionActivated(subscription.id);
    const subTo = captured.map((m) => m.to);
    check('اشتراك المنصة يصل الأدمن', subTo.includes(`${PREFIX}admin@example.test`));
    check('اشتراك المنصة لا يصل المرشد', !subTo.includes(`${PREFIX}mentor@example.test`));
    check(
      'بريد الاشتراك يسمّي الباقة والمبلغ',
      captured[0]?.subject?.includes('الباقة السنوية') && captured[0]?.text?.includes('899.00 SAR'),
    );
    const beforeSub = captured.length;
    await alerts.subscriptionActivated(subscription.id);
    check('إعادة تسوية الاشتراك لا تكرّر التنبيه', captured.length === beforeSub);

    // ─────────── مفتاح الإيقاف ───────────
    const offAlerts = new StaffAlertsService(
      prisma,
      { get: (key) => (key === 'STAFF_ALERTS' ? 'off' : undefined) },
      app.get(StaffAlertsService).mail ?? { isConfigured: true, send: async () => true },
      { create: async () => ({}) },
    );
    const beforeOff = captured.length;
    await offAlerts.enrollmentActivated({ enrollmentId: enrollment.id, joinMethod: 'PURCHASE' });
    check('STAFF_ALERTS=off يوقف كل شيء', captured.length === beforeOff);
  } finally {
    // التنظيف: الإشعارات تُحذف تتابعياً مع المستخدم، والتسجيل مع الدورة.
    await prismaCleanup(app);
    await app.close();
    await new Promise((resolve) => mailbox.close(resolve));
  }

  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} تحقّق ناجح.`);
  process.exit(failed.length ? 1 : 0);
}

async function prismaCleanup(app) {
  const { PrismaService } = await import('../dist/database/prisma/prisma.service.js');
  const prisma = app.get(PrismaService);
  await prisma.payment.deleteMany({ where: { user: { email: { startsWith: PREFIX } } } });
  await prisma.subscription.deleteMany({ where: { user: { email: { startsWith: PREFIX } } } });
  await prisma.enrollment.deleteMany({ where: { course: { slug: { startsWith: PREFIX } } } });
  await prisma.course.deleteMany({ where: { slug: { startsWith: PREFIX } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
  const leftovers =
    (await prisma.user.count({ where: { email: { startsWith: PREFIX } } })) +
    (await prisma.course.count({ where: { slug: { startsWith: PREFIX } } }));
  check('حُذفت كل بيانات التحقّق', leftovers === 0, `متبقٍّ ${leftovers}`);
}

main().catch(async (error) => {
  console.error('✖ تعثّر التحقّق:', error);
  process.exit(1);
});
