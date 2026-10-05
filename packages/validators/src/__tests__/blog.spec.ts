import { describe, expect, it } from 'vitest';
import {
  blogBlockSchema,
  blogBlocksToPlainText,
  blogOutline,
  blogPostInputSchema,
  blogPublishIssues,
  blogSlugBase,
  stripInlineMarks,
  type BlogBlock,
} from '../blog.schema.js';

const words = (n: number) => Array.from({ length: n }, (_, i) => `كلمة${i}`).join(' ');

const complete: BlogBlock[] = [
  { id: 'h1', type: 'heading', level: 2, text: 'مقدمة' },
  { id: 'p1', type: 'paragraph', text: words(130) },
  { id: 'i1', type: 'image', url: 'https://cdn.etra.sa/a.webp', alt: 'لوحة تحكم', caption: 'شكل ١', size: 'wide' },
];

describe('blog blocks', () => {
  it('rejects scripts and data URLs in images', () => {
    for (const url of ['javascript:alert(1)', 'data:image/png;base64,xx']) {
      expect(blogBlockSchema.safeParse({ id: 'x', type: 'image', url }).success).toBe(false);
    }
    expect(blogBlockSchema.safeParse({ id: 'x', type: 'image', url: '' }).success).toBe(true);
  });

  it('rejects unknown block types and heading levels', () => {
    expect(blogBlockSchema.safeParse({ id: 'x', type: 'html', html: '<b>' }).success).toBe(false);
    expect(blogBlockSchema.safeParse({ id: 'x', type: 'heading', level: 1, text: 'a' }).success).toBe(false);
  });

  it('keeps draft input lenient', () => {
    const parsed = blogPostInputSchema.parse({ title: 'مسودة', blocks: [{ id: 'p', type: 'paragraph', text: '' }] });
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.excerpt).toBe('');
  });

  it('flattens blocks to searchable text without markup', () => {
    const text = blogBlocksToPlainText([
      { id: 'a', type: 'paragraph', text: 'اقرأ **هذا** و[الدليل](https://etra.sa)' },
      { id: 'b', type: 'image', url: 'https://x.test/a.png', alt: 'رسم', caption: 'تعليق', size: 'normal' },
      { id: 'c', type: 'divider' },
    ]);
    expect(text).toBe('اقرأ هذا والدليل\n\nرسم — تعليق');
    expect(stripInlineMarks('**x** [y](https://z.test)')).toBe('x y');
  });

  it('builds the outline from non-empty headings', () => {
    expect(blogOutline([...complete, { id: 'h2', type: 'heading', level: 3, text: ' ' }])).toEqual([
      { id: 'h1', level: 2, text: 'مقدمة' },
    ]);
  });
});

describe('publish readiness', () => {
  const base = { title: 'كيف تبدأ في تطوير الويب', excerpt: 'دليل عملي قصير لمن يبدأ رحلته في تطوير الويب.', coverImageUrl: 'https://cdn.etra.sa/c.webp' };

  it('accepts a complete article', () => {
    expect(blogPublishIssues({ ...base, blocks: complete })).toEqual([]);
  });

  it('names every missing piece and points at the block', () => {
    const issues = blogPublishIssues({
      title: 'قصير',
      excerpt: '',
      coverImageUrl: '',
      blocks: [
        { id: 'p', type: 'paragraph', text: '' },
        { id: 'img', type: 'image', url: 'https://x.test/a.png', alt: '', caption: '', size: 'normal' },
      ],
    });
    expect(issues.map((i) => i.message).join('|')).toMatch(/عنوان.*ملخّص.*غلاف.*قصير/);
    expect(issues.find((i) => i.blockId === 'p')?.message).toContain('فقرة رقم ١');
    expect(issues.find((i) => i.blockId === 'img')?.message).toContain('وصفاً للصورة');
  });
});

describe('slug', () => {
  it('keeps latin words and falls back for Arabic titles', () => {
    expect(blogSlugBase('Learn React in 30 Days!')).toBe('learn-react-in-30-days');
    expect(blogSlugBase('تعلّم البرمجة')).toBe('article');
    expect(blogSlugBase('دليل SQL للمبتدئين')).toBe('sql');
  });
});
