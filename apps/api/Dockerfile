# ETRA API — build context = repo root:  docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

# نسخ الـ manifests أولاً للاستفادة من طبقات الكاش
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY apps/api ./apps/api

RUN pnpm install --frozen-lockfile
RUN pnpm -r --filter "./packages/*" build
RUN pnpm --filter @etra/api db:generate
RUN pnpm --filter @etra/api build

# ---- مرحلة التشغيل ----
FROM node:22-alpine AS runner
RUN corepack enable
WORKDIR /app
ENV NODE_ENV=production

# ننسخ الشجرة كاملة (node_modules + symlinks الخاصة بـ pnpm + الـ dist المبني)
COPY --from=builder --chown=node:node /app ./

# لا root في التشغيل: ثغرةٌ في التطبيق أو تبعية لا تمنح صلاحيات الحاوية كلها.
USER node

EXPOSE 4000
CMD ["sh", "-c", "node apps/api/scripts/check-startup-env.mjs && node apps/api/scripts/startup-migrations.mjs && node apps/api/dist/bootstrap-db.js && exec node apps/api/dist/main.js"]
