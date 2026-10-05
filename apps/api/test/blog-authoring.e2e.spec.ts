import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyTestEnv,
  captureOtpCodes,
  createTestApp,
  hasTestDatabase,
  resetTestSchema,
  unwrap,
} from './e2e-setup';
import { accountAs } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';

/**
 * المدوّنة على قاعدة حقيقية: المرشد يكتب بالكتل ويرسل، والأدمن يقبل أو يطلب
 * تعديلاً، ولا يرى القارئ إلا المنشور — وتعديل المنشور لا يمسّه قبل اعتماده.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;

const words = (n: number) => Array.from({ length: n }, (_, i) => `كلمة${i}`).join(' ');

function article(overrides: Record<string, unknown> = {}) {
  return {
    title: 'دليلك لبدء تطوير الويب',
    excerpt: 'خطوات عملية قصيرة لمن يبدأ رحلته في تطوير الويب من الصفر حتى أول مشروع.',
    coverImageUrl: 'https://cdn.etra.test/blog/cover.webp',
    blocks: [
      { id: 'h1', type: 'heading', level: 2, text: 'من أين أبدأ؟' },
      { id: 'p1', type: 'paragraph', text: `ابدأ **بالأساسيات** ثم ${words(130)}` },
      { id: 'i1', type: 'image', url: 'https://cdn.etra.test/blog/shot.webp', alt: 'شاشة محرّر الشيفرة', caption: 'محرّر الشيفرة', size: 'wide' },
      { id: 'q1', type: 'quote', text: 'التعلّم بالممارسة أسرع طريق.', cite: 'مرشد إترا' },
    ],
    ...overrides,
  };
}

describeE2E('المدوّنة: كتابة المرشد ومراجعة الأدمن (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = '';
  let mentor = '';
  let otherMentor = '';
  let student = '';
  let mentorId = '';
  let postId = '';
  let slug = '';

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'blog-admin@ops.test', 'أدمن المدونة')).token;
    const m = await accountAs(http, prisma, codes, 'MENTOR', 'blog-mentor@ops.test', 'سارة المرشدة');
    mentor = m.token;
    mentorId = m.id;
    otherMentor = (await accountAs(http, prisma, codes, 'MENTOR', 'blog-mentor2@ops.test', 'مرشد آخر')).token;
    student = (await accountAs(http, prisma, codes, 'STUDENT', 'blog-student@ops.test')).token;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
  });

  it('الطالب لا يكتب في المدونة، والمرشد يحفظ مسودّة ناقصة', async () => {
    await http().post('/api/blog/mine').set(as(student)).send(article()).expect(403);
    const res = await http()
      .post('/api/blog/mine')
      .set(as(mentor))
      .send({ title: 'مسودة أولى', blocks: [{ id: 'p', type: 'paragraph', text: '' }] })
      .expect(201);
    const draft = unwrap<{ id: string; status: string; slug: string }>(res.body);
    expect(draft.status).toBe('DRAFT');
    expect(draft.slug).toMatch(/^article-[0-9a-f]{6}$/);
    postId = draft.id;
    slug = draft.slug;
  });

  it('يرفض كتلة HTML أو صورة برابط javascript', async () => {
    await http()
      .put(`/api/blog/mine/${postId}`)
      .set(as(mentor))
      .send({ title: 'مسودة', blocks: [{ id: 'x', type: 'html', html: '<script>' }] })
      .expect(400);
    await http()
      .put(`/api/blog/mine/${postId}`)
      .set(as(mentor))
      .send({ title: 'مسودة', blocks: [{ id: 'x', type: 'image', url: 'javascript:alert(1)' }] })
      .expect(400);
  });

  it('لا يُرسل للمراجعة ناقصاً، ويوضّح السبب', async () => {
    const res = await http().post(`/api/blog/mine/${postId}/submit`).set(as(mentor)).expect(400);
    expect(JSON.stringify(res.body)).toContain('المقال غير مكتمل');
  });

  it('مرشد آخر لا يرى مسودّة غيره ولا يعدّلها', async () => {
    await http().get(`/api/blog/mine/${postId}`).set(as(otherMentor)).expect(404);
    await http().put(`/api/blog/mine/${postId}`).set(as(otherMentor)).send(article()).expect(404);
  });

  it('المكتمل يُرسل، ويُشعر الأدمن، ولا يظهر للقرّاء قبل القبول', async () => {
    await http().put(`/api/blog/mine/${postId}`).set(as(mentor)).send(article()).expect(200);
    const sent = await http().post(`/api/blog/mine/${postId}/submit`).set(as(mentor)).expect(201);
    expect(unwrap<{ status: string }>(sent.body).status).toBe('PENDING_REVIEW');

    const row = await prisma.blogPost.findUniqueOrThrow({ where: { id: postId } });
    expect(row.content).toContain('ابدأ بالأساسيات');
    expect(row.content).not.toContain('**');
    expect(await prisma.notification.count({ where: { title: 'مقال بانتظار المراجعة' } })).toBeGreaterThan(0);

    await http().get(`/api/blog/posts/${slug}`).expect(404);
    const list = await http().get('/api/blog/posts').expect(200);
    expect(unwrap<{ total: number }>(list.body).total).toBe(0);
  });

  it('طلب التعديل يحتاج ملاحظة تصل الكاتب', async () => {
    await http()
      .post(`/api/blog/admin/posts/${postId}/review`)
      .set(as(admin))
      .send({ decision: 'REQUEST_CHANGES' })
      .expect(400);
    await http()
      .post(`/api/blog/admin/posts/${postId}/review`)
      .set(as(admin))
      .send({ decision: 'REQUEST_CHANGES', note: 'أضف مثالاً عملياً بعد الصورة.' })
      .expect(201);
    const mine = unwrap<Array<{ id: string; status: string; reviewNote: string }>>(
      (await http().get('/api/blog/mine').set(as(mentor)).expect(200)).body,
    );
    expect(mine.find((p) => p.id === postId)).toMatchObject({
      status: 'CHANGES_REQUESTED',
      reviewNote: 'أضف مثالاً عملياً بعد الصورة.',
    });
    expect(await prisma.notification.count({ where: { userId: mentorId, title: 'مقالك يحتاج تعديلاً قبل النشر' } })).toBe(1);
  });

  it('بعد القبول يُنشر بكتله وكاتبه ومقالات ذات صلة', async () => {
    await http().put(`/api/blog/mine/${postId}`).set(as(mentor)).send(article()).expect(200);
    await http().post(`/api/blog/mine/${postId}/submit`).set(as(mentor)).expect(201);
    await http()
      .post(`/api/blog/admin/posts/${postId}/review`)
      .set(as(admin))
      .send({ decision: 'APPROVE' })
      .expect(201);

    const res = await http().get(`/api/blog/posts/${slug}`).expect(200);
    const post = unwrap<{
      blocks: Array<{ type: string }>;
      author: { fullName: string };
      related: unknown[];
      reviewNote?: unknown;
      revision?: unknown;
    }>(res.body);
    expect(post.blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'image', 'quote']);
    expect(post.author.fullName).toBe('سارة المرشدة');
    expect(post).not.toHaveProperty('reviewNote');
    expect(post).not.toHaveProperty('revision');
    expect(Array.isArray(post.related)).toBe(true);
    expect(await prisma.notification.count({ where: { userId: mentorId, title: 'نُشر مقالك في مدوّنة إترا 🎉' } })).toBe(1);
  });

  it('تعديل المنشور لا يظهر للقرّاء حتى يُعتمد', async () => {
    const edited = article({ title: 'دليلك المحدَّث لبدء تطوير الويب' });
    await http().put(`/api/blog/mine/${postId}`).set(as(mentor)).send(edited).expect(200);
    let live = unwrap<{ title: string }>((await http().get(`/api/blog/posts/${slug}`).expect(200)).body);
    expect(live.title).toBe('دليلك لبدء تطوير الويب');

    const editing = unwrap<{ editing: { title: string } }>(
      (await http().get(`/api/blog/mine/${postId}`).set(as(mentor)).expect(200)).body,
    );
    expect(editing.editing.title).toBe('دليلك المحدَّث لبدء تطوير الويب');

    await http().post(`/api/blog/mine/${postId}/submit`).set(as(mentor)).expect(201);
    await http()
      .post(`/api/blog/admin/posts/${postId}/review`)
      .set(as(admin))
      .send({ decision: 'APPROVE' })
      .expect(201);
    live = unwrap<{ title: string }>((await http().get(`/api/blog/posts/${slug}`).expect(200)).body);
    expect(live.title).toBe('دليلك المحدَّث لبدء تطوير الويب');
    const row = await prisma.blogPost.findUniqueOrThrow({ where: { id: postId } });
    expect(row.revision).toBeNull();
    expect(row.status).toBe('PUBLISHED');
  });

  it('المرشد لا يحذف المنشور، والأدمن يميّزه ويدير التصنيفات', async () => {
    await http().delete(`/api/blog/mine/${postId}`).set(as(mentor)).expect(403);

    const category = unwrap<{ id: string }>(
      (await http().post('/api/blog/admin/categories').set(as(admin)).send({ name: 'تطوير الويب' }).expect(201)).body,
    );
    await http().post('/api/blog/admin/categories').set(as(admin)).send({ name: 'تطوير الويب' }).expect(409);
    await http().patch(`/api/blog/posts/${postId}`).set(as(admin)).send({ categoryId: category.id }).expect(200);
    await http().patch(`/api/blog/admin/posts/${postId}/featured`).set(as(admin)).send({ featured: true }).expect(200);

    const featured = unwrap<{ id: string; category: { name: string } }>(
      (await http().get('/api/blog/featured').expect(200)).body,
    );
    expect(featured).toMatchObject({ id: postId, category: { name: 'تطوير الويب' } });

    await http().delete(`/api/blog/admin/categories/${category.id}`).set(as(admin)).expect(200);
    expect((await prisma.blogPost.findUniqueOrThrow({ where: { id: postId } })).categoryId).toBeNull();
  });

  it('الأدمن ينشر مقاله مباشرة، والمقال القديم بنصّه يبقى صالحاً', async () => {
    const legacy = unwrap<{ id: string; slug: string }>(
      (
        await http()
          .post('/api/blog/posts')
          .set(as(admin))
          .send({ title: 'مقال بالنص القديم', slug: 'legacy-text', content: 'نص قديم', status: 'PUBLISHED' })
          .expect(201)
      ).body,
    );
    const shown = unwrap<{ blocks: unknown; content: string }>(
      (await http().get(`/api/blog/posts/${legacy.slug}`).expect(200)).body,
    );
    expect(shown.blocks).toBeNull();
    expect(shown.content).toBe('نص قديم');

    await http()
      .post('/api/blog/posts')
      .set(as(admin))
      .send({ ...article({ coverImageUrl: '' }), status: 'PUBLISHED' })
      .expect(400);
  });
});
