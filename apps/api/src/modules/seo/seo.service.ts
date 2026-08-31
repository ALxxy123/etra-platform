import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BRAND } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';

/** وسوم صفحة واحدة كما تُحقن في `index.html` قبل إرسالها. */
export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  image?: string;
  /** `article` للمقالات، `website` لغيرها — تقرأه شبكات التواصل. */
  type: 'website' | 'article';
}

/** الصفحات العامة الثابتة: المسار ← عنوانه ووصفه. */
const STATIC_PAGES: Record<string, { title: string; description: string; priority: string }> = {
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
      'رسالة إترا وركائزها الستّ: دورات ومعسكرات وورش وإرشاد وملخّصات تقنية وشهادات ومجتمع.',
    priority: '0.5',
  },
  // `/pricing` و`/store/subscriptions` أُزيلا: بيع الاشتراك موقوف حتى يمنح
  // وصولاً فعلياً (انظر `payments.controller.ts::paySubscription`). وإبقاؤهما
  // هنا يدعو محرّكات البحث إلى صفحتين محذوفتين، ووصفهما نفسه كان يَعِد بما
  // لا يُسلَّم: «عضوية واحدة تفتح المكتبة والجلسات المباشرة».
  '/store/products': {
    title: 'المتجر — إترا',
    description:
      'كتالوج إترا كاملاً: دورات ومعسكرات وورش وجلسات إرشاد، بأسعارها ومددها وحالة مقاعدها.',
    priority: '0.9',
  },
  '/bootcamps': {
    title: 'معسكرات إترا التقنية',
    description:
      'معسكرات مباشرة مع مرشد بمواعيد محدّدة ومقاعد محدودة، وتسجيلات تبقى معك بعد انتهاء المعسكر.',
    priority: '0.9',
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
      'قدّم خبرتك التقنية في إترا: دروس مسجّلة وجلسات مباشرة ومعسكرات، بجدولة تناسبك.',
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
const DISALLOWED = ['/student/', '/mentor/', '/admin/', '/ambassador/', '/cart', '/login', '/register', '/reset-password', '/payment/', '/dev/'];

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
    const [courses, bootcamps, posts] = await Promise.all([
      this.prisma.course.findMany({
        where: { kind: 'COURSE', status: 'PUBLISHED', deletedAt: null },
        select: { slug: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
      }),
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
    ]);

    const entries: string[] = [];
    for (const [path, page] of Object.entries(STATIC_PAGES)) {
      entries.push(this.urlEntry(path, undefined, page.priority));
    }
    for (const course of courses) {
      entries.push(this.urlEntry(`/courses/${course.slug}`, course.updatedAt, '0.8'));
    }
    for (const bootcamp of bootcamps) {
      entries.push(this.urlEntry(`/bootcamps/${bootcamp.slug}`, bootcamp.updatedAt, '0.8'));
    }
    for (const post of posts) {
      entries.push(this.urlEntry(`/blog/${post.slug}`, post.updatedAt, '0.6'));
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
   * لكن كراولرات واتساب وتويتر وفيسبوك **لا تشغّله** — فمشاركة رابط دورة كانت
   * تظهر بعنوان الموقع العام بلا صورة ولا وصف. الحقن هنا يحلّها للجميع.
   */
  async metaFor(path: string): Promise<PageMeta | null> {
    const clean = (path.split('?')[0] ?? path).replace(/\/+$/, '') || '/';

    const courseMatch = /^\/courses\/([^/]+)$/.exec(clean);
    if (courseMatch) {
      const course = await this.prisma.course.findFirst({
        where: { slug: decodeURIComponent(courseMatch[1] ?? ''), status: 'PUBLISHED', deletedAt: null },
        select: { title: true, shortDescription: true, description: true, thumbnailUrl: true },
      });
      if (!course) return null;
      return {
        title: `${course.title} — إترا`,
        description: trim(course.shortDescription ?? course.description ?? 'دورة على منصة إترا التعليمية.'),
        canonical: `${this.origin}${clean}`,
        image: course.thumbnailUrl ?? undefined,
        type: 'website',
      };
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
        },
      });
      if (!bootcamp) return null;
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
      return {
        title: `${bootcamp.title} — معسكرات إترا`,
        description: trim(
          when +
            (bootcamp.shortDescription ??
              bootcamp.description ??
              'معسكر مباشر مع مرشد على منصة إترا.'),
        ),
        canonical: `${this.origin}${clean}`,
        image: bootcamp.thumbnailUrl ?? undefined,
        type: 'website',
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

    const staticPage = STATIC_PAGES[clean];
    if (staticPage) {
      return {
        title: staticPage.title,
        description: staticPage.description,
        canonical: `${this.origin}${clean === '/' ? '' : clean}` || this.origin,
        type: 'website',
      };
    }

    return null;
  }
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
