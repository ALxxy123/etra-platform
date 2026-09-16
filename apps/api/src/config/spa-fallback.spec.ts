import { describe, expect, it } from 'vitest';
import { isAssetPath } from './spa-fallback';

describe('isAssetPath', () => {
  it('يعدّ أصول Next وملفات الأيقونات أصولاً لا صفحات', () => {
    for (const path of [
      '/_next/static/chunks/missing.js',
      '/_next/image',
      '/favicon.ico',
      '/apple-touch-icon.png',
      '/manifest.webmanifest',
      '/fonts/x.woff2',
      '/robots.TXT',
      '/sandbox/old.css',
    ]) {
      expect(isAssetPath(path), path).toBe(true);
    }
  });

  it('يترك مسارات الصفحات للقشرة — بما فيها المعرّفات ذات النقطة', () => {
    for (const path of [
      '/',
      '/courses',
      '/courses/react-basics',
      '/certificates/ETRA-2026.0042',
      '/profile/ahmed.ali',
      '/about.html',
    ]) {
      expect(isAssetPath(path), path).toBe(false);
    }
  });
});
