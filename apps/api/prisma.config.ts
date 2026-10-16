import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { assertPreviewDatabaseIsolation } from './scripts/check-startup-env.mjs';

// Prisma executes before Nest on startup. Check owner/import/shadow URLs too,
// before any migration can touch a database outside the preview allowlist.
assertPreviewDatabaseIsolation(process.env);

/**
 * Prisma 7 config — بديل `datasource.url` في schema.prisma وبديل مفتاح `prisma`
 * في package.json. يُحمّل `.env` يدوياً لأن prisma.config.ts لا يحمّله تلقائياً.
 *
 * الهجرات تحتاج صلاحية DDL، بينما التطبيق وقت التشغيل يتصل بدور مقيّد لا يملكها
 * (تقليل أثر أي اختراق). لذا تُقرأ الهجرات من MIGRATE_DATABASE_URL إن وُجد،
 * وإلا تعود إلى DATABASE_URL كما كانت — Prisma 7 لا يدعم directUrl هنا.
 */
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    seed: `ts-node --compiler-options {"module":"CommonJS"} prisma/seed.ts`,
  },
  datasource: {
    // متغيّر مضبوط بقيمة فارغة يعني «غير مستخدم» — لوحات النشر لا تسمح بحذف
    // متغيّر، فالتفريغ هو طريقة تعطيله. لذا || لا ?? (?? يمرّر "" فتفشل الهجرة).
    url: process.env.MIGRATE_DATABASE_URL?.trim() || process.env.DATABASE_URL,
    // قاعدة ظلّ للتطوير فقط: يطلبها `prisma migrate dev` و`migrate diff
    // --from-migrations` لإعادة تشغيل الهجرات على قاعدة نظيفة والمقارنة بالمخطط.
    // تبقى undefined على الإنتاج حيث لا يُشغَّل إلا `migrate deploy` الذي لا
    // يحتاجها — وهذا مقصود: لا نريد بيانات اعتماد قاعدة إضافية على الإنتاج.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL?.trim() || undefined,
  },
});
