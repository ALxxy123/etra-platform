import { z } from 'zod';

/**
 * مقال المدوّنة كتلٌ مرتّبة — لا HTML.
 *
 * المتن القديم نصّ واحد، فلا صورة بين فقرتين ولا تعليق تحت صورة ولا ترتيب
 * يختاره الكاتب. والكتل تحلّ ذلك دون أن يصل HTML من مستخدم إلى الصفحة: كل
 * كتلة بيانات معروفة الشكل يرسمها الموقع بنفسه، فلا ثغرة XSS ولا تنقية تُنسى.
 *
 * الشكل هنا متساهل عن قصد (نصوص قد تكون فارغة، وصورة بلا رابط بعد): المسودّة
 * تُحفظ ناقصة كما يكتبها صاحبها. والاكتمال يُفحص عند الإرسال للمراجعة وعند
 * النشر في `blogPublishIssues` — الخادم والواجهة يقرآن القائمة نفسها.
 */

const id = z.string().trim().min(1).max(40);
const text = (max: number) => z.string().max(max, `النص أطول من ${max} حرفاً`);
/** رابط صورة أو رابط خارجي — http(s) فقط: لا `javascript:` ولا `data:`. */
const httpUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'الرابط يجب أن يبدأ بـ http أو https');

export const BLOG_IMAGE_SIZES = ['normal', 'wide', 'full'] as const;
export const BLOG_CALLOUT_TONES = ['info', 'tip', 'warning'] as const;

const imageItem = z.object({
  url: httpUrl,
  alt: text(200).default(''),
  caption: text(300).default(''),
});

export const blogBlockSchema = z.discriminatedUnion('type', [
  z.object({ id, type: z.literal('paragraph'), text: text(6000) }),
  z.object({ id, type: z.literal('heading'), level: z.union([z.literal(2), z.literal(3)]), text: text(160) }),
  z.object({
    id,
    type: z.literal('image'),
    url: httpUrl,
    alt: text(200).default(''),
    caption: text(300).default(''),
    size: z.enum(BLOG_IMAGE_SIZES).default('normal'),
  }),
  z.object({ id, type: z.literal('gallery'), images: z.array(imageItem).max(6), caption: text(300).default('') }),
  z.object({ id, type: z.literal('quote'), text: text(1200), cite: text(120).default('') }),
  z.object({
    id,
    type: z.literal('list'),
    style: z.enum(['bullet', 'number']).default('bullet'),
    items: z.array(text(600)).max(40),
  }),
  z.object({
    id,
    type: z.literal('callout'),
    tone: z.enum(BLOG_CALLOUT_TONES).default('info'),
    title: text(80).default(''),
    text: text(1200),
  }),
  z.object({ id, type: z.literal('code'), language: text(30).default(''), code: text(10000) }),
  z.object({ id, type: z.literal('divider') }),
]);

export type BlogBlock = z.infer<typeof blogBlockSchema>;
export type BlogBlockType = BlogBlock['type'];

export const blogBlocksSchema = z.array(blogBlockSchema).max(150, 'المقال أطول من ١٥٠ كتلة');

/** ما يكتبه الكاتب — مرشداً كان أو أدمن. */
export const blogPostInputSchema = z.object({
  title: z.string().trim().min(3, 'العنوان قصير جداً').max(160),
  excerpt: z.string().trim().max(300).optional().default(''),
  coverImageUrl: httpUrl.optional().default(''),
  categoryId: z.string().uuid().nullable().optional(),
  blocks: blogBlocksSchema.default([]),
});
export type BlogPostInput = z.infer<typeof blogPostInputSchema>;

// ─────────────────────────── النص المسطّح ───────────────────────────

/** `**غامق**` و`[نص](رابط)` — كل ما يُكتب داخل الفقرة من تنسيق. */
export function stripInlineMarks(value: string): string {
  return value.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
}

/**
 * نصّ المقال المسطّح — يُحفظ في `content` للبحث ووقت القراءة والملخّص.
 * الصور تُسهم بوصفها وتعليقها: ما يقرؤه قارئ الشاشة هو ما يُبحث فيه.
 */
export function blogBlocksToPlainText(blocks: readonly BlogBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'paragraph':
        parts.push(stripInlineMarks(block.text));
        break;
      case 'heading':
        parts.push(`## ${block.text}`);
        break;
      case 'quote':
        parts.push(block.cite ? `«${block.text}» — ${block.cite}` : `«${block.text}»`);
        break;
      case 'list':
        parts.push(block.items.map((item) => `- ${stripInlineMarks(item)}`).join('\n'));
        break;
      case 'callout':
        parts.push([block.title, stripInlineMarks(block.text)].filter(Boolean).join(': '));
        break;
      case 'code':
        parts.push(block.code);
        break;
      case 'image':
        parts.push([block.alt, block.caption].filter(Boolean).join(' — '));
        break;
      case 'gallery':
        parts.push(
          [...block.images.map((img) => [img.alt, img.caption].filter(Boolean).join(' — ')), block.caption]
            .filter(Boolean)
            .join('\n'),
        );
        break;
      case 'divider':
        break;
    }
  }
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n');
}

