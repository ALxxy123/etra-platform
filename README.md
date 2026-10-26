# منصة إترا التعليمية (ETRA LMS)

## مختبرات الإرشاد — 1.40.0

استوديو مرشد وواجهة طالب للمسارات الستة غير الشبكات، مع عشرة قوالب عملية قابلة للتعديل والنشر، ملفات وNotebook وSQL ومعاينات واجهات وتصميم، وتسليمات ومراجعات بمعايير محفوظة. تبقى مختبرات الشبكات بمحركها المستقل. التشغيل والصلاحيات والتكامل والحدود موثقة بالعربية في [GUIDANCE_LABS.md](docs/GUIDANCE_LABS.md)، والشبكات في [NETWORK_LAB_STUDIO.md](docs/NETWORK_LAB_STUDIO.md).

أصبحت القوالب 22 مع مشغّل JS/TypeScript/Python وHTML محلي وطرفية Linux تدريبية، وتحديات أمنية معزولة. الطالب يكتب ويشغل داخل المنصة في `/student/guidance/playground` أو داخل محاولة اللاب، والمرشد يحدد النوع واللغة. الحدود المهمة: Linux ليس نظامًا كاملًا، Python قياسي بلا pip/حزم ML، الفريموركس الخارجية اختيارية عبر Sandpack، ولا تشغيل كود طالب على NestJS أو منح درجات من مخرجاته. [الدليل التفصيلي لمساحات التنفيذ](docs/INTEGRATED_RUNTIME.md).

منصة تعليمية متكاملة: معسكرات مباشرة ومسجّلة، جلسات بث وجداول، واجبات ومشاريع، شهادات، مدفوعات (StreamPay)، نظام سفراء، ومدونة.

## التقنيات

| الطبقة | التقنية |
|---|---|
| Monorepo | pnpm workspaces |
| الواجهة (`apps/web`) | Next.js 16 (تصدير ثابت) · React 19 · React Router 7 |
| الـ API (`apps/api`) | NestJS 11 · Prisma 7 · PostgreSQL 18 |
| اللغة | TypeScript (strict) |
| الطوابير/اللحظي | BullMQ + Redis (اختياري) · Socket.io |
| حزم مشتركة | `@etra/{config,constants,types,validators}` |
| الاختبارات | Vitest (وحدات + e2e على قاعدة حقيقية) · Playwright (رحلات في المتصفّح) |

> الواجهة الفعلية تطبيق SPA داخل `apps/web/prototype/` (يُعرض عبر `app/page.tsx`)، مربوط بالـ API عبر `prototype/lib/backendClient.ts`.
> كل ملف شاشات يُحمَّل عند فتح مساره (`prototype/lib/lazyRoute.tsx`) — الحزمة الأولى تحمل الإطار والرئيسية وحدهما.

## البنية

```
etra-platform/
├── apps/
│   ├── api/          # NestJS API + Prisma (schema + seed) + test/ (e2e)
│   └── web/          # Next.js + SPA (prototype/) + e2e/ (Playwright)
├── packages/
│   ├── config/       # tsconfig مشترك
│   ├── constants/    # ثوابت + أدوار
│   ├── types/        # أنواع مشتركة
│   └── validators/   # Zod schemas
├── scripts/          # النسخ الاحتياطي، النشر، التحقّق، قياس الحزمة
├── playwright.config.ts
└── pnpm-workspace.yaml
```

## المتطلبات

- **Node.js 22** (مثبَّت في `.nvmrc` و`engines`، وتفحصه `apps/web/node-runtime.spec.ts`)
- **pnpm 10.33.2** — من حقل `packageManager`؛ `corepack enable` يجلبه تلقائياً
- PostgreSQL 18 (الإنتاج وCI عليه؛ `docker compose up -d db` محلياً، أو عنقود بلا Docker — انظر [RUN.md](RUN.md))
- Redis — اختياري (`REDIS_ENABLED=true` لطوابير الشهادات)

## الإعداد (أول مرة)

```bash
corepack enable
pnpm install

# ابنِ الحزم المشتركة أولاً (مطلوبة قبل الـ API)
pnpm -r --filter "./packages/*" build

# هيّئ البيئة
cp apps/api/.env.example apps/api/.env      # مضبوط على قاعدة docker-compose المحلية
cp apps/web/.env.example apps/web/.env

# ولّد Prisma Client وطبّق المخطط
pnpm db:generate
pnpm db:deploy

# اختياري: بيانات تجريبية (حساب مدير + تصنيف + معسكران + مقال)
pnpm --filter @etra/api exec prisma db seed
```

