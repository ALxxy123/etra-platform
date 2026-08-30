// ⚠️ يبقى أول سطر: Sentry يرقّع وحدات Node عند تحميله، فما حُمِّل قبله لا يُرصد.
import './instrument';
import 'reflect-metadata';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { BRAND } from '@etra/constants';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { SeoService, type PageMeta } from './modules/seo/seo.service';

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
          // نطاق SDK الدفع المضمَّن وحده يُضاف — لا `https:` مفتوحاً. بدونه
          // يُحجب السكربت فيبقى إطار الدفع فارغاً بلا رسالة في الواجهة، ولا
          // يظهر السبب إلا في طرفية المتصفّح.
          'script-src': [
            "'self'",
            "'unsafe-inline'",
            'https://stream-embed.streampay.sa',
          ],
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
  const seo = app.get(SeoService, { strict: false });

  // قبل الملفات الثابتة والملتقط: الزواحف تطلبهما على جذر النطاق حصراً.
  server.get('/robots.txt', (_req, res) => {
    res.type('text/plain; charset=utf-8').send(seo.robots());
  });
  server.get('/sitemap.xml', (_req, res, next) => {
    seo
      .sitemap()
      .then((xml) => res.type('application/xml; charset=utf-8').send(xml))
      .catch(next);
  });

  // مسارات الوسوم المولَّدة في Next (`opengraph-image`، `icon`، `apple-icon`)
  // تُكتب **بلا امتداد**، و`express.static` يشتقّ نوع المحتوى من الامتداد —
  // فتُقدَّم `application/octet-stream`. وزواحف واتساب وتويتر وفيسبوك ترفض
  // حينها عرض الصورة، فتضيع معاينة الرابط كلها رغم صحّة الوسوم.
  const METADATA_IMAGE_ROUTES = /^\/(opengraph-image|twitter-image|icon|apple-icon)$/;

  server.use(
    express.static(webDist, {
      index: false,
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        const name = filePath.replace(/\\/g, '/').replace(/^.*\//, '');
        if (METADATA_IMAGE_ROUTES.test(`/${name}`)) {
          res.type('image/png');
        }
      },
    }),
  );

  const shell = readFileSync(join(webDist, 'index.html'), 'utf8');

  server.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    const requested = decodeURIComponent(req.path).replace(/^\/+/, '');
    // منع الخروج من مجلّد الواجهة (path traversal).
    // الجذر يُمرَّر عبر `resolve` أيضاً: `WEB_DIST` قد يصل بشرطات أمامية على
    // ويندوز بينما `resolve` يعيد شرطات خلفية، فالمقارنة النصّية تفشل
    // ويُرفض كل مسار عدا `/` — أي تُقدَّم الواجهة على الجذر وحده.
    const root = resolve(webDist);
    const target = resolve(root, requested);
    if (requested && !target.startsWith(root)) return next();

    for (const candidate of [
      join(target, 'index.html'),
      `${target}.html`,
    ]) {
      if (requested && existsSync(candidate) && statSync(candidate).isFile()) {
        return res.sendFile(candidate);
      }
    }

    // كل مسار يُقدَّم بنفس الصفحة، فالوسوم تُحقن هنا حسب المسار المطلوب.
    // قوقل يشغّل JavaScript فيرى المحتوى، لكن كراولرات واتساب وتويتر
    // وفيسبوك لا تشغّله — فبلا هذا الحقن تظهر كل روابط إترا بعنوان واحد
    // بلا وصف ولا صورة.
    return seo
      .metaFor(req.path)
      .then((meta) => {
        res.type('text/html; charset=utf-8');
        res.send(meta ? injectMeta(shell, meta) : shell);
      })
      .catch(() => res.type('text/html; charset=utf-8').send(shell));
  });

  logger.log(`🖥️  الواجهة تُقدَّم من ${webDist}`);
}

/**
 * يستبدل عنوان الصفحة ووصفها ويضيف وسوم المشاركة الاجتماعية والرابط
 * المعياري. الاستبدال — لا الإضافة — مقصود: وسمان بنفس الاسم يجعلان الزاحف
 * يختار أحدهما عشوائياً.
 */
function injectMeta(html: string, meta: PageMeta): string {
  const tags = [
    `<meta name="description" content="${escapeAttr(meta.description)}">`,
    `<link rel="canonical" href="${escapeAttr(meta.canonical)}">`,
    `<meta property="og:type" content="${meta.type}">`,
    // يطابق `openGraph.siteName` في `apps/web/app/layout.tsx`: هذا الحقن يفوز
    // لمسارات `STATIC_PAGES` والقشرة تفوز لما عداها، فاختلافهما يعني اسم موقع
    // متغيّراً بحسب صفحة الوصول.
    `<meta property="og:site_name" content="${escapeAttr(BRAND.legalName)}">`,
    `<meta property="og:locale" content="ar_SA">`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}">`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}">`,
    `<meta property="og:url" content="${escapeAttr(meta.canonical)}">`,
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}">`,
  ];
  if (meta.image) {
    tags.push(`<meta property="og:image" content="${escapeAttr(meta.image)}">`);
    tags.push(`<meta name="twitter:image" content="${escapeAttr(meta.image)}">`);
  }

  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(meta.title)}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/gi, '')
    .replace('</head>', `${tags.join('')}</head>`);
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

void bootstrap();
