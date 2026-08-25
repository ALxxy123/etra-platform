import { describe, expect, it } from 'vitest';
import { SeoService } from './seo.service';

type Row = { slug: string; updatedAt: Date };

function build(courses: Row[] = [], posts: Row[] = [], detail: Record<string, unknown> = {}) {
  const prisma = {
    course: {
      findMany: async () => courses,
      findFirst: async () => detail.course ?? null,
    },
    blogPost: {
      findMany: async () => posts,
      findFirst: async () => detail.post ?? null,
    },
  };
  const config = { get: () => 'https://etra.sa' };
  return new SeoService(prisma as never, config as never);
}

describe('SeoService', () => {
  it('يمنع فهرسة مسارات المستخدم ويدلّ على خريطة الموقع', () => {
    const robots = build().robots();

    expect(robots).toContain('Disallow: /student/');
    expect(robots).toContain('Disallow: /admin/');
    expect(robots).toContain('Sitemap: https://etra.sa/sitemap.xml');
  });

  it('يبني خريطة موقع تشمل الدورات والمقالات المنشورة', async () => {
    const xml = await build(
      [{ slug: 'intro-web', updatedAt: new Date('2026-08-01T10:00:00Z') }],
      [{ slug: 'why-arabic-content', updatedAt: new Date('2026-07-20T10:00:00Z') }],
    ).sitemap();

    expect(xml).toContain('<loc>https://etra.sa/courses/intro-web</loc>');
    expect(xml).toContain('<lastmod>2026-08-01</lastmod>');
    expect(xml).toContain('<loc>https://etra.sa/blog/why-arabic-content</loc>');
    // الصفحات الثابتة تبقى موجودة مع المحتوى الديناميكي
    expect(xml).toContain('<loc>https://etra.sa/store/products</loc>');
    // بيع الاشتراك موقوف، فلا تُدعى محرّكات البحث إلى صفحتيه المحذوفتين
    expect(xml).not.toContain('/pricing');
    expect(xml).not.toContain('/store/subscriptions');
  });

  it('يهرب المحارف الخاصة في الروابط', async () => {
    const xml = await build([{ slug: 'a&b', updatedAt: new Date() }]).sitemap();

    expect(xml).toContain('a&amp;b');
    expect(xml).not.toContain('<loc>https://etra.sa/courses/a&b</loc>');
  });

  it('يعطي وسوم الدورة من بياناتها', async () => {
    const service = build([], [], {
      course: {
        title: 'أساسيات الويب',
        shortDescription: 'ابدأ من الصفر.',
        description: null,
        thumbnailUrl: 'https://cdn.etra.sa/web.png',
      },
    });

    const meta = await service.metaFor('/courses/intro-web');

    expect(meta).toEqual({
      title: 'أساسيات الويب — إترا',
      description: 'ابدأ من الصفر.',
      canonical: 'https://etra.sa/courses/intro-web',
      image: 'https://cdn.etra.sa/web.png',
      type: 'website',
    });
  });

  it('يبتر الوصف الطويل ويزيل وسوم HTML منه', async () => {
    const service = build([], [], {
      post: {
        title: 'مقال',
        excerpt: null,
        content: `<p>${'كلمة '.repeat(80)}</p>`,
        coverImageUrl: null,
      },
    });

    const meta = await service.metaFor('/blog/some-post');

    expect(meta?.type).toBe('article');
    expect(meta?.description).not.toContain('<p>');
    expect(meta!.description.length).toBeLessThanOrEqual(161);
    expect(meta!.description.endsWith('…')).toBe(true);
  });

  it('يرجع null لدورة غير موجودة ولمسار خاص', async () => {
    const service = build();

    expect(await service.metaFor('/courses/ghost')).toBeNull();
    expect(await service.metaFor('/student/profile')).toBeNull();
  });

  it('يتجاهل الشرطة الأخيرة والاستعلام', async () => {
    const meta = await build().metaFor('/store/products/?utm_source=x');

    expect(meta?.canonical).toBe('https://etra.sa/store/products');
  });

  /** المسار مُزال مع إيقاف بيع الاشتراك — لا وسوم مشاركة لصفحة لم تعد تُقدَّم. */
  it('لا يعيد وسوماً للمسارات المُزالة', async () => {
    const service = build();

    expect(await service.metaFor('/pricing')).toBeNull();
    expect(await service.metaFor('/store/subscriptions')).toBeNull();
  });
});
