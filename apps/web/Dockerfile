# ETRA Web — build context = repo root:  docker build -f apps/web/Dockerfile .
FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

# عنوان الـ API يُحقن وقت البناء (NEXT_PUBLIC_* تُدمج في حزمة المتصفح)
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api
ARG NEXT_PUBLIC_WS_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY apps/web ./apps/web

RUN pnpm install --frozen-lockfile
RUN pnpm -r --filter "./packages/*" build
RUN pnpm --filter @etra/web build

# ---- مرحلة التشغيل ----
FROM node:22-alpine AS runner
RUN corepack enable
WORKDIR /app
ENV NODE_ENV=production

# Static export needs no Next.js runtime or node_modules.
COPY --from=builder --chown=node:node /app/apps/web/out ./apps/web/out
COPY --chown=node:node scripts/serve-web-out.mjs ./scripts/serve-web-out.mjs
ENV WEB_OUT_HOST=0.0.0.0
ENV WEB_OUT_PORT=3000

# لا root في التشغيل: ثغرةٌ في التطبيق أو تبعية لا تمنح صلاحيات الحاوية كلها.
USER node

EXPOSE 3000
CMD ["node", "scripts/serve-web-out.mjs"]
