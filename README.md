# منصة إترا التعليمية (ETRA LMS)

منصة تعليمية متكاملة (Learning Management System) — دورات، تسجيل وتتبّع تقدّم، شهادات، مدفوعات، اشتراكات، نظام سفراء، ومدونة.

## التقنيات

| الطبقة | التقنية |
|---|---|
| Monorepo | Turborepo + pnpm workspaces |
| الواجهة (`apps/web`) | Next.js 16 (App Router) · React 19 · Tailwind CSS 4 |
| الـ API (`apps/api`) | NestJS 11 · Prisma 7 · PostgreSQL |
| اللغة | TypeScript (strict) |
| الطوابير/اللحظي | BullMQ + Redis (اختياري) · Socket.io |
| حزم مشتركة | `@etra/{config,constants,types,validators}` |

> الواجهة الفعلية هي تطبيق SPA داخل `apps/web/prototype/` (يُعرض عبر `app/page.tsx`)، مربوط بالـ API عبر `prototype/lib/backendClient.ts`.

## البنية

```
etra-platform/
├── apps/
│   ├── api/          # NestJS API + Prisma (schema + seed)
│   └── web/          # Next.js + SPA (prototype/)
├── packages/
│   ├── config/       # tsconfig مشترك
│   ├── constants/    # ثوابت + أدوار
│   ├── types/        # أنواع مشتركة
│   └── validators/   # Zod schemas
├── turbo.json
└── pnpm-workspace.yaml
```

## المتطلبات

- Node.js ≥ 20
- pnpm ≥ 10
- PostgreSQL (أو قاعدة CranL المُدارة)
- Redis — اختياري (`REDIS_ENABLED=true` لطوابير الشهادات)

## الإعداد (أول مرة)

```bash
pnpm install

# ابنِ الحزم المشتركة أولاً (مطلوبة قبل الـ API)
pnpm -r --filter "./packages/*" build

# هيّئ البيئة
cp apps/api/.env.example apps/api/.env      # عدّل DATABASE_URL والأسرار
cp apps/web/.env.example apps/web/.env

# ولّد Prisma Client وطبّق المخطط
pnpm --filter @etra/api db:generate
pnpm --filter @etra/api db:deploy

# ابذر بيانات تجريبية (حساب مدير + دورات + مقال)
cd apps/api && pnpm exec ts-node --compiler-options '{"module":"CommonJS"}' prisma/seed.ts && cd ../..
```

**حساب المدير بعد البذر:** `admin@etra.test` / `Admin123!`

## التشغيل محلياً

```bash
# الـ API (المنفذ 4000)
pnpm --filter @etra/api build && node apps/api/dist/main.js
#  أو أثناء التطوير:
pnpm --filter @etra/api dev

# الواجهة (المنفذ 3000)
pnpm --filter @etra/web dev
```

- الواجهة: <http://localhost:3000>
- الـ API + Swagger: <http://localhost:4000/api> · <http://localhost:4000/api/docs>
- فحص الصحة: <http://localhost:4000/api/health>

## البناء والفحص

```bash
pnpm build        # كل الحزم والتطبيقات (turbo)
pnpm typecheck    # فحص الأنواع
pnpm lint
```

## متغيّرات البيئة

- التطوير: `apps/api/.env` و `apps/web/.env` (انظر `*.env.example`).
- الإنتاج: انسخ `*.env.production.example` إلى `.env.production` واملأ القيم. **لا تلتزم الأسرار في git** — ملفات `.env*` (عدا `*.example`) متجاهَلة.
- في الإنتاج: `ADMIN_BOOTSTRAP_TOKEN` مطلوب لإنشاء أول مدير عبر `POST /auth/bootstrap-admin`.

## ملاحظات النشر

- CranL PostgreSQL عبر المنفذ الخارجي لا يدعم TLS → `sslmode=disable`.
- Prisma 7 يتصل عبر driver adapter (`@prisma/adapter-pg`)؛ رابط القاعدة في `apps/api/prisma.config.ts` (للـ migrate) وفي `DATABASE_URL` (للتشغيل).

## متغيّرات البيئة الأساسية للإنتاج

| المتغيّر | لماذا | بدونه |
|---|---|---|
| `DATABASE_URL` | اتصال PostgreSQL | التطبيق لا يُقلع |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | توقيع الجلسات | لا يُقلع |
| `PAYMENT_GATEWAY=streampay` | اختيار البوابة | يعمل بالبوابة الوهمية |
| `STREAMPAY_API_KEY` / `_SECRET` | إنشاء روابط الدفع | الشراء يفشل |
| `STREAMPAY_WEBHOOK_SECRET` | التحقق من توقيع الأحداث | كل webhook يُرفض 401 ولا يُفعَّل شراء |
| `RESEND_API_KEY` أو `MAIL_WEBHOOK_URL` | البريد | لا استعادة كلمة مرور ولا إيصالات |
| `ZATCA_VAT_NUMBER` | رمز QR للفاتورة الضريبية | تصدر الفاتورة بلا QR نظامي |
| `WEB_ORIGIN` | CORS + روابط الإرجاع بعد الدفع | إعادة توجيه خاطئة بعد الدفع |
| `API_PUBLIC_URL` | روابط عامة (التحقق من الشهادة) | روابط محليّة داخل الرسائل |

الواجهة تُبنى تصديراً ثابتاً ويقدّمها الـAPI من نفس الأصل — لا حاجة لنشرها منفصلة،
ولا لضبط `NEXT_PUBLIC_API_URL` (يفترض `/api` نسبياً).