**حساب المدير من البذرة:** `admin@etra.test` / `Admin123!` — أو ما تضبطه في
`SEED_ADMIN_EMAIL` و`SEED_ADMIN_PASSWORD`. البذرة ترفض العمل في الإنتاج بكلمة
المرور الافتراضية. بدون بذرة: أنشئ أول مدير عبر `POST /api/auth/bootstrap-admin` (انظر RUN.md).

## التشغيل محلياً

```bash
pnpm dev            # الـ API (4000) والواجهة (3000) معاً
```

أو كلٌّ على حدة: `pnpm --filter @etra/api dev` و`pnpm --filter @etra/web dev`.

- الواجهة: <http://localhost:3000>
- الـ API + Swagger: <http://localhost:4000/api> · <http://localhost:4000/api/docs>
- فحص الصحة: <http://localhost:4000/api/health>
- عرض معسكر ETRA — اليوم الأول: <http://localhost:3000/presentation/day-01>

**كما في الإنتاج:** `pnpm build` ثم `node apps/api/dist/main.js` — الـAPI يقدّم
الواجهة المُصدَّرة (`apps/web/out`) من الأصل نفسه. (بعد كل `build:web` أعد تشغيل
الـAPI: `index.html` يُقرأ مرّة عند الإقلاع.)

**Docker محلي كامل:** `docker compose up --build` يبني الواجهة والـAPI ويطبّق
الهجرات وتهيئة القاعدة قبل بدء الخادم. الواجهة على 3000 والـAPI على 4000؛
صورة الويب تقدّم التصدير الثابت وصورة الـAPI مستقلة عنها. هذا الملف محلي فقط:
بوابة `mock` و`NODE_ENV=development` مع منافذ مرتبطة بـ`127.0.0.1`؛ صور التشغيل
مبنية مسبقاً ولا تعيد التحميل تلقائياً. التفاصيل في [RUN.md](RUN.md).

عند `GUIDANCE_PREVIEW=true` يفحص مسار بدء التشغيل والهجرات جميع روابط القاعدة
(`DATABASE_URL` و`MIGRATE_DATABASE_URL` و`LEGACY_DATABASE_URL` و`SHADOW_DATABASE_URL`)
قبل أي تعديل: محلية أو مدرجة صراحةً في `GUIDANCE_PREVIEW_DB_HOSTS`. لا تُقبل
المعاينة في `NODE_ENV=production`.

### محرك عروض ETRA

المسار `/presentation/day-01` يعرض 28 شريحة عربية على لوحة 16:9 ثابتة، مع التنقل بلوحة المفاتيح، وضع ملء الشاشة، وشريط تقدم وتصدير PDF عبر طباعة المتصفح.

- تعديل الشرائح: `apps/web/presentation/day01/slides/`
- إضافة شريحة أو إنشاء Day 02: راجع `docs/PRESENTATION.md`
- نظام التصميم: `docs/DESIGN.md`
- مصادر الأصول والتراخيص: `docs/ASSETS.md`

## الأوامر

| الأمر | ما يفعل |
|---|---|
| `pnpm build` | الحزم المشتركة ← Prisma generate ← الـAPI ← الواجهة (سلسلة `pnpm -r`) |
| `pnpm build:api` · `pnpm build:web` | كلٌّ على حدة |
| `pnpm typecheck` · `pnpm lint` | فحص الأنواع والتنسيق (الحزم + الـAPI + الواجهة) |
| `pnpm test` | كل اختبارات Vitest من الجذر. ملفات `apps/api/test` (e2e) **تُتخطّى** بلا `TEST_DATABASE_URL` |
| `pnpm test:browser` | رحلات الشراء ودخول الجلسة وتسليم الواجب في Chromium (سطح مكتب + جوال). يلزمه `pnpm build:web` قبله |
| `pnpm measure:web` | حجم JS الذي يحمّله المتصفّح لكل مسار (مع `node scripts/serve-web-out.mjs`) |
| `pnpm start` | الإنتاج: `db:deploy` ← `bootstrap-db.js` (أدوار القاعدة) ← الخادم |
| `pnpm verify:production` | فحص ترويسات الأمان وسياسة CSP على النطاق الحي بعد النشر |
| `pnpm db:generate` · `db:migrate` · `db:deploy` · `db:studio` | أوامر Prisma للـAPI |
| `pnpm format` | Prettier |

