import type { Metadata } from 'next';
import { JetBrains_Mono } from 'next/font/google';
import localFont from 'next/font/local';
import { Providers } from './providers';
import './globals.css';
import '../prototype/index.css';
import '../prototype/theme/public-editorial.css';
import '../prototype/layouts/PublicLayout.css';
import '../prototype/layouts/DashboardLayout.css';
import '../prototype/components/Avatar/Avatar.css';
import '../prototype/components/Badge/Badge.css';
import '../prototype/components/Button/Button.css';
import '../prototype/components/Card/Card.css';
import '../prototype/components/CourseCard/CourseCard.css';
import '../prototype/components/EmptyState/EmptyState.css';
import '../prototype/components/InputField/InputField.css';
import '../prototype/components/Modal/Modal.css';
import '../prototype/components/PageHeader/PageHeader.css';
import '../prototype/components/ProgressBar/ProgressBar.css';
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
});

export const metadata: Metadata = {
  title: 'ETRA — منصة إترا التعليمية',
  description: 'منصة تعليمية سعودية متكاملة',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" className={`${etraFont.variable} ${jetbrains.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
