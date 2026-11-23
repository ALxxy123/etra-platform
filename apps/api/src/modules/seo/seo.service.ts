import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BRAND } from '@etra/constants';
import { partnershipLine, type PartnershipType } from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';

/** وسوم صفحة واحدة كما تُحقن في `index.html` قبل إرسالها. */
export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageAlt?: string;
  /** Private pages (meeting links): shared as a card, never indexed. */
  noindex?: boolean;
  /** `article` للمقالات، `website` لغيرها — تقرأه شبكات التواصل. */
  type: 'website' | 'article';
  /** بيانات منظّمة (schema.org) تُحقن كتلة `application/ld+json`. */
  jsonLd?: Record<string, unknown>;
}

/**
 * كتلة JSON-LD جاهزة للحقن. هي كتلة بيانات لا نصّ يُنفَّذ، فلا يمسّها CSP.
 * تهريب `<` يمنع قيمةً فيها `</script>` (عنوان معسكر أو اسم شريك) من إغلاق
 * الكتلة وحقن وسم بعدها.
 */
export function jsonLdScript(data: Record<string, unknown>): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

type LinkedPartner = {
  name: string;
  websiteUrl: string | null;
  logoUrl: string | null;
  type: PartnershipType;
};

/** الصفحات العامة الثابتة: المسار ← عنوانه ووصفه. */
const STATIC_PAGES: Record<string, { title: string; description: string; priority: string; image?: string }> = {
  // العنوان والوصف من `@etra/constants` لا نصّاً: `apps/web/app/layout.tsx`
  // يعرّفهما أيضاً، وفي الإنتاج هذا الملف هو من يفوز لأن الـAPI يقدّم التصدير
  // الثابت ويستبدل الوسوم. كتابة القيمة في الموضعين أنتجت عنوانين مختلفين،
  // أحدهما فقط يصل لجوجل وواتساب. يحرس تطابقهما `brand-consistency.spec.ts`.
  '/': {
    title: BRAND.titleHome,
    description: BRAND.metaDescription,
    priority: '1.0',
  },
  '/about': {
    title: 'عن إترا',
    description:
      'رسالة إترا وركائزها: معسكرات وورش وإرشاد وملخّصات تقنية وشهادات ومجتمع.',
    priority: '0.5',
  },
  // `/pricing` و`/store/subscriptions` أُزيلا: بيع الاشتراك موقوف حتى يمنح
  // وصولاً فعلياً (انظر `payments.controller.ts::paySubscription`). وإبقاؤهما
  // هنا يدعو محرّكات البحث إلى صفحتين محذوفتين، ووصفهما نفسه كان يَعِد بما
  // لا يُسلَّم: «عضوية واحدة تفتح المكتبة والجلسات المباشرة».
  '/store/products': {
    title: 'المتجر — إترا',
    description:
      'كتالوج إترا كاملاً: معسكرات وورش وجلسات إرشاد، بأسعارها ومددها وحالة مقاعدها.',
    priority: '0.9',
  },
  '/bootcamps': {
    title: 'معسكرات إترا التقنية',
    description:
      'معسكرات مباشرة مع مرشد بمواعيد محدّدة ومقاعد محدودة، وتسجيلات جلساتها متاحة طوال مدة وصولك: شهران تقويميان.',
    priority: '0.9',
  },
  '/gifts': {
    title: 'إهداء مقاعد المعسكرات — إترا',
    description: 'اختر معسكرًا تقنيًا بالعربية لهدية فردية أو لفريق. تعرّف على الدعوات الخاصة واطّلع على إتاحة المقاعد.',
    priority: '0.8',
    image: '/editorial/seat-gift-etra.jpg',
  },
  '/experience': {
    title: 'تجربة التعلّم في إترا',
    description: 'من معاينة الدروس إلى ملاحظات الفيديو ومعرض مشاريع الخريجين والشهادات. اكتشف كيف تتعلّم في إترا.',
    priority: '0.7',
  },
  // يطابق عنوان `PartnersPage` في `partnerScreens.tsx`.
  '/partners': {
    title: 'شركاء إترا',
    description:
      'الجهات التي تقدّم معها إترا معسكراتها: جامعات وجهات داعمة وشركاء في التعلّم والتوظيف.',
    priority: '0.6',
  },
  '/blog': {
    title: 'مدونة إترا',
    description: 'مقالات تقنية بالعربية عن التعلّم والبرمجة والمسارات المهنية.',
    priority: '0.7',
  },
  // لا ذكر لعمولة ولا لاشتراك: الاشتراكات موقوفة، و`recordReferral` لا يُستدعى
  // إلا في فرع الاشتراك، فلا مسار يصرف للسفير شيئاً اليوم. الوصف السابق كان
  // يَعِد بمنتج ملغى وبعائد غير قابل للتنفيذ معاً.
  '/ambassador-join': {
    title: 'برنامج سفراء إترا',
    description: 'برنامج سفراء إترا قيد التفعيل. سجّل اهتمامك الآن لنتواصل معك عند فتح التسجيل.',
    priority: '0.6',
  },
  '/mentor-join': {
    title: 'انضم كمرشد — إترا',
    description:
      'قدّم خبرتك التقنية في إترا: معسكرات وورش وجلسات إرشاد مباشرة، بجدولة تناسبك.',
    priority: '0.6',
  },
  // صفحة التعاون: مساران لمقدّمي البرامج لا لمشتريها. العنوان والوصف
  // يطابقان `useCollaborateSeo` في `apps/web/prototype/pages/collaborate.tsx`
  // — وهذا الملف هو من يصل كراولر واتساب وتويتر، فهما لا يشغّلان JavaScript.
  '/collaborate': {
    title: 'تعاون مع إترا | معسكرات وشراكات جامعية',
    description:
      'تعاون مع إترا لتقديم معسكر تدريبي أو إقامة شراكة وفعالية مشتركة مع نادٍ أو جهة طلابية.',
    priority: '0.6',
  },
  '/privacy': {
    title: 'سياسة الخصوصية — إترا',
    description: 'البيانات التي تجمعها إترا، وأوجه استخدامها، وكيفية حمايتها، وحقوقك تجاهها.',
    priority: '0.3',
  },
  // الوصف لم يعد يَعِد بـ«سياسة الاسترداد»: صارت وثيقة مستقلة في
  // `/refund-policy` والشروط تلخّص وتربط. الوصف السابق كان يقود الباحث عن
  // السياسة إلى الصفحة الخطأ.
  '/terms': {
    title: 'الشروط والأحكام — إترا',
    description: 'شروط استخدام منصة إترا، وأحكام الشراء والوصول للمحتوى، والملكية الفكرية.',
    priority: '0.3',
  },
  '/refund-policy': {
    title: 'سياسة الاسترجاع والاسترداد — إترا',
    description:
      'متى يحقّ لك استرداد ما دفعته في إترا، وما لا يُستردّ، وكيف تقدّم الطلب، ومدة معالجته.',
    priority: '0.3',
  },
};

