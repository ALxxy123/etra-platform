import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SeoService, jsonLdScript } from './seo.service';

type Row = { slug: string; updatedAt: Date };

function build(bootcamps: Row[] = [], posts: Row[] = [], detail: Record<string, unknown> = {}) {
  const prisma = {
    course: {
      findMany: async () => bootcamps,
      findFirst: async () => detail.course ?? null,
    },
    blogPost: {
      findMany: async () => posts,
      findFirst: async () => detail.post ?? null,
    },
    partner: {
      findMany: async () => (detail.partners as Row[] | undefined) ?? [],
      findFirst: async () => detail.partner ?? null,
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

  it('يبني خريطة موقع تشمل المعسكرات والمقالات المنشورة', async () => {
    const xml = await build(
      [{ slug: 'intro-web', updatedAt: new Date('2026-08-01T10:00:00Z') }],
      [{ slug: 'why-arabic-content', updatedAt: new Date('2026-07-20T10:00:00Z') }],
    ).sitemap();

    expect(xml).toContain('<loc>https://etra.sa/bootcamps/intro-web</loc>');
    expect(xml).toContain('<lastmod>2026-08-01</lastmod>');
    expect(xml).toContain('<loc>https://etra.sa/blog/why-arabic-content</loc>');
    // الصفحات الثابتة تبقى موجودة مع المحتوى الديناميكي
    expect(xml).toContain('<loc>https://etra.sa/store/products</loc>');
    expect(xml).toContain('<loc>https://etra.sa/gifts</loc>');
    expect(xml).toContain('<loc>https://etra.sa/experience</loc>');
    // بيع الاشتراك موقوف، فلا تُدعى محرّكات البحث إلى صفحتيه المحذوفتين
    expect(xml).not.toContain('/pricing');
    expect(xml).not.toContain('/store/subscriptions');
  });

  it('يعرض بطاقة مشاركة الحملة من الرابط العام', async () => {
    await expect(build().metaFor('/gifts')).resolves.toMatchObject({
      title: 'إهداء مقاعد المعسكرات — إترا',
      canonical: 'https://etra.sa/gifts',
      image: 'https://etra.sa/editorial/seat-gift-etra.jpg',
    });
  });

  it('يهرب المحارف الخاصة في الروابط', async () => {
    const xml = await build([{ slug: 'a&b', updatedAt: new Date() }]).sitemap();

    expect(xml).toContain('a&amp;b');
    expect(xml).not.toContain('<loc>https://etra.sa/bootcamps/a&b</loc>');
  });

  it('يعطي وسوم المعسكر من بياناته', async () => {
    const service = build([], [], {
      course: {
        title: 'أساسيات الويب',
        shortDescription: 'ابدأ من الصفر.',
        description: null,
        thumbnailUrl: 'https://cdn.etra.sa/web.png',
        startsAt: null,
      },
    });

    const meta = await service.metaFor('/bootcamps/intro-web');

    expect(meta).toMatchObject({
      title: 'أساسيات الويب — معسكرات إترا',
      description: 'ابدأ من الصفر.',
      canonical: 'https://etra.sa/bootcamps/intro-web',
      image: 'https://cdn.etra.sa/web.png',
      type: 'website',
    });
    expect(meta?.jsonLd).toMatchObject({ '@type': 'Course', name: 'أساسيات الويب' });
    expect(meta?.jsonLd).not.toHaveProperty('contributor');
  });

  describe('معسكر بالشراكة', () => {
    const partneredCourse = {
      title: 'أمن الشبكات',
      shortDescription: 'من الأساس إلى الميدان.',
      description: null,
      thumbnailUrl: null,
      startsAt: null,
      partners: [
        { type: 'PARTNERSHIP', partner: { name: 'جامعة أ', websiteUrl: 'https://a.edu.sa', logoUrl: null } },
        { type: 'SPONSORSHIP', partner: { name: 'بنك ب', websiteUrl: null, logoUrl: 'https://files.etra.sa/b.png' } },
      ],
    };

    it('يضع صياغة الشراكة في العنوان والوصف', async () => {
      const meta = await build([], [], { course: partneredCourse }).metaFor('/bootcamps/netsec');

      expect(meta?.title).toBe('أمن الشبكات — بالشراكة مع جامعة أ · برعاية بنك ب');
      expect(meta?.description).toBe('بالشراكة مع جامعة أ · برعاية بنك ب. من الأساس إلى الميدان.');
    });

    it('الراعي sponsor والشريك contributor في البيانات المنظّمة', async () => {
      const meta = await build([], [], { course: partneredCourse }).metaFor('/bootcamps/netsec');

      expect(meta?.jsonLd).toMatchObject({
        provider: { '@type': 'Organization', url: 'https://etra.sa' },
        contributor: [{ '@type': 'Organization', name: 'جامعة أ', url: 'https://a.edu.sa' }],
        sponsor: [{ '@type': 'Organization', name: 'بنك ب', logo: 'https://files.etra.sa/b.png' }],
      });
    });
  });

  it('صفحة الشريك المنشورة لها وسومها، وغير المنشورة لا', async () => {
    const published = await build([], [], {
      partner: { name: 'جامعة أ', bio: 'جامعة سعودية.', logoUrl: null, websiteUrl: null },
    }).metaFor('/partners/uni-a');

    expect(published).toMatchObject({
      title: 'جامعة أ — شركاء إترا',
      description: 'جامعة سعودية.',
      canonical: 'https://etra.sa/partners/uni-a',
      jsonLd: { '@type': 'Organization', name: 'جامعة أ', url: 'https://etra.sa/partners/uni-a' },
    });
    expect(await build().metaFor('/partners/ghost')).toBeNull();
  });

  it('خريطة الموقع تشمل صفحات الشركاء', async () => {
    const xml = await build([], [], {
      partners: [{ slug: 'uni-a', updatedAt: new Date('2026-09-01T00:00:00Z') }],
    }).sitemap();

    expect(xml).toContain('<loc>https://etra.sa/partners/uni-a</loc>');
  });

  it('كتلة JSON-LD لا تُغلَق بقيمة فيها </script>', () => {
    const script = jsonLdScript({ name: 'معسكر </script><script>alert(1)</script>' });

    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).toContain('\\u003c/script>');
    expect(JSON.parse(script.slice(script.indexOf('>') + 1, script.lastIndexOf('<')))).toEqual({
      name: 'معسكر </script><script>alert(1)</script>',
    });
  });

  /*
   * الروابط القديمة `/courses/:slug` منشورة في نتائج البحث وفي رسائل من
   * اشترى. تُقرأ بوسوم المعسكر نفسه، و`canonical` يشير للمسار الجديد فلا
   * تبقى لدى قوقل نسختان لصفحة واحدة.
   */
  it('رابط الدورة القديم يُقرأ بوسوم المعسكر وقانونيّه الجديد', async () => {
    const service = build([], [], {
      course: {
        title: 'أساسيات الويب',
        shortDescription: 'ابدأ من الصفر.',
        description: null,
        thumbnailUrl: null,
        startsAt: null,
      },
    });

    const meta = await service.metaFor('/courses/intro-web');

    expect(meta?.title).toBe('أساسيات الويب — معسكرات إترا');
    expect(meta?.canonical).toBe('https://etra.sa/bootcamps/intro-web');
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

  describe('بطاقة البث المباشر عند مشاركة الرابط', () => {
    const TOKEN = 'k'.repeat(43);
    const hash = createHash('sha256').update(TOKEN).digest('hex');
    function live(meeting: Record<string, unknown> | null, invite: Record<string, unknown> = {}, session: unknown = null) {
      const prisma = {
        liveMeetingInvite: {
          findUnique: async ({ where }: { where: { tokenHash: string } }) =>
            meeting && where.tokenHash === hash
              ? { revokedAt: null, expiresAt: new Date(Date.now() + 3_600_000), maxUses: null, useCount: 0, ...invite, meeting }
              : null,
        },
        liveSession: { findFirst: async () => session },
      };
      return new SeoService(prisma as never, { get: () => 'https://etra.sa' } as never);
    }
    const startsAt = new Date('2026-11-23T17:00:00Z');

    it('رابط اجتماع جارٍ: عنوانه وشارة مباشر وصورة البث ولا فهرسة', async () => {
      const meta = await live({ title: 'لقاء الفريق', status: 'RUNNING', startsAt }).metaFor('/meet/join/' + TOKEN);
      expect(meta?.title).toBe('🔴 مباشر الآن · لقاء الفريق');
      expect(meta?.description).toContain('انضم');
      expect(meta).toMatchObject({
        image: 'https://etra.sa/og/live.png',
        imageWidth: 1200,
        imageHeight: 630,
        noindex: true,
        canonical: 'https://etra.sa/meet/join/' + TOKEN,
      });
    });

    it('رابط اجتماع مجدول يذكر موعده بتوقيت الرياض', async () => {
      const meta = await live({ title: 'لقاء الفريق', status: 'SCHEDULED', startsAt }).metaFor('/meet/join/' + TOKEN);
      expect(meta?.title).toBe('بث مباشر · لقاء الفريق');
      expect(meta?.description).toMatch(/8:00/);
    });

    it('رابط منتهٍ أو موقوف لا يَعِد ببث، ولا يكشف عنوانه', async () => {
      for (const [meeting, invite] of [
        [{ title: 'سري', status: 'ENDED', startsAt }, {}],
        [{ title: 'سري', status: 'RUNNING', startsAt }, { revokedAt: new Date() }],
        [{ title: 'سري', status: 'RUNNING', startsAt }, { expiresAt: new Date(Date.now() - 1) }],
      ] as const) {
        const meta = await live(meeting, invite).metaFor('/meet/join/' + TOKEN);
        expect(meta?.title).not.toContain('سري');
        expect(meta?.title).not.toContain('مباشر الآن');
        expect(meta?.noindex).toBe(true);
      }
    });

    it('رابط مجهول يحصل على البطاقة العامة للبث دون أي بيانات', async () => {
      const meta = await live(null).metaFor('/meet/join/' + 'z'.repeat(43));
      expect(meta).toMatchObject({ title: 'بث مباشر على إترا', noindex: true, image: 'https://etra.sa/og/live.png' });
    });

    it('رابط فصل المعسكر يُظهر اسم المعسكر لا تفاصيل الطلاب', async () => {
      const id = '119d45fc-2977-4a28-a71c-d8800d62a63d';
      const meta = await live(null, {}, { title: 'الفكرة والمتطلبات', startAt: startsAt, course: { title: 'معسكر البرمجة' } })
        .metaFor('/student/classroom/' + id);
      expect(meta?.title).toBe('بث مباشر · الفكرة والمتطلبات — معسكر البرمجة');
      expect(meta).toMatchObject({ noindex: true, image: 'https://etra.sa/og/live.png' });
    });
  });
});
