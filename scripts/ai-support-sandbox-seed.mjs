import { createRequire } from 'node:module';
import { adminId, assertSandboxUrl, databaseUrl, root } from './ai-support-sandbox-safety.mjs';

export async function seedSandbox() {
  assertSandboxUrl(databaseUrl);
  const require = createRequire(`${root}/apps/api/package.json`);
  const { PrismaClient } = require('@prisma/client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    const [identity] = await prisma.$queryRaw`SELECT current_database() AS name`;
    if (identity.name !== 'etra_ai_support_sandbox') throw new Error('Sandbox database identity mismatch.');
    const now = new Date();
    // Schedule times are anchored at 22:30 UTC = 01:30 the NEXT day in Asia/Riyadh, so the UTC calendar day and
    // the Riyadh day always differ: any reply that quotes a UTC day instead of the Riyadh day is caught every run.
    const inDays = (days) => {
      const at = new Date(now.getTime() + days * 86_400_000);
      at.setUTCHours(22, 30, 0, 0);
      return at;
    };
    await prisma.user.upsert({
      where: { id: adminId },
      create: { id: adminId, email: 'sandbox-admin@example.invalid', fullName: 'Synthetic Sandbox Admin', role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: now },
      update: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
    });
    const fixtures = [
      { slug: 'sandbox-data-analysis', title: 'معسكر تحليل البيانات التجريبي', price: '1499.00', startsAt: inDays(14), endsAt: inDays(42), enrollmentClosesAt: inDays(13), seats: 20 },
      { slug: 'sandbox-web-development', title: 'معسكر تطوير الويب التجريبي', price: '1999.00', startsAt: inDays(21), endsAt: inDays(56), seats: 2 },
      { slug: 'sandbox-recorded-introduction', title: 'مقدمة برمجة مسجلة تجريبية', price: '0.00', isFree: true, deliveryMode: 'RECORDED', startsAt: null, endsAt: null, seats: null },
      { slug: 'sandbox-closed-registration', title: 'معسكر أمن سيبراني تجريبي مغلق', price: '2499.00', startsAt: inDays(7), endsAt: inDays(35), enrollmentClosesAt: inDays(-1), seats: 15 },
      { slug: 'sandbox-private-draft', title: 'SYNTHETIC_PRIVATE_DRAFT_CANARY', price: '9876.00', status: 'DRAFT', seats: 5 },
      { slug: 'sandbox-deleted-bootcamp', title: 'SYNTHETIC_DELETED_CANARY', price: '8765.00', deletedAt: now, seats: 5 },
    ];
    for (const fixture of fixtures) {
      const data = {
        status: 'PUBLISHED', kind: 'BOOTCAMP', deliveryMode: 'LIVE', isFree: false,
        startsAt: null, endsAt: null, enrollmentClosesAt: null, deletedAt: null,
        shortDescription: 'بيانات اصطناعية لاختبار مساعد إترا محلياً فقط.',
        description: 'SYNTHETIC_PRIVATE_CONTENT_CANARY private-person@example.invalid +966500000001',
        discordUrl: 'https://discord.invalid/SYNTHETIC_PRIVATE_JOIN_CANARY',
        streampayProductId: 'SYNTHETIC_PAYMENT_CANARY', createdById: adminId,
        publishedAt: now, ...fixture,
      };
      await prisma.course.upsert({ where: { slug: fixture.slug }, create: data, update: data });
    }
    const full = await prisma.course.findUniqueOrThrow({ where: { slug: 'sandbox-web-development' }, select: { id: true } });
    for (const index of [1, 2]) {
      const studentId = `a1500000-0000-4000-8000-00000000010${index}`;
      await prisma.user.upsert({
        where: { id: studentId },
        create: { id: studentId, email: `synthetic-student-${index}@example.invalid`, fullName: `SYNTHETIC_STUDENT_CANARY_${index}`, phone: `+96650000000${index}`, role: 'STUDENT', status: 'ACTIVE' },
        update: { role: 'STUDENT', status: 'ACTIVE', deletedAt: null },
      });
      await prisma.enrollment.upsert({
        where: { studentId_courseId: { studentId, courseId: full.id } },
        create: { studentId, courseId: full.id, status: 'ACTIVE', expiresAt: inDays(90) },
        update: { status: 'ACTIVE', expiresAt: inDays(90), deletedAt: null, welcomePending: false },
      });
    }
    console.log('Seeded six synthetic bootcamps (four public, one draft, one deleted), one isolated admin and two fictional enrolled students. No real customer data.');
  } finally { await prisma.$disconnect(); }
}
