import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { vi } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { configureRequestBodyParsing } from '../src/config/request-body';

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

/*
 * التخطّي بلا قاعدة مقصودٌ محلياً، لكنه في وظيفة e2e بـCI خطأ إعداد: ضياع
 * المتغيّر هناك كان يُمرّر كل اختبارات التكامل «خضراء» وهي لم تعمل أصلاً.
 * الوظيفة تضبط `REQUIRE_E2E_DATABASE=1`، فيفشل كل ملف e2e بدل أن يُتخطّى.
 */
if (!hasTestDatabase && process.env.REQUIRE_E2E_DATABASE === '1') {
  throw new Error(
    'REQUIRE_E2E_DATABASE=1 لكن TEST_DATABASE_URL غير مضبوط — اختبارات e2e لن تُتخطّى بصمت.',
  );
}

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

/**
 * يبني المخطط في قاعدة الاختبار من الصفر **بالهجرات نفسها التي تُطبَّق على
 * الإنتاج**.
 *
 * ### لماذا لا `prisma db push`
 * `db push` يبني المخطط من `schema.prisma` وحده، فيُسقط كل ما كُتب يدوياً في
 * الهجرات: قيود CHECK والفهارس الجزئية. فمرّ قيد `invoices_subtotal_matches_total`
 * — وهو في الإنتاج يرفض كل فاتورة عليها خصم — واختبار الفاتورة هنا أخضر
 * (2026-09-14). الاختبار الذي لا يرى قيود الإنتاج لا يثبت سلوك الإنتاج.
 *
 * ### لماذا لا يصل هذا إلى قاعدة الإنتاج
 * الأمران يقرآن الرابط من `prisma.config.ts` (`MIGRATE_DATABASE_URL` ثم
 * `DATABASE_URL`)، وكلاهما يُضبط هنا صراحةً من `TEST_DATABASE_URL` وحده.
 * و`dotenv` لا يدهس متغيّراً مضبوطاً، فقيمة `.env` لا تتسلّل.
 */
export function resetTestSchema(): void {
  const prisma = (args: string[], input?: string) =>
    execFileSync('npx', ['prisma', ...args], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: {
        ...process.env,
        DATABASE_URL: TEST_DATABASE_URL,
        MIGRATE_DATABASE_URL: TEST_DATABASE_URL,
      },
      input,
      stdio: 'pipe',
      shell: process.platform === 'win32',
    });

  prisma(
    ['db', 'execute', '--stdin'],
    'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;',
  );
  prisma(['migrate', 'deploy']);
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
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    rawBody: true,
  });
  app.setGlobalPrefix('api');
  configureRequestBodyParsing(app);
  app.use(cookieParser());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());
  await app.init();

  return { app, prisma: app.get(PrismaService) };
}

/**
 * يعترض البريد ويلتقط رموز التحقق كما يراها المستخدم في رسالته.
 * الرمز لا يُقرأ من القاعدة لأن المخزَّن بصمته لا نصّه.
 *
 * @returns خريطة من البريد إلى آخر رمز أُرسل إليه
 */
export async function captureOtpCodes(
  app: INestApplication,
): Promise<Map<string, string>> {
  const { MailService } = await import('../src/modules/mail/mail.service');
  const codes = new Map<string, string>();
  const mail = app.get(MailService);

  vi.spyOn(mail, 'send').mockImplementation(
    async (message: { to: string; text: string }) => {
      const match = /(\d{6})/.exec(message.text);
      if (match?.[1]) codes.set(message.to, match[1]);
      return true;
    },
  );
  vi.spyOn(mail, 'isConfigured', 'get').mockReturnValue(true);
  return codes;
}

/**
 * تسجيل مستخدم كامل: إنشاء الحساب ثم التحقق بالرمز الواصل بالبريد.
 * التسجيل وحده لم يعد يمنح جلسة، فأي اختبار يحتاج مستخدماً جاهزاً يمرّ من هنا.
 */
export async function registerAndVerify(
  http: () => request.Agent,
  codes: Map<string, string>,
  body: { fullName: string; email: string; password: string },
): Promise<string> {
  await http().post('/api/auth/register').send(body).expect(201);

  const code = codes.get(body.email);
  if (!code) throw new Error(`لم يصل رمز تحقق إلى ${body.email}`);

  const res = await http()
    .post('/api/auth/verify-otp')
    .send({ email: body.email, code, purpose: 'REGISTER' })
    .expect(200);
  return unwrap<{ accessToken: string }>(res.body).accessToken;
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