### تشغيل e2e على قاعدة حقيقية

```bash
TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:55432/etra_test' pnpm exec vitest run apps/api/test
```

القاعدة **تُمسح وتُبنى من جديد** (`prisma db push --force-reset`) — قاعدة رميّة
لا غير. تفاصيل وملفات: [apps/api/test/README.md](apps/api/test/README.md). في CI
تضبط وظيفة e2e `REQUIRE_E2E_DATABASE=1`، فغياب القاعدة يُفشلها بدل أن تمرّ متخطّاةً.

## متغيّرات البيئة

- التطوير: `apps/api/.env` و `apps/web/.env` (انظر `*.env.example`).
- الإنتاج: `*.env.production.example` قالبٌ للقيم. **لا تلتزم الأسرار في git** — ملفات `.env*` (عدا `*.example`) متجاهَلة.

### الـAPI — أساسية للإنتاج

| المتغيّر | لماذا | بدونه |
|---|---|---|
| `DATABASE_URL` | دور التطبيق المقيّد (CRUD) | التطبيق لا يُقلع |
| `MIGRATE_DATABASE_URL` | دور المالك للهجرات و`bootstrap-db` (له الأولوية في `prisma.config.ts`) | الهجرات تستعمل `DATABASE_URL` |
| `JWT_ACCESS_SECRET` | توقيع الجلسات (١٦+ حرفاً) | لا يُقلع |
| `ADMIN_BOOTSTRAP_TOKEN` | إنشاء أول مدير عبر `POST /auth/bootstrap-admin` | المسار يرفض بـ401 في الإنتاج |
| `PAYMENT_GATEWAY=streampay` | البوابة الفعّالة (Moyasar غير نشطة) | يعمل بالبوابة الوهمية |
| `STREAMPAY_API_KEY` / `_SECRET` | إنشاء روابط الدفع | الشراء يفشل |
| `STREAMPAY_WEBHOOK_SECRET` | التحقق من توقيع الأحداث | كل webhook يُرفض 401 ولا يُفعَّل شراء |
| `TABBY_ENABLED` + `TABBY_MODE` + `TABBY_SECRET_KEY` / `TABBY_PUBLIC_KEY` / `TABBY_WEBHOOK_SECRET` | تقسيط تابي (اختياري، مطفأ افتراضاً). `sandbox` يشترط `TABBY_QA_EMAILS`؛ الـwebhook بـ`scripts/tabby-webhook.mjs` | لا يظهر خيار التقسيط |
| `RESEND_API_KEY` أو `MAIL_WEBHOOK_URL` (أو `SNDR_API_KEY`) | البريد | لا رموز دخول ولا استعادة كلمة مرور ولا إيصالات |
| `WEB_ORIGIN` (+ `EXTRA_CORS_ORIGINS`) | CORS + روابط الإرجاع بعد الدفع | إعادة توجيه خاطئة بعد الدفع |
| `API_PUBLIC_URL` | روابط عامة (التحقق من الشهادة) | روابط محليّة داخل الرسائل |
| `BUNNY_STREAM_*` | بث الفيديو وتوقيع روابطه (`BUNNY_STREAM_TOKEN_KEY`) | الفيديو لا يعمل أو يعمل بلا حماية |
| `R2_*` | تخزين الملفات والشهادات | لا رفع ملفات |
| `INVOICE_SELLER_NAME` | اسم البائع في الفاتورة | «منصة إترا التعليمية» |

اختيارية: `REDIS_ENABLED`/`REDIS_URL` · `SENTRY_*` · `GOOGLE_*` (الدخول بقوقل) ·
`COOKIE_SAMESITE` · `CSP_*_HOSTS` · `WEB_DIST` (مسار الواجهة المُصدَّرة إن لم تكن في
`apps/web/out`) · `SHADOW_DATABASE_URL` (توليد الهجرات) · `SEED_ADMIN_*` (البذرة).
`JWT_REFRESH_SECRET` مقبول لكنه **غير مستعمل** (رمز التجديد عشوائي يُحفظ بصمته).