/**
 * مسارات لا يجوز فهرستها: خاصة بالمستخدم، أو بلا محتوى مستقل، أو تُنتج
 * صفحات مكرّرة بلا قيمة في نتائج البحث.
 */
const DISALLOWED = ['/student/', '/mentor/', '/admin/', '/ambassador/', '/meet/', '/cart', '/login', '/register', '/reset-password', '/payment/', '/dev/'];

@Injectable()
export class SeoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** أصل الموقع بلا شرطة أخيرة — كل الروابط المطلقة تُبنى عليه. */
  private get origin(): string {
    const raw = this.config.get<string>('WEB_ORIGIN') ?? BRAND.origin;
    return (raw.split(',')[0] ?? raw).replace(/\/+$/, '');
  }

  robots(): string {
    const lines = ['User-agent: *'];
    for (const path of DISALLOWED) lines.push(`Disallow: ${path}`);
    lines.push('', `Sitemap: ${this.origin}/sitemap.xml`);
    return lines.join('\n') + '\n';
  }

  async sitemap(): Promise<string> {
    const [bootcamps, posts, partners] = await Promise.all([
      this.prisma.course.findMany({
        where: { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null },
        select: { slug: true, updatedAt: true },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.blogPost.findMany({
        where: { status: 'PUBLISHED', deletedAt: null },
        select: { slug: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      }),
      // صفحة الشريك تُفهرس متى كانت تردّ فعلاً: منشور غير مؤرشف.
      this.prisma.partner.findMany({
        where: { publishedAt: { not: null }, archivedAt: null },
        select: { slug: true, updatedAt: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const entries: string[] = [];
    for (const [path, page] of Object.entries(STATIC_PAGES)) {
      entries.push(this.urlEntry(path, undefined, page.priority));
    }
    for (const bootcamp of bootcamps) {
      entries.push(this.urlEntry(`/bootcamps/${bootcamp.slug}`, bootcamp.updatedAt, '0.8'));
    }
    for (const post of posts) {
      entries.push(this.urlEntry(`/blog/${post.slug}`, post.updatedAt, '0.6'));
    }
    for (const partner of partners) {
      entries.push(this.urlEntry(`/partners/${partner.slug}`, partner.updatedAt, '0.5'));
    }

    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      entries.join('\n') +
      '\n</urlset>\n'
    );
  }

  private urlEntry(path: string, lastmod: Date | undefined, priority: string): string {
    const parts = [`  <url>`, `    <loc>${escapeXml(this.origin + path)}</loc>`];
    if (lastmod) parts.push(`    <lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>`);
    parts.push(`    <priority>${priority}</priority>`, `  </url>`);
    return parts.join('\n');
  }

  /**
   * وسوم الصفحة المطلوبة.
   *
   * ⚠️ سبب وجود هذا على الخادم أصلاً: الواجهة تُصدَّر ثابتة كتطبيق صفحة واحدة،
   * فكل مسار يُقدَّم بنفس `index.html`. قوقل يشغّل JavaScript فيرى المحتوى،
   * لكن كراولرات واتساب وتويتر وفيسبوك **لا تشغّله** — فمشاركة رابط معسكر كانت
   * تظهر بعنوان الموقع العام بلا صورة ولا وصف. الحقن هنا يحلّها للجميع.
   */
  async metaFor(path: string): Promise<PageMeta | null> {
    const clean = (path.split('?')[0] ?? path).replace(/\/+$/, '') || '/';

    // `/courses/:slug` لم يعد مساراً: الدورات حُذفت وصارت كلّها معسكرات تحت
    // `/bootcamps/:slug` بنفس الـslug. الروابط القديمة تُقرأ هناك بدل أن
    // تُقابَل بلا وسوم — الوسوم الصحيحة تحفظ ما جمعته من فهرسة ومشاركات،
    // والقانوني (`canonical`) يشير للمسار الجديد فلا تبقى نسختان لدى قوقل.
    const legacyCourseMatch = /^\/courses\/([^/]+)$/.exec(clean);
    if (legacyCourseMatch) {
      return this.metaFor(`/bootcamps/${legacyCourseMatch[1] ?? ''}`);
    }

    const bootcampMatch = /^\/bootcamps\/([^/]+)$/.exec(clean);
    if (bootcampMatch) {
      const bootcamp = await this.prisma.course.findFirst({
        where: {
          slug: decodeURIComponent(bootcampMatch[1] ?? ''),
          kind: 'BOOTCAMP',
          status: 'PUBLISHED',
          deletedAt: null,
        },
        select: {
          title: true,
          shortDescription: true,
          description: true,
          thumbnailUrl: true,
          startsAt: true,
          partners: {
            orderBy: { sortOrder: 'asc' },
            select: {
              type: true,
              partner: { select: { name: true, websiteUrl: true, logoUrl: true } },
            },
          },
        },
      });
      if (!bootcamp) return null;
      const partners: LinkedPartner[] = (bootcamp.partners ?? []).map((link) => ({
        ...link.partner,
        type: link.type,
      }));
      // «بالشراكة مع …» في العنوان نفسه: هو ما يميّز الرابط حين يُشارَك.
      const partnership = partners.length ? partnershipLine(partners) : '';
      // الموعد داخل الوصف عمداً: هو أول ما يريد معرفته من يرى الرابط مشاركاً
      // في واتساب، ومن يراه في نتائج البحث.
      const when = bootcamp.startsAt
        ? `يبدأ ${new Intl.DateTimeFormat('ar-SA', {
            day: 'numeric',
            month: 'long',
            timeZone: 'Asia/Riyadh',
            calendar: 'gregory',
            numberingSystem: 'latn',
          }).format(bootcamp.startsAt)} — `
        : '';
      const description = trim(
        when +
          (partnership ? `${partnership}. ` : '') +
          (bootcamp.shortDescription ??
            bootcamp.description ??
            'معسكر مباشر مع مرشد على منصة إترا.'),
      );
      const canonical = `${this.origin}${clean}`;
      return {
        title: partnership
          ? `${bootcamp.title} — ${partnership}`
          : `${bootcamp.title} — معسكرات إترا`,
        description,
        canonical,
        image: bootcamp.thumbnailUrl ?? undefined,
        type: 'website',
        jsonLd: this.courseJsonLd({
          name: bootcamp.title,
          description,
          url: canonical,
          image: bootcamp.thumbnailUrl,
          partners,
        }),
      };
    }

    const partnerMatch = /^\/partners\/([^/]+)$/.exec(clean);
    if (partnerMatch) {
      const partner = await this.prisma.partner.findFirst({
        where: {
          slug: decodeURIComponent(partnerMatch[1] ?? ''),
          publishedAt: { not: null },
          archivedAt: null,
        },
        select: { name: true, bio: true, logoUrl: true, websiteUrl: true },
      });
      if (!partner) return null;
      const canonical = `${this.origin}${clean}`;
      return {
        title: `${partner.name} — شركاء إترا`,
        description: trim(partner.bio ?? `معسكرات ${partner.name} بالشراكة مع منصة إترا.`),
        canonical,
        image: partner.logoUrl ?? undefined,
        type: 'website',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: partner.name,
          url: partner.websiteUrl ?? canonical,
          ...(partner.logoUrl ? { logo: partner.logoUrl } : {}),
          ...(partner.bio ? { description: partner.bio } : {}),
        },
      };
    }

    const postMatch = /^\/blog\/([^/]+)$/.exec(clean);
    if (postMatch) {
      const post = await this.prisma.blogPost.findFirst({
        where: { slug: decodeURIComponent(postMatch[1] ?? ''), status: 'PUBLISHED', deletedAt: null },
        select: { title: true, excerpt: true, content: true, coverImageUrl: true },
      });
      if (!post) return null;
      return {
        title: `${post.title} — مدونة إترا`,
        description: trim(post.excerpt ?? post.content),
        canonical: `${this.origin}${clean}`,
        image: post.coverImageUrl ?? undefined,
        type: 'article',
      };
    }

    const live = await this.liveMeta(clean);
    if (live) return live;

    const staticPage = STATIC_PAGES[clean];
    if (staticPage) {
      return {
        title: staticPage.title,
        description: staticPage.description,
        canonical: `${this.origin}${clean === '/' ? '' : clean}` || this.origin,
        ...(staticPage.image ? { image: `${this.origin}${staticPage.image}` } : {}),
        type: 'website',
      };
    }

    return null;
  }

  /** One branded live card for every live link; private pages are never indexed. */
  private liveCard(path: string, title: string, description: string): PageMeta {
    return {
      title,
      description,
      canonical: `${this.origin}${path}`,
      image: `${this.origin}${LIVE_IMAGE.path}`,
      imageWidth: LIVE_IMAGE.width,
      imageHeight: LIVE_IMAGE.height,
      imageAlt: 'بث مباشر على منصة إترا',
      type: 'website',
      noindex: true,
    };
  }

  /**
   * Live links shared on WhatsApp: `/meet/join/<secret>` (meeting invite or share
   * link), `/meet/<id>` and the bootcamp classroom. Crawlers do not run JavaScript,
   * so without this they showed the site's generic card.
   *
   * A meeting card shows only what the link holder already sees on the join page
   * (`LiveMeetingService.preview`): title, state and start time. An unknown, ended,
   * revoked or expired link gets the generic live card with no meeting data.
   */
  private async liveMeta(clean: string): Promise<PageMeta | null> {
    const join = /^\/meet\/join\/([A-Za-z0-9_-]{20,200})$/.exec(clean);
    if (join) {
      const invite = await this.prisma.liveMeetingInvite.findUnique({
        where: { tokenHash: createHash('sha256').update(join[1] ?? '').digest('hex') },
        select: {
          revokedAt: true,
          expiresAt: true,
          maxUses: true,
          useCount: true,
          meeting: { select: { title: true, status: true, startsAt: true } },
        },
      });
      const usable =
        invite &&
        !invite.revokedAt &&
        invite.expiresAt > new Date() &&
        (invite.maxUses == null || invite.useCount < invite.maxUses) &&
        (invite.meeting.status === 'RUNNING' || invite.meeting.status === 'SCHEDULED');
      if (!usable) return this.liveCard(clean, 'بث مباشر على إترا', LIVE_JOIN_LINE);
      const { title, status, startsAt } = invite.meeting;
      return status === 'RUNNING'
        ? this.liveCard(clean, `🔴 مباشر الآن · ${title}`, `الاجتماع جارٍ الآن. ${LIVE_JOIN_LINE}`)
        : this.liveCard(clean, `بث مباشر · ${title}`, `يبدأ ${riyadhTime(startsAt)}. ${LIVE_JOIN_LINE}`);
    }

    if (/^\/meet\/[0-9a-f-]{36}$/i.test(clean)) {
      // A bare meeting id is not a secret: no title for whoever happens to see the URL.
      return this.liveCard(clean, 'اجتماع مباشر على إترا', `سجّل دخولك بحسابك في إترا لتنضم. ${LIVE_JOIN_LINE}`);
    }

    const classroom = /^\/(?:student|mentor|admin)\/classroom\/([0-9a-f-]{36})$/i.exec(clean);
    if (classroom) {
      const session = await this.prisma.liveSession.findFirst({
        where: { id: classroom[1] ?? '', deletedAt: null, delivery: 'ETRA_LIVE', courseId: { not: null } },
        select: { title: true, startAt: true, course: { select: { title: true } } },
      });
      if (!session) return this.liveCard(clean, 'فصل إترا المباشر', LIVE_JOIN_LINE);
      const course = session.course?.title;
      return this.liveCard(
        clean,
        `بث مباشر · ${session.title}${course ? ` — ${course}` : ''}`,
        `جلسة المعسكر المباشرة ${riyadhTime(session.startAt)}. سجّل دخولك بحسابك في إترا وادخل الفصل من المتصفح مباشرة.`,
      );
    }
    return null;
  }

  /**
   * `Course` من schema.org: إترا مقدّمته، والجهات الشريكة `sponsor` للرعاية
   * و`contributor` لما عداها — الراعي لا يُقدَّم مشاركاً في المحتوى.
   */
  private courseJsonLd(course: {
    name: string;
    description: string;
    url: string;
    image: string | null;
    partners: LinkedPartner[];
  }): Record<string, unknown> {
    const organization = (partner: LinkedPartner) => ({
      '@type': 'Organization',
      name: partner.name,
      ...(partner.websiteUrl ? { url: partner.websiteUrl } : {}),
      ...(partner.logoUrl ? { logo: partner.logoUrl } : {}),
    });
    const sponsors = course.partners.filter((p) => p.type === 'SPONSORSHIP');
    const contributors = course.partners.filter((p) => p.type !== 'SPONSORSHIP');
    return {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: course.name,
      description: course.description,
      url: course.url,
      inLanguage: 'ar',
      ...(course.image ? { image: course.image } : {}),
      provider: { '@type': 'Organization', name: BRAND.legalName, url: this.origin },
      ...(sponsors.length ? { sponsor: sponsors.map(organization) } : {}),
      ...(contributors.length ? { contributor: contributors.map(organization) } : {}),
    };
  }
}

/** apps/web/public/og/live.png, rendered from apps/web/scripts/og/live-card.html. */
const LIVE_IMAGE = { path: '/og/live.png', width: 1200, height: 630 };
const LIVE_JOIN_LINE = 'اضغط الرابط وانضم من المتصفح مباشرة على منصة إترا، بلا تطبيق.';

/** «الاثنين 23 نوفمبر، 8:00 م» in Riyadh time, Gregorian, Latin digits. */
function riyadhTime(date: Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'latn',
  }).format(date);
}

/** وصف يتجاوز ~١٦٠ محرفاً يُبتر في نتائج البحث — نبتره نحن عند حدّ كلمة. */
function trim(text: string, max = 160): string {
  const flat = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return flat.slice(0, flat.lastIndexOf(' ', max) || max).trimEnd() + '…';
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
