import { defineConfig, devices } from '@playwright/test'

/*
 * اختبارات المتصفّح (`pnpm test:browser`) — على الواجهة المُصدَّرة الحقيقية.
 *
 *   pnpm build:web && pnpm test:browser
 *
 * الخادم الثابت يقدّم `apps/web/out` كما يقدّمها الـAPI في الإنتاج، والـAPI
 * نفسه يُعترض داخل كل اختبار (`apps/web/e2e/fixtures.ts`). كل رحلة تُشغَّل على
 * سطح مكتب وجوال معاً: ما ينجح على الحاسوب وحده لم يُختبر.
 *
 * الملفات `*.e2e.ts` لا `*.spec.ts` كي لا يلتقطها vitest.
 */
const PORT = Number(process.env.WEB_OUT_PORT ?? 4173)

export default defineConfig({
  testDir: './apps/web/e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'ar-SA',
    timezoneId: 'Asia/Riyadh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node scripts/serve-web-out.mjs',
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    env: { WEB_OUT_PORT: String(PORT) },
  },
})
