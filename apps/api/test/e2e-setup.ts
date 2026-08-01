import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * تشغيل تطبيق Nest حقيقي فوق قاعدة بيانات حقيقية.
 *
 * الاختبارات هنا تمرّ بكل الطبقات: HTTP → حراس → تحقق zod → خدمات → SQL.
 * لا تُحاكى إلا الشبكة الخارجية (البوابة والبريد)، فما يبقى مُختبَراً هو
 * بالضبط ما يعمل في الإنتاج.
 *
 * تحتاج `TEST_DATABASE_URL` لقاعدة **مخصّصة للاختبار** — المخطط يُعاد بناؤه
 * من الصفر عند كل تشغيل. تُتخطّى الاختبارات تلقائياً بدونه.
 */

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim();
export const hasTestDatabase = Boolean(TEST_DATABASE_URL);

export const WEBHOOK_SECRET = 'whsec_e2e_test_secret';
export const BOOTSTRAP_TOKEN = 'e2e-bootstrap-token';

/** بيئة الاختبار تُضبط قبل استيراد AppModule فيلتقطها ConfigModule. */
export function applyTestEnv(): void {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DATABASE_URL,
    MIGRATE_DATABASE_URL: TEST_DATABASE_URL,
    LEGACY_DATABASE_URL: '',
    PAYMENT_GATEWAY: 'streampay',
    STREAMPAY_API_KEY: 'e2e-key',
    STREAMPAY_API_SECRET: 'e2e-secret',
    STREAMPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ADMIN_BOOTSTRAP_TOKEN: BOOTSTRAP_TOKEN,
    JWT_ACCESS_SECRET: 'e2e-access-secret-e2e-access-secret-32',
    JWT_REFRESH_SECRET: 'e2e-refresh-secret-e2e-refresh-secret-32',
    WEB_ORIGIN: 'http://localhost:3000',
    API_PUBLIC_URL: 'http://localhost:4000/api',
    REDIS_ENABLED: 'false',
    RESEND_API_KEY: '',
    MAIL_WEBHOOK_URL: '',
  });
}

/** يبني المخطط في قاعدة الاختبار من الصفر (أسرع وأنظف من تشغيل الهجرات). */
export function resetTestSchema(): void {
  // `--url` صريح: prisma.config.ts يقرأ MIGRATE_DATABASE_URL/DATABASE_URL من
  // البيئة و`.env`، والاعتماد عليها يعني أن خطأً في التصدير قد يوجّه
  // `--force-reset` إلى قاعدة الإنتاج. الرابط هنا لا يأتي إلا من TEST_DATABASE_URL.
  execFileSync(
    'npx',
    [
      'prisma',
      'db',
      'push',
      '--force-reset',
      '--accept-data-loss',
      '--url',
      TEST_DATABASE_URL!,
    ],
    {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'pipe',
      shell: process.platform === 'win32',
    },
  );
}

export async function createTestApp(): Promise<{
  app: INestApplication;
  prisma: PrismaService;
}> {
  // استيراد كسول مقصود: تحميل AppModule يشغّل تحقق متغيّرات البيئة فوراً.
  // الاستيراد الساكن كان يحدث قبل applyTestEnv() (فيفشل التحقق) وحتى عند
  // تخطّي الملف بلا TEST_DATABASE_URL (فيُسقط تشغيل الاختبارات كله).
  const [
    { AppModule },
    { AllExceptionsFilter },
    { TransformInterceptor },
    { PrismaService },
  ] = await Promise.all([
    import('../src/app.module'),
    import('../src/common/filters/all-exceptions.filter'),
    import('../src/common/interceptors/transform.interceptor'),
    import('../src/database/prisma/prisma.service'),
  ]);

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  // نفس تركيب main.ts فيما يخصّ المسار المالي: بادئة /api، الجسم الخام
  // لتوقيع الـwebhook، ومغلّف الاستجابة {success, data}.
  const app = moduleRef.createNestApplication({ rawBody: true });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());
  await app.init();

  return { app, prisma: app.get(PrismaService) };
}

/** ترويسة توقيع StreamPay الحقيقية: `t=<ثوانٍ>,v1=<hmac(t.body)>`. */
export function signWebhook(rawBody: string, secret = WEBHOOK_SECRET): string {
  const t = Math.floor(Date.now() / 1000).toString();
  const v1 = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

/** يفكّ مغلّف TransformInterceptor. */
export function unwrap<T>(body: unknown): T {
  return (body as { data: T }).data;
}
