/**
 * بذرة قاعدة بيانات إترا (idempotent).
 *
 * Prisma 7: العميل يتصل عبر driver adapter (نفس PrismaService)، لا عبر datasource.url.
 * التشغيل: cd apps/api && pnpm exec ts-node --compiler-options '{"module":"CommonJS"}' prisma/seed.ts
 */
import 'dotenv/config';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? 'admin@etra.test';
/**
 * كلمة مرور المدير تأتي من البيئة. الافتراضية للتطوير فقط —
 * وفي الإنتاج نرفض العمل بها كي لا يبقى حساب بكلمة مرور معروفة على خادم حيّ.
 */
const DEFAULT_DEV_PASSWORD = 'Admin123!';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? DEFAULT_DEV_PASSWORD;

async function main() {
  if (
    process.env.NODE_ENV === 'production' &&
    ADMIN_PASSWORD === DEFAULT_DEV_PASSWORD
  ) {
    throw new Error(
      'رفض البذر في الإنتاج بكلمة مرور المدير الافتراضية. ' +
        'اضبط SEED_ADMIN_PASSWORD (وSEED_ADMIN_EMAIL) بقيم قوية قبل التشغيل.',
    );
  }

  // 1) حساب المدير (يُعاد ضبط كلمة المرور في كل تشغيل).
  const passwordHash = await argon2.hash(ADMIN_PASSWORD);
  const admin = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    // deletedAt: null يعيد إحياء الحساب لو كان محذوفاً soft في جلسة سابقة.
    update: { passwordHash, fullName: 'مدير إترا', role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
    create: {
      email: ADMIN_EMAIL,
      passwordHash,
      fullName: 'مدير إترا',
      role: 'ADMIN',
      status: 'ACTIVE',
    },
  });
  await prisma.wallet.upsert({
    where: { userId: admin.id },
    update: {},
    create: { userId: admin.id },
  });

  // 2) تصنيف الدورات.
  const category = await prisma.category.upsert({
    where: { slug: 'programming' },
    update: { name: 'البرمجة' },
    create: { name: 'البرمجة', slug: 'programming', description: 'دورات تطوير البرمجيات' },
  });

  // 3) دورتان: مجانية منشورة + مدفوعة منشورة.
  const freeCourse = await prisma.course.upsert({
    where: { slug: 'intro-web' },
    update: { status: 'PUBLISHED', publishedAt: new Date() },
    create: {
      title: 'مقدمة في تطوير الويب',
      slug: 'intro-web',
      shortDescription: 'ابدأ رحلتك في تطوير الويب من الصفر.',
      description: 'دورة تمهيدية مجانية تغطي HTML وCSS وأساسيات JavaScript.',
      price: 0,
      isFree: true,
      level: 'BEGINNER',
      status: 'PUBLISHED',
      durationMinutes: 180,
      categoryId: category.id,
      createdById: admin.id,
      publishedAt: new Date(),
    },
  });

  await prisma.course.upsert({
    where: { slug: 'advanced-react' },
    update: { status: 'PUBLISHED', publishedAt: new Date() },
    create: {
      title: 'React المتقدّم',
      slug: 'advanced-react',
      shortDescription: 'أنماط متقدمة وأداء في React.',
      description: 'دورة مدفوعة تغطي الأنماط المتقدمة، الأداء، وإدارة الحالة في React.',
      price: 499,
      isFree: false,
      level: 'ADVANCED',
      status: 'PUBLISHED',
      durationMinutes: 600,
      categoryId: category.id,
      createdById: admin.id,
      publishedAt: new Date(),
    },
  });

  // 4) بنية محتوى للدورة المجانية (تُنشأ مرة واحدة فقط للحفاظ على الـ idempotency).
  const existingModules = await prisma.module.count({ where: { courseId: freeCourse.id } });
  if (existingModules === 0) {
    await prisma.module.create({
      data: {
        courseId: freeCourse.id,
        title: 'الوحدة الأولى: الأساسيات',
        order: 1,
        lessons: {
          create: [
            { title: 'ما هو تطوير الويب؟', type: 'VIDEO', order: 1, durationSeconds: 600, isPreview: true, previewApprovedAt: new Date() },
            { title: 'أول صفحة HTML', type: 'VIDEO', order: 2, durationSeconds: 900 },
            { title: 'تنسيق بـ CSS', type: 'VIDEO', order: 3, durationSeconds: 1200 },
          ],
        },
      },
    });
  }

  // 5) مدونة: تصنيف + مقال منشور.
  const blogCategory = await prisma.blogCategory.upsert({
    where: { slug: 'news' },
    update: { name: 'أخبار' },
    create: { name: 'أخبار', slug: 'news', description: 'أحدث أخبار المنصة' },
  });

  await prisma.blogPost.upsert({
    where: { slug: 'welcome-etra' },
    update: { status: 'PUBLISHED', publishedAt: new Date() },
    create: {
      title: 'مرحباً بكم في منصة إترا',
      slug: 'welcome-etra',
      excerpt: 'انطلقت منصة إترا التعليمية. تعرّف على ركائزها الستّ وما تقدّمه لك.',
      // محتوى منشور فعلاً، فيلتزم التعريف المعتمد في `@etra/constants`.
      content:
        'إترا منصة سعودية للتعلّم التقني، تجمع الدورات والمعسكرات والورش والإرشاد وملخّصات «إترا Bit» والشهادات في مسار واحد متّصل. تجد في المتجر كل برنامج منشوراً بسعره ومدّته وحالة مقاعده، وتتابع تقدّمك من لوحة واحدة.',
      status: 'PUBLISHED',
      publishedAt: new Date(),
      authorId: admin.id,
      categoryId: blogCategory.id,
    },
  });

  console.log('✅ Seed complete.');
  console.log(`   Admin: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