### الواجهة (تُقرأ وقت البناء)

الواجهة تُبنى تصديراً ثابتاً ويقدّمها الـAPI من نفس الأصل، فالقيم الافتراضية
صحيحة: `NEXT_PUBLIC_API_URL` = `/api` نسبياً، و`NEXT_PUBLIC_WS_URL` = الأصل نفسه.
اضبطهما فقط إن استضفت الواجهة منفصلة. واختيارياً: `NEXT_PUBLIC_SENTRY_*` و`NEXT_PUBLIC_POSTHOG_*`.

### CI والنسخ الاحتياطي

أسرار GitHub Actions: `MIGRATE_DATABASE_URL` (وظيفة الهجرات — تفشل بدونه عمداً)،
و`BACKUP_DATABASE_URL` + `BACKUP_ENCRYPTION_PASSPHRASE` (+ `R2_*` للنسخة الخارجية).
التفاصيل وسلوك التخطّي: [docs/operations/backups.md](docs/operations/backups.md).

## ملاحظات النشر

- النشر على CranL يدوي (`node scripts/cranl-deploy.mjs`) — انظر [docs/operations/deploy.md](docs/operations/deploy.md).
  الدفع إلى `main` يطبّق الهجرات (وظيفة CI) ولا ينشر التطبيق.
- التطبيق يتصل بقاعدة الإنتاج عبر شبكة CranL الداخلية. أي اتصال من خارجها يمرّ فوق
  الإنترنت: استعمل `sslmode=require` — **لا `disable` أبداً** (بيانات نصّاً صريحاً).
  و`pg_dump` لا يعرف `sslmode=no-verify` الذي يقبله عميل `pg` في التطبيق.
- Prisma 7 يتصل عبر driver adapter (`@prisma/adapter-pg`)؛ رابط الهجرات من
  `MIGRATE_DATABASE_URL` ثم `DATABASE_URL` في `apps/api/prisma.config.ts`.
- `apps/web/Dockerfile` يقدّم التصدير الثابت في مسار Docker المحلي؛ صورة الـAPI
  فيه مستقلة عن الواجهة. النشر الحالي يجمع تصدير الويب مع الـAPI كما في وثيقة النشر.
## مختبر الشبكات

الإصدار 1.37.0 يضيف محاكي الشبكات إلى صفحة الطالب `/student/network-labs`. للتجربة المستقلة: `pnpm dev:network-lab` ثم افتح `http://127.0.0.1:5174`. دليل التشغيل والربط والأمان ونطاق الأوامر في [docs/NETWORK_SIMULATOR.md](docs/NETWORK_SIMULATOR.md).

الإصدار 1.38.0 يضيف مساحة مرشد الشبكات `/mentor/guidance/network-labs`: تأليف اللابات والتوبولوجي وشروط النجاح، مرجع أوامر قابل للتوسعة ومعاينة ونشر للمشتركين. تسند الإدارة المسؤول عبر `/admin/guidance/network-labs`؛ الدليل والصلاحيات في [docs/NETWORK_LAB_STUDIO.md](docs/NETWORK_LAB_STUDIO.md).


## إرشاد إترا - تجربة R1

الإصدار 1.46.0 يجمع رحلة الإرشاد مع مساحات اللابات. نطاق البداية Backend وتحليل البيانات، مع تشغيل متصفح محدود أو أدوات محلية/خارجية معلنة يقبلها الطالب قبل الشراء. استحقاق `labs.workspace_access` مستقل عن موارد الحوسبة المستضافة غير المفعلة. عرض Ultimate الكامل مؤجل حتى اكتمال الخدمات الموعودة.

ابدأ من [دليل التشغيل](docs/guidance/launch/README.md)، و[مصفوفة القبول](docs/guidance/launch/acceptance.md)، و[سجل الاعتماد](docs/guidance/launch/signoff.md). وجود الكود لا يعني اعتماد إطلاق؛ يلزم تحقق حديث ومحتوى ومرشدون وسعة واستعادة وسياسات معتمدة. يبقى مفتاح `guidance.enabled` مرجع الإتاحة، ولا يغيّر الدمج أو البذرة حقوق اشتراكات قائمة تلقائيًا.
