import type { Metadata, Viewport } from 'next';
import { BRAND } from '@etra/constants';
import { JetBrains_Mono } from 'next/font/google';
import localFont from 'next/font/local';
import { Providers } from './providers';
import './globals.css';
import '../prototype/pages/labs/guidance-labs.css';
import { NATIONAL_DAY_ENABLED } from '../prototype/theme/national-day';
import '../prototype/theme/national-day.css';
import '../prototype/index.css';
import '../prototype/layouts/PublicLayout.css';
import '../prototype/theme/public-editorial.css';
import '../prototype/layouts/DashboardLayout.css';
import '../prototype/components/Avatar/Avatar.css';
import '../prototype/components/Badge/Badge.css';
import '../prototype/components/Button/Button.css';
import '../prototype/components/Card/Card.css';
import '../prototype/components/CouponAsk/CouponAsk.css';
import '../prototype/components/CourseCard/CourseCard.css';
import '../prototype/components/EmptyState/EmptyState.css';
import '../prototype/components/InputField/InputField.css';
import '../prototype/components/Modal/Modal.css';
import '../prototype/components/PageHeader/PageHeader.css';
import '../prototype/components/ProgressBar/ProgressBar.css';
import '../prototype/components/ResourceState/ResourceState.css';
import '../prototype/components/PublicChatWidget/PublicChatWidget.css';
import '../prototype/components/Skeleton/Skeleton.css';
import '../prototype/components/StatCard/StatCard.css';
import '../prototype/components/Table/Table.css';
import '../prototype/pages/about-page.css';
import '../prototype/pages/admin-portal.css';
import '../prototype/pages/ambassador-dashboard.css';
import '../prototype/pages/blog-page.css';
import '../prototype/pages/bootcamps.css';
import '../prototype/pages/cart-page.css';
import '../prototype/pages/landing-shaguf.css';
import '../prototype/pages/legal-page.css';
import '../prototype/pages/mentor-dashboard.css';
import '../prototype/pages/register-page.css';
import '../prototype/pages/store-page.css';
import '../prototype/pages/student-dashboard.css';

// خط ثمانية Sans (مستضاف ذاتياً — ترخيص مجاني تجاري من font.thmanyah.com)
const etraFont = localFont({
  src: [
    { path: '../fonts/thmanyah-sans-light.woff2', weight: '300', style: 'normal' },
    { path: '../fonts/thmanyah-sans-regular.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/thmanyah-sans-medium.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/thmanyah-sans-bold.woff2', weight: '700', style: 'normal' },
    { path: '../fonts/thmanyah-sans-black.woff2', weight: '800', style: 'normal' },
  ],
  variable: '--font-ui-loaded',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  display: 'swap',
  // لا يُستعمل إلا في شرائح `/presentation` (styles/presentation.css). التحميل
  // المسبق كان يحجز ~٤٣KB من النطاق في كل صفحة، وعلى الجوال تتنافس هذه
  // البايتات مع JavaScript الذي يرسم الصفحة. يُجلب عند الحاجة لا مسبقاً.
  preload: false,
});

export const metadata: Metadata = {
  // في الإنتاج تُقدَّم الواجهة من نفس أصل الـAPI، والخادم يحقن canonical
  // ووسوم المشاركة لكل مسار — هذا الأصل احتياط لحلّ الصور النسبية فقط.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? BRAND.origin),
  // العنوان والوصف من `@etra/constants` لا نصّاً: الـAPI يحقن وسومه الخاصة
  // لمسارات `STATIC_PAGES`، وكتابة القيمة هنا مرّة وهناك مرّة أنتجت عنوانين
  // مختلفين — أحدهما فقط يصل لجوجل. يحرسهما `brand-consistency.spec.ts`.
  title: {
    default: BRAND.titleHome,
    template: BRAND.titleTemplate,
  },
  description: BRAND.metaDescription,
  applicationName: BRAND.nameLatin,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      // علامة مربّعة (حرف E المشطوف من شعار إترا على بلاطة التدرّج) لا الشعار
      // الكتابي: قصّ كلمة ETRA كاملة في ١٦px كان يظهر لطخة داكنة غير مقروءة.
      // المصدر `icon-etra.svg`، وملفات png مولّدة منه بـPlaywright.
      { url: '/icon-etra.svg', type: 'image/svg+xml', sizes: 'any' },
      { url: '/favicon-etra-48.png', type: 'image/png', sizes: '48x48' },
      { url: '/favicon-etra-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/favicon-etra-16.png', type: 'image/png', sizes: '16x16' },
    ],
    // احتياط المتصفّحات القديمة والطلب الافتراضي `GET /favicon.ico`.
    shortcut: [{ url: '/favicon.ico', type: 'image/x-icon' }],
    // البلاطة نفسها لا `etralogo.png`: الأخير شعار عريض على خلفية بيضاء،
    // فتقصّه iOS إلى مربّع ويحذف طرفَي الكلمة.
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
  // لا `images` هنا: `app/opengraph-image.tsx` يولّدها ١٢٠٠×٦٣٠ ويحقن وسومها.
  // تعريفها في الموضعين يُخرج وسمَي `og:image` متعارضين.
  openGraph: {
    type: 'website',
    locale: 'ar_SA',
    siteName: BRAND.legalName,
    title: BRAND.titleHome,
    description: BRAND.metaDescription,
  },
  twitter: {
    // الصورة عريضة الآن، فالبطاقة الكبيرة هي المناسبة لا `summary`.
    card: 'summary_large_image',
    title: BRAND.titleHome,
    description: BRAND.metaDescription,
  },
};

export const viewport: Viewport = {
  themeColor: '#5234b7',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" data-season={NATIONAL_DAY_ENABLED ? 'national-day' : undefined} className={`${etraFont.variable} ${jetbrains.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