export function blogWordCount(blocks: readonly BlogBlock[]): number {
  return blogBlocksToPlainText(blocks.filter((b) => b.type !== 'code')).split(/\s+/).filter(Boolean).length;
}

/** عناوين المقال لجدول المحتويات — بمعرّف الكتلة مرساةً ثابتة. */
export function blogOutline(blocks: readonly BlogBlock[]): Array<{ id: string; level: 2 | 3; text: string }> {
  return blocks
    .filter((b): b is Extract<BlogBlock, { type: 'heading' }> => b.type === 'heading' && b.text.trim() !== '')
    .map((b) => ({ id: b.id, level: b.level, text: b.text.trim() }));
}

// ─────────────────────────── الاكتمال ───────────────────────────

export const BLOG_MIN_WORDS = 120;
export const BLOG_MIN_EXCERPT = 40;

const BLOCK_NAMES: Record<BlogBlockType, string> = {
  paragraph: 'فقرة',
  heading: 'عنوان',
  image: 'صورة',
  gallery: 'معرض صور',
  quote: 'اقتباس',
  list: 'قائمة',
  callout: 'ملاحظة',
  code: 'شيفرة',
  divider: 'فاصل',
};

export type BlogIssue = { blockId?: string; message: string };

/**
 * ما يمنع المقال من الإرسال للمراجعة أو النشر — بلغة الكاتب لا لغة المخطط.
 * فارغةٌ تعني جاهزاً. كل مشكلة في كتلة تحمل معرّفها لتُعلَّم في المحرّر.
 */
export function blogPublishIssues(post: {
  title: string;
  excerpt?: string | null;
  coverImageUrl?: string | null;
  blocks: readonly BlogBlock[];
}): BlogIssue[] {
  const issues: BlogIssue[] = [];
  if (post.title.trim().length < 8) issues.push({ message: 'اكتب عنواناً واضحاً (٨ أحرف على الأقل).' });
  if ((post.excerpt ?? '').trim().length < BLOG_MIN_EXCERPT)
    issues.push({ message: `اكتب ملخّصاً يظهر في بطاقة المقال (${BLOG_MIN_EXCERPT} حرفاً على الأقل).` });
  if (!(post.coverImageUrl ?? '').trim()) issues.push({ message: 'أضف صورة غلاف للمقال.' });
  if (blogWordCount(post.blocks) < BLOG_MIN_WORDS)
    issues.push({ message: `المقال قصير — اكتب ${BLOG_MIN_WORDS} كلمة على الأقل.` });

  post.blocks.forEach((block, index) => {
    const where = `${BLOCK_NAMES[block.type]} رقم ${(index + 1).toLocaleString('ar-SA')}`;
    const fail = (message: string) => issues.push({ blockId: block.id, message: `${where}: ${message}` });
    switch (block.type) {
      case 'paragraph':
      case 'heading':
      case 'quote':
      case 'callout':
        if (!block.text.trim()) fail('فارغة — اكتبها أو احذفها.');
        break;
      case 'code':
        if (!block.code.trim()) fail('فارغة — اكتبها أو احذفها.');
        break;
      case 'list':
        if (!block.items.some((item) => item.trim())) fail('بلا عناصر.');
        break;
      case 'image':
        if (!block.url) fail('لم تُرفع الصورة بعد.');
        else if (block.alt.trim().length < 3) fail('اكتب وصفاً للصورة (لمن لا يراها ولمحركات البحث).');
        break;
      case 'gallery':
        if (block.images.length < 2) fail('المعرض يحتاج صورتين على الأقل.');
        else if (block.images.some((img) => !img.url || img.alt.trim().length < 3))
          fail('ارفع كل الصور واكتب وصفاً لكل صورة.');
        break;
      case 'divider':
        break;
    }
  });
  return issues;
}

// ─────────────────────────── الرابط ───────────────────────────

/**
 * رابط المقال من عنوانه. الأحرف اللاتينية والأرقام تبقى، والعربية لا تُكتب
 * في الرابط (تتحوّل إلى ترميز طويل عند المشاركة) — فعنوان عربي خالص يأخذ
 * بادئة ثابتة واللاحقة الفريدة يضيفها الخادم.
 */
export function blogSlugBase(title: string): string {
  const latin = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return latin.length >= 3 ? latin : 'article';
}

export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
