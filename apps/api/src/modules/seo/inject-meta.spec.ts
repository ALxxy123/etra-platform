import { describe, expect, it } from 'vitest';
import { injectMeta } from './inject-meta';

/** The exported Next shell carries the site-wide card (see apps/web/app/layout.tsx). */
const SHELL = [
  '<html><head><title>إترا — عام</title>',
  '<meta name="description" content="عام"/>',
  '<link rel="canonical" href="https://etra.sa"/>',
  '<meta property="og:title" content="إترا — عام"/>',
  '<meta property="og:description" content="عام"/>',
  '<meta property="og:site_name" content="إترا تيك"/>',
  '<meta property="og:locale" content="ar_SA"/>',
  '<meta property="og:image" content="https://etra.sa/opengraph-image?x"/>',
  '<meta property="og:image:width" content="1200"/>',
  '<meta property="og:image:alt" content="عام"/>',
  '<meta property="og:type" content="website"/>',
  '<meta name="twitter:card" content="summary_large_image"/>',
  '<meta name="twitter:title" content="إترا — عام"/>',
  '<meta name="twitter:description" content="عام"/>',
  '<meta name="twitter:image" content="https://etra.sa/opengraph-image?x"/>',
  '</head><body></body></html>',
].join('');

const count = (html: string, needle: RegExp) => (html.match(needle) ?? []).length;
const content = (html: string, attr: string) =>
  new RegExp(`<meta (?:property|name)="${attr}" content="([^"]*)"`).exec(html)?.[1];

describe('injectMeta', () => {
  /*
   * Regression: the shell's site-wide og:* tags were left in place and the page's own
   * tags appended after them. WhatsApp reads the first og:title, so every shared link
   * (bootcamps, meetings) showed the generic «إترا — منصة …» card.
   */
  it('replaces the shell card instead of adding a second one', () => {
    const html = injectMeta(SHELL, {
      title: 'معسكر الويب — معسكرات إترا',
      description: 'يبدأ 1 ديسمبر',
      canonical: 'https://etra.sa/bootcamps/web',
      type: 'website',
    });
    for (const tag of ['og:title', 'og:description', 'og:type', 'og:url', 'og:site_name', 'twitter:title', 'twitter:card']) {
      expect(count(html, new RegExp(`(?:property|name)="${tag}"`, 'g')), tag).toBeLessThanOrEqual(1);
    }
    expect(content(html, 'og:title')).toBe('معسكر الويب — معسكرات إترا');
    expect(count(html, /rel="canonical"/g)).toBe(1);
    expect(count(html, /name="description"/g)).toBe(1);
    // No page image: the site image stays, as a large card.
    expect(content(html, 'og:image')).toBe('https://etra.sa/opengraph-image?x');
    expect(content(html, 'twitter:card')).toBe('summary_large_image');
  });

  it('swaps in the page image with its size and alt, and marks private pages noindex', () => {
    const html = injectMeta(SHELL, {
      title: '🔴 بث مباشر · لقاء الفريق',
      description: 'انضم من المتصفح',
      canonical: 'https://etra.sa/meet/join/abc',
      type: 'website',
      image: 'https://etra.sa/og/live.png',
      imageWidth: 1200,
      imageHeight: 630,
      imageAlt: 'بث مباشر على إترا',
      noindex: true,
    });
    expect(count(html, /property="og:image"/g)).toBe(1);
    expect(content(html, 'og:image')).toBe('https://etra.sa/og/live.png');
    expect(content(html, 'og:image:width')).toBe('1200');
    expect(content(html, 'og:image:alt')).toBe('بث مباشر على إترا');
    expect(content(html, 'twitter:image')).toBe('https://etra.sa/og/live.png');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain('<title>🔴 بث مباشر · لقاء الفريق</title>');
  });

  it('escapes values so a title cannot break out of its attribute', () => {
    const html = injectMeta(SHELL, {
      title: '"><script>x</script>',
      description: 'd',
      canonical: 'https://etra.sa/x',
      type: 'website',
    });
    expect(html).not.toContain('<script>x</script>');
  });
});
