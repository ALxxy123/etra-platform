import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**'],
    // اختبار e2e يبني المخطط ويشغّل تطبيق Nest كاملاً — أبطأ من مهلة الـ5 ثوانٍ
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // ملفات e2e تتشارك قاعدة اختبار واحدة وتُعيد بناء مخططها في beforeAll،
    // فتشغيلها بالتوازي يجعل ملفاً يمسح بيانات ملف آخر أثناء عمله.
    fileParallelism: false,
  },
  // esbuild (محوّل vitest الافتراضي) لا يصدر `design:paramtypes`، فحاوية
  // Nest لا تجد أنواع معاملات الباني وتفشل بـ«can't resolve dependencies».
  // SWC يصدرها، فيعمل تركيب الوحدات الحقيقي داخل الاختبارات.
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
})
