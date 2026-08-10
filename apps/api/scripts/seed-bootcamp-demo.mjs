#!/usr/bin/env node
/**
 * معسكر تجريبي كامل لتجربة المنتج من طرف الزائر والطالب.
 *
 *   DATABASE_URL='postgresql://…' node apps/api/scripts/seed-bootcamp-demo.mjs
 *   DATABASE_URL='…' node apps/api/scripts/seed-bootcamp-demo.mjs --remove   # للحذف
 *
 * يعيش تحت apps/api لأن ESM يحلّ الحزم من موقع الملف لا من مجلّد التشغيل،
 * و@prisma/client مثبَّت هناك.
 *
 * ⚠️ بيانات **تجربة** لا محتوى تعليمي: كل ما يُنشأ يحمل البادئة `demo-` في
 * الـslug، والحذف يستهدفها وحدها فلا يمسّ أي معسكر حقيقي يرفعه فريق إترا.
 *
 * يُنشئ ثلاثة معسكرات عمداً لتظهر الحالات الثلاث في القائمة دفعةً واحدة:
 * قادم (بخصم)، وجارٍ الآن (بجلسة مباشرة)، ومنتهٍ (بتسجيلات).
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('✖ DATABASE_URL مطلوب.');
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const DEMO_PREFIX = 'demo-';
const DISCORD = 'https://discord.gg/rrM2psq7R';

const day = 24 * 60 * 60 * 1000;
const hour = 60 * 60 * 1000;
const now = Date.now();

/** الجلسات تُبنى نسبةً إلى الآن حتى تبقى الحالات صحيحة مهما تأخّر التشغيل. */
const BOOTCAMPS = [
  {
    slug: `${DEMO_PREFIX}ai-bootcamp`,
    title: 'معسكر الذكاء الاصطناعي وتعلّم الآلة',
    shortDescription: 'مسار مكثّف ٦ أيام — من أساسيات ML إلى GenAI وRAG وMLOps.',
    description:
      'ستة أيام مكثّفة تبدأ من أساسيات تعلّم الآلة وتنتهي ببناء تطبيق GenAI كامل.\n\nكل يوم جلسة مباشرة مع المرشد، وتسجيل يبقى معك بعد المعسكر، ومشروع تطبيقي تسلّمه في اليوم الأخير.',
    price: 330,
    compareAtPrice: 650,
    level: 'INTERMEDIATE',
    durationMinutes: 6 * 3 * 60,
    seats: 40,
    startsAt: new Date(now + 12 * day),
    endsAt: new Date(now + 18 * day),
    sessions: [
      { title: 'اليوم الأول — أساسيات تعلّم الآلة', at: now + 12 * day },
      { title: 'اليوم الثاني — نماذج التصنيف', at: now + 13 * day },
      { title: 'اليوم الثالث — الشبكات العصبية', at: now + 14 * day },
    ],
  },
  {
    slug: `${DEMO_PREFIX}network-bootcamp`,
    title: 'معسكر الشبكات العملي',
    shortDescription: '3 أيام مكثّفة — VLANs وOSPF وDHCP وNAT بالتطبيق الفعلي.',
    description:
      'رحلة عملية من تصميم شبكة مؤسسة كاملة، من الـVLANs حتى OSPF والخدمات الأساسية.',
    price: 35,
    compareAtPrice: 70,
    level: 'BEGINNER',
    durationMinutes: 3 * 3 * 60,
    seats: 25,
    // بدأ أمس وينتهي بعد يومين، وجلسة اليوم مباشرة الآن
    startsAt: new Date(now - day),
    endsAt: new Date(now + 2 * day),
    sessions: [
      { title: 'اليوم الأول — VLANs', at: now - day, done: true },
      { title: 'اليوم الثاني — OSPF (مباشر الآن)', at: now - 0.5 * hour },
      { title: 'اليوم الثالث — NAT وDHCP', at: now + day },
    ],
  },
  {
    slug: `${DEMO_PREFIX}data-bootcamp`,
    title: 'معسكر إترا للتحليل الذكي للبيانات',
    shortDescription: '6 أيام تدريبية + يوم لعرض المشاريع — Excel وPython والذكاء الاصطناعي.',
    description: 'معسكر منتهٍ — الشراء الآن يمنحك التسجيلات والمواد كاملةً.',
    price: 350,
    compareAtPrice: 575,
    level: 'BEGINNER',
    durationMinutes: 7 * 3 * 60,
    seats: null,
    startsAt: new Date(now - 30 * day),
    endsAt: new Date(now - 20 * day),
    sessions: [
      {
        title: 'اليوم الأول — Excel للتحليل',
        at: now - 30 * day,
        done: true,
        recording: 'https://files.etra.sa/demo/session-1.mp4',
      },
      {
        title: 'اليوم الثاني — Python للبيانات',
        at: now - 29 * day,
        done: true,
        recording: 'https://files.etra.sa/demo/session-2.mp4',
      },
    ],
  },
];

async function remove() {
  const demos = await prisma.course.findMany({
    where: { slug: { startsWith: DEMO_PREFIX } },
    select: { id: true, slug: true },
  });
  for (const demo of demos) {
    await prisma.liveSession.deleteMany({ where: { courseId: demo.id } });
    await prisma.course.delete({ where: { id: demo.id } });
    console.log(`  حُذف ${demo.slug}`);
  }
  console.log(`✔ حُذفت ${demos.length} معسكرات تجريبية.`);
}

async function seed() {
  // المرشد: أول حساب بدور MENTOR، وإلا يبقى المعسكر بلا مرشد (وهذا مسموح).
  const mentor = await prisma.user.findFirst({
    where: { role: 'MENTOR', deletedAt: null },
    select: { id: true, fullName: true },
  });
  console.log(mentor ? `المرشد: ${mentor.fullName}` : 'لا مرشد — المعسكرات بلا مرشد.');

  for (const spec of BOOTCAMPS) {
    const { sessions, ...course } = spec;
    const saved = await prisma.course.upsert({
      where: { slug: course.slug },
      create: {
        ...course,
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        language: 'ar',
        isFree: false,
        discordUrl: DISCORD,
        ...(mentor ? { mentor: { connect: { id: mentor.id } } } : {}),
      },
      update: {
        ...course,
        status: 'PUBLISHED',
        discordUrl: DISCORD,
        ...(mentor ? { mentor: { connect: { id: mentor.id } } } : {}),
      },
    });

    // الجلسات تحتاج مرشداً (حقل إلزامي) — تُتخطّى بلا واحد.
    if (mentor) {
      await prisma.liveSession.deleteMany({ where: { courseId: saved.id } });
      for (const session of sessions) {
        await prisma.liveSession.create({
          data: {
            mentorId: mentor.id,
            courseId: saved.id,
            title: session.title,
            kind: 'GROUP',
            capacity: course.seats ?? 100,
            startAt: new Date(session.at),
            endAt: new Date(session.at + 3 * hour),
            status: session.done ? 'COMPLETED' : 'SCHEDULED',
            meetingUrl: DISCORD,
            ...(session.recording ? { recordingUrl: session.recording } : {}),
          },
        });
      }
    }
    console.log(`✔ ${saved.title} — /bootcamps/${saved.slug}`);
  }

  console.log('\nافتح https://etra.sa/bootcamps');
}

const action = process.argv.includes('--remove') ? remove : seed;
action()
  .catch((error) => {
    console.error('✖', error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
