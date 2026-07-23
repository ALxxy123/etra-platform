# ETRA API — Dockerfile للنشر على CranL.
# الإعدادات في لوحة CranL:  Build Type = Dockerfile | Build Path = / | Port = 4000
# سياق البناء = جذر المستودع (monorepo pnpm).  للتطوير المحلي استخدم apps/api/Dockerfile عبر docker-compose.
FROM node:20-alpine AS builder
# python3/make/g++ مطلوبة لبناء الحِزم الأصلية (argon2) على alpine عند غياب نسخة musl مسبقة
RUN corepack enable && apk add --no-cache python3 make g++
WORKDIR /app

# ننسخ المستودع كاملاً ليتوفّر كامل مخطط الـ workspace لـ pnpm (‎.dockerignore يستبعد node_modules/dist/.env)
COPY . .

# نثبّت تبعيات الـ API وحِزم الـ workspace التي يعتمد عليها فقط (نتجاوز apps/web)
RUN pnpm install --frozen-lockfile --filter @etra/api...
RUN pnpm -r --filter "./packages/*" build
RUN pnpm --filter @etra/api db:generate
RUN pnpm --filter @etra/api build

# ---- مرحلة التشغيل ----
FROM node:20-alpine AS runner
RUN corepack enable
WORKDIR /app
ENV NODE_ENV=production

# ننسخ الشجرة كاملة (node_modules + symlinks الخاصة بـ pnpm + الـ dist المبني)
COPY --from=builder /app ./

EXPOSE 4000
# يطبّق الـ migrations (idempotent) ثم يشغّل الخادم — عند كل نشرة
CMD ["sh", "-c", "pnpm --filter @etra/api db:deploy && node apps/api/dist/main.js"]
