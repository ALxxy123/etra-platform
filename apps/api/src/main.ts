// ⚠️ يبقى أول سطر: Sentry يرقّع وحدات Node عند تحميله، فما حُمِّل قبله لا يُرصد.
import './instrument';
import 'reflect-metadata';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureDevelopmentSwagger } from './config/development-swagger';
import { BRAND } from '@etra/constants';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { createApiEdgeMiddleware } from './config/api-edge.middleware';
import { configureRequestBodyParsing } from './config/request-body';
import { labRuntimeAssets } from './config/lab-runtime-assets';
import {
  CACHE_IMMUTABLE,
  CACHE_NO_STORE,
  CACHE_PUBLIC_HOUR,
  CACHE_REVALIDATE,
  CACHE_STATIC_MEDIA,
  permissionsPolicy,
  REFERRER_POLICY,
  buildBaseDirectives,
  buildHtmlDirectives,
  collectInlineHashes,
  isCrossOriginAsset,
  isStaticMedia,
  parseWebOrigins,
  resolveCspHosts,
  resolveHsts,
  serializeCsp,
} from './config/security-headers';
import { SECURITY_TXT_PATH, buildSecurityTxt } from './config/security-txt';
import {
  createHeroPreloadProvider,
  injectIntoHead,
} from './config/home-preload';
import { isAssetPath } from './config/spa-fallback';
import { parseTrustProxy } from './config/trust-proxy';
import { BootcampsService } from './modules/courses/bootcamps.service';
import { SeoService, jsonLdScript, type PageMeta } from './modules/seo/seo.service';

