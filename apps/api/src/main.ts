// ⚠️ يبقى أول سطر: Sentry يرقّع وحدات Node عند تحميله، فما حُمِّل قبله لا يُرصد.
import './instrument';
import 'reflect-metadata';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

async function bootstrap(): Promise<void> {
  // rawBody: true يحفظ الجسم الخام للطلبات — ضروري للتحقق من توقيع HMAC لـ webhook الدفع
  const app = await NestFactory.create(AppModule, {
    bufferLogs: false,
    rawBody: true,
  });
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix('api');
  // CSP الافتراضي في helmet يمنع السكربتات الداخلية التي تحقن بها Next بيانات
  // الإقلاع (script-src 'self' فقط) ⇒ الواجهة لا تُقلع أصلاً. التصدير الثابت
  // لا يسمح باستراتيجية nonce (تحتاج خادم يولّدها لكل طلب)، فنسمح بـ inline
  // مع إبقاء بقية القيود مشدودة: لا إطارات، لا كائنات، الاتصال بنفس الأصل فقط.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", "'unsafe-inline'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
          'media-src': ["'self'", 'https:'],
          'font-src': ["'self'", 'data:'],
          'connect-src': ["'self'", 'https:', 'wss:'],
          'frame-src': ["'self'", 'https:'],
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'upgrade-insecure-requests': [],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());

  app.enableCors({
    origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  });

  // التحقق من المدخلات يتم عبر ZodValidationPipe المسجّل عالمياً في AppModule
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('ETRA Platform API')
      .setDescription('منصة إترا التعليمية — REST API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  serveWebApp(app, logger);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  logger.log(`🚀 API running on http://localhost:${port}/api`);
  if (process.env.NODE_ENV !== 'production') {
    logger.log(`📚 Swagger on http://localhost:${port}/api/docs`);
  }
}

/**
 * يقدّم واجهة إترا المُصدَّرة ثابتة (apps/web/out) من نفس الخادم.
 * فائدتها الأمنية: الواجهة والـAPI على نفس الأصل ⇒ لا CORS، وكوكي التجديد
 * يبقى SameSite=Lax. والواجهة SPA فكل مسار غير معروف يُعاد له index.html
 * ليتولّى الموجّه في المتصفح عرضه (بدون هذا يظهر 404 عند تحديث أي صفحة).
 */
function serveWebApp(
  app: Awaited<ReturnType<typeof NestFactory.create>>,
  logger: Logger,
): void {
  const candidates = [
    process.env.WEB_DIST,
    resolve(process.cwd(), 'apps/web/out'),
    resolve(__dirname, '../../web/out'),
    resolve(__dirname, '../../../web/out'),
  ].filter((path): path is string => Boolean(path));

  const webDist = candidates.find((path) => existsSync(join(path, 'index.html')));
  if (!webDist) {
    logger.warn(
      'لم يُعثر على واجهة مُصدَّرة (apps/web/out) — سيعمل الـAPI وحده. ' +
        'شغّل: pnpm build:web',
    );
    return;
  }

  const server = app.getHttpAdapter().getInstance() as express.Express;
  server.use(express.static(webDist, { index: false, maxAge: '1h' }));

  server.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    const requested = decodeURIComponent(req.path).replace(/^\/+/, '');
    // منع الخروج من مجلّد الواجهة (path traversal)
    const target = resolve(webDist, requested);
    if (requested && !target.startsWith(webDist)) return next();

    for (const candidate of [
      join(target, 'index.html'),
      `${target}.html`,
    ]) {
      if (requested && existsSync(candidate) && statSync(candidate).isFile()) {
        return res.sendFile(candidate);
      }
    }
    return res.sendFile(join(webDist, 'index.html'));
  });

  logger.log(`🖥️  الواجهة تُقدَّم من ${webDist}`);
}

void bootstrap();
