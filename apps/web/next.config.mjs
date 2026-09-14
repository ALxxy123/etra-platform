import { readFileSync } from 'node:fs';

/** @type {import('next').NextConfig} */

// الواجهة تطبيق صفحة واحدة (SPA) بالكامل: كل المسارات تُخدَم من نفس الحزمة
// ويتولّى موجّه الـprototype التنقّل داخلياً. لذلك بناء الإنتاج يُصدّرها ملفات
// ثابتة يقدّمها الـAPI من نفس الدومين — لا CORS، وكوكي الجلسة same-origin.
// (`next build` يضبط NODE_ENV=production، و`next dev` يبقى على وضع الخادم.)
const isProductionBuild = process.env.NODE_ENV === 'production';

// رقم الإصدار يُقرأ من `package.json` وقت البناء لا يُكتب في الواجهة: يُرفع مع كل
// تغيير (SemVer)، فتذييلٌ يحمله نصّاً ثابتاً يتخلّف عن أول إصدار تالٍ.
const { version: appVersion } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
);

const nextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  transpilePackages: ['@etra/constants', '@etra/types', '@etra/validators'],
  // نسبي افتراضياً = نفس أصل الواجهة. اضبط المتغيّر صراحةً لو استُضيف الـAPI منفصلاً.
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? '/api',
    NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL ?? '',
    NEXT_PUBLIC_APP_VERSION: appVersion,
  },
  ...(isProductionBuild
    ? {
        output: 'export',
        // لا خادم لتحسين الصور في التصدير الثابت
        images: { unoptimized: true },
      }
    : {
        async rewrites() {
          return [
            {
              source: '/api/:path*',
              destination: `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'}/:path*`,
            },
          ];
        },
      }),
};

export default nextConfig;