async function bootstrap(): Promise<void> {
  // rawBody: true يحفظ الجسم الخام للطلبات — ضروري للتحقق من توقيع HMAC لـ webhook الدفع
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: false,
    rawBody: true,
  });
  const logger = new Logger('Bootstrap');

  app.setGlobalPrefix('api');
  configureRequestBodyParsing(app);
  // عنوان العميل الحقيقي خلف الوسطاء — يقرؤه حدّ المعدّل. الشرح في `trust-proxy.ts`.
  app
    .getHttpAdapter()
    .getInstance()
    .set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

  // السياسة الأساسية تسري على استجابات الـAPI وعلى كل ما ليس HTML: لا سكربتات
  // داخلية إطلاقاً. صفحات HTML تحصل لاحقاً (في `serveWebApp`) على سياسة تحوي
  // هاشات سكربتات Next الداخلية — بلا `'unsafe-inline'`.
  const isProduction = process.env.NODE_ENV === 'production';
  const baseDirectives = buildBaseDirectives(process.env);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: isProduction
          ? baseDirectives
          : {
              ...baseDirectives,
              // Swagger UI (تطوير فقط، معطّل في الإنتاج) يحقن سكربتاً وأنماطاً
              // داخلية. التساهل محصور بالتطوير ولا يبلغ الإنتاج.
              'script-src': ["'self'", "'unsafe-inline'"],
              'style-src': ["'self'", "'unsafe-inline'"],
            },
      },
      // يطابق `frame-ancestors 'none'`؛ الافتراضي SAMEORIGIN أضعف منه.
      frameguard: { action: 'deny' },
      // صريحة لا افتراضية: `includeSubDomains` و`preload` قراران مقصودان
      // بمتغيّر بيئة (الشرح في `resolveHsts`).
      strictTransportSecurity: resolveHsts(process.env),
      crossOriginEmbedderPolicy: false,
      // الأصل وحده لا `no-referrer`: ودجات تابي ترفض الطلب بلا Referer (انظر المصدر).
      referrerPolicy: { policy: REFERRER_POLICY },
    }),
  );
  // helmet لا يضبط Permissions-Policy، وإترا لا تستخدم أياً من هذه الواجهات.
  app.use(
    (
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      res.setHeader('Permissions-Policy', permissionsPolicy(process.env));
      next();
    },
  );
  app.use(cookieParser());
  app.use('/labs', labRuntimeAssets);
  // WASM compilation only in the local SQL Worker, not in the LMS page/JS policy.
  app.use(
    '/labs/sql-worker.js',
    (
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'",
      );
      next();
    },
  );

  // بديل `app.enableCors`: قائمة أصول صريحة، وبلا ترويسة Origin لا تُرسل أي
  // ترويسة CORS إطلاقاً. الشرح الكامل في `api-edge.middleware.ts`.
  app.use(
    '/api',
    createApiEdgeMiddleware(
      parseWebOrigins(process.env.WEB_ORIGIN, process.env.EXTRA_CORS_ORIGINS),
    ),
  );

  // التحقق من المدخلات يتم عبر ZodValidationPipe المسجّل عالمياً في AppModule
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  const swaggerAvailable = configureDevelopmentSwagger(app, process.env.NODE_ENV, logger);

  serveWebApp(app, logger);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, process.env.API_BIND_HOST?.trim() || '0.0.0.0');
  logger.log(`🚀 API running on http://localhost:${port}/api`);
  if (swaggerAvailable) {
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

  const webDist = candidates.find((path) =>
    existsSync(join(path, 'index.html')),
  );
  if (!webDist) {
    logger.warn(
      'لم يُعثر على واجهة مُصدَّرة (apps/web/out) — سيعمل الـAPI وحده. ' +
        'شغّل: pnpm build:web',
    );
    return;
  }

  const server = app.getHttpAdapter().getInstance() as express.Express;
  const seo = app.get(SeoService, { strict: false });
  const bootcamps = app.get(BootcampsService, { strict: false });
  // وسوم preload لغلاف الهيرو في `/` فقط. الشرح والضمانات في `home-preload.ts`.
  const heroPreloads = createHeroPreloadProvider({
    load: () => bootcamps.listPublished(),
    allowedOrigins: resolveCspHosts(process.env).img,
  });

  // هاشات السكربتات الداخلية تُحسب من ملفات البناء نفسها عند الإقلاع، فتتجدّد
  // مع كل نشر بلا قائمة يدوية تتعفّن وتُسقط الواجهة بصمت.
  const htmlCsp = serializeCsp(
    buildHtmlDirectives(process.env, collectInlineHashes(webDist)),
  );
  // قبل الملفات الثابتة والملتقط: الزواحف تطلبهما على جذر النطاق حصراً.
  server.get('/robots.txt', (_req, res) => {
    res.setHeader('Cache-Control', CACHE_PUBLIC_HOUR);
    res.type('text/plain; charset=utf-8').send(seo.robots());
  });
  server.get('/sitemap.xml', (_req, res, next) => {
    seo
      .sitemap()
      .then((xml) => {
        res.setHeader('Cache-Control', CACHE_PUBLIC_HOUR);
        res.type('application/xml; charset=utf-8').send(xml);
      })
      .catch(next);
  });

  // RFC 9116. `express.static` يتجاهل المجلدات المخفية (`.well-known`) فلا يصلح
  // ملف في `public/`. بلا `SECURITY_CONTACT` صالح يُردّ 404 — لا بريد مخترع.
  server.get(SECURITY_TXT_PATH, (_req, res) => {
    const body = buildSecurityTxt(process.env);
    if (!body) {
      res.setHeader('Cache-Control', CACHE_NO_STORE);
      return res.status(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    res.setHeader('Cache-Control', CACHE_PUBLIC_HOUR);
    return res.type('text/plain; charset=utf-8').send(body);
  });

  // مسارات الوسوم المولَّدة في Next (`opengraph-image`، `icon`، `apple-icon`)
  // تُكتب **بلا امتداد**، و`express.static` يشتقّ نوع المحتوى من الامتداد —
  // فتُقدَّم `application/octet-stream`. وزواحف واتساب وتويتر وفيسبوك ترفض
  // حينها عرض الصورة، فتضيع معاينة الرابط كلها رغم صحّة الوسوم.
  const METADATA_IMAGE_ROUTES =
    /^\/(opengraph-image|twitter-image|icon|apple-icon)$/;

  server.use(
    express.static(webDist, {
      index: false,
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        const path = filePath.replace(/\\/g, '/');
        const name = path.replace(/^.*\//, '');
        if (METADATA_IMAGE_ROUTES.test(`/${name}`)) {
          res.type('image/png');
        }
        if (isCrossOriginAsset(name)) {
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        }

        // أصول Next مبصومة بالهاش في اسمها ⇒ لا تتغيّر أبداً تحت نفس الاسم.
        if (path.includes('/_next/static/')) {
          res.setHeader('Cache-Control', CACHE_IMMUTABLE);
          return;
        }

        if (path.endsWith('.html')) {
          // The opaque runner keeps its dedicated policy from labRuntimeAssets.
          if (path.endsWith('/labs/runner.html')) return;
          res.setHeader('Content-Security-Policy', htmlCsp);
          res.setHeader('Cache-Control', CACHE_REVALIDATE);
          return;
        }

        // صورة مرشد بنصف ميغابايت كانت تُعاد من الخادم كل ساعة لكل زائر.
        if (isStaticMedia(name)) {
          res.setHeader('Cache-Control', CACHE_STATIC_MEDIA);
        }
      },
    }),
  );

  const shell = readFileSync(join(webDist, 'index.html'), 'utf8');

  server.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    // `express.static` لم يجده ⇒ أصلٌ مفقود: 404 لا قشرة HTML يخزّنها الكاش
    // تحت اسم الملف. السبب الكامل في `spa-fallback.ts`.
    if (isAssetPath(req.path)) {
      res.setHeader('Cache-Control', CACHE_NO_STORE);
      return res
        .status(404)
        .type('text/plain; charset=utf-8')
        .send('Not Found');
    }

    const requested = decodeURIComponent(req.path).replace(/^\/+/, '');
    // منع الخروج من مجلّد الواجهة (path traversal).
    // الجذر يُمرَّر عبر `resolve` أيضاً: `WEB_DIST` قد يصل بشرطات أمامية على
    // ويندوز بينما `resolve` يعيد شرطات خلفية، فالمقارنة النصّية تفشل
    // ويُرفض كل مسار عدا `/` — أي تُقدَّم الواجهة على الجذر وحده.
    const root = resolve(webDist);
    const target = resolve(root, requested);
    if (requested && !target.startsWith(root)) return next();

    // كل استجابة HTML تحمل سياسة الصفحات (هاشات سكربتات Next) وتُراجَع في
    // الكاش: القشرة تختلف باختلاف المسار بسبب حقن وسوم SEO.
    res.setHeader('Content-Security-Policy', htmlCsp);
    res.setHeader('Cache-Control', CACHE_REVALIDATE);

    for (const candidate of [join(target, 'index.html'), `${target}.html`]) {
      if (requested && existsSync(candidate) && statSync(candidate).isFile()) {
        // `cacheControl: false` يمنع express من كتابة `public, max-age=0`
        // فوق سياستنا أعلاه.
        return res.sendFile(candidate, { cacheControl: false });
      }
    }

    // كل مسار يُقدَّم بنفس الصفحة، فالوسوم تُحقن هنا حسب المسار المطلوب.
    // قوقل يشغّل JavaScript فيرى المحتوى، لكن كراولرات واتساب وتويتر
    // وفيسبوك لا تشغّله — فبلا هذا الحقن تظهر كل روابط إترا بعنوان واحد
    // بلا وصف ولا صورة.
    return seo
      .metaFor(req.path)
      .then(async (meta) => {
        const page = meta ? injectMeta(shell, meta) : shell;
        res.type('text/html; charset=utf-8');
        res.send(
          req.path === '/' ? injectIntoHead(page, await heroPreloads()) : page,
        );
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
    tags.push(
      `<meta name="twitter:image" content="${escapeAttr(meta.image)}">`,
    );
  }
  if (meta.jsonLd) tags.push(jsonLdScript(meta.jsonLd));

  return html
    .replace(
      /<title>[\s\S]*?<\/title>/i,
      `<title>${escapeHtml(meta.title)}</title>`,
    )
    .replace(/<meta\s+name="description"[^>]*>/gi, '')
    .replace('</head>', `${tags.join('')}</head>`);
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

void bootstrap();
