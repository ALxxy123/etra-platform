import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type BlogComment, type BlogPost } from '@prisma/client';
import type { PaginatedResult } from '@etra/types';
import {
  blogBlocksSchema,
  blogBlocksToPlainText,
  blogPublishIssues,
  blogSlugBase,
  type BlogBlock,
  type BlogPostInput,
} from '@etra/validators';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AdminPostDto,
  CategoryDto,
  CreateCommentDto,
  ReviewPostDto,
} from './dto/blog.dto';

/**
 * المدوّنة: يكتب المرشد والأدمن، ولا يُنشر مقال مرشد إلا بموافقة الأدمن.
 *
 * ## دورة المقال
 *
 * مسودّة ← بانتظار المراجعة ← منشور، أو ← مطلوب تعديل (بملاحظة) فيعدّله
 * صاحبه ويعيد الإرسال. والأدمن ينشر مقاله مباشرة: هو المراجِع.
 *
 * ## تعديل المنشور
 *
 * تعديل المرشد على مقال منشور لا يمسّ المنشور: يُحفظ في `revision` ويُرسل
 * للمراجعة، والقارئ يرى النسخة المعتمدة حتى يُعتمد التعديل. وإلا صار
 * «النشر بموافقة» قابلاً للالتفاف بتعديل بعد النشر.
 *
 * ## المتن
 *
 * `blocks` هي المقال، و`content` نصّها المسطّح يُشتقّ هنا عند كل حفظ — للبحث
 * ووقت القراءة والملخّص وخريطة الموقع. المقالات القديمة بلا كتل تبقى بنصّها.
 */

const AUTHOR_PUBLIC = {
  select: { id: true, fullName: true, avatarUrl: true, bio: true, role: true },
} as const;

/** ما يراه القارئ — لا ملاحظات المراجعة ولا التعديل المقترح. */
const PUBLIC_POST_SELECT = {
  id: true,
  title: true,
  slug: true,
  excerpt: true,
  content: true,
  blocks: true,
  coverImageUrl: true,
  publishedAt: true,
  updatedAt: true,
  viewCount: true,
  isFeatured: true,
  category: { select: { id: true, name: true, slug: true } },
  author: AUTHOR_PUBLIC,
} satisfies Prisma.BlogPostSelect;

const CARD_SELECT = {
  id: true,
  title: true,
  slug: true,
  excerpt: true,
  content: true,
  coverImageUrl: true,
  publishedAt: true,
  viewCount: true,
  isFeatured: true,
  category: { select: { id: true, name: true, slug: true } },
  author: { select: { id: true, fullName: true, avatarUrl: true, role: true } },
} satisfies Prisma.BlogPostSelect;

type Revision = {
  title: string;
  excerpt: string;
  coverImageUrl: string;
  categoryId: string | null;
  blocks: BlogBlock[];
};

type Editable = {
  title: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  blocks: BlogBlock[];
};

function parseBlocks(value: unknown): BlogBlock[] {
  const parsed = blogBlocksSchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

@Injectable()
export class BlogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────────────────────── القارئ ─────────────────────────────

  /**
   * البحث على الخادم لا على العميل: القائمة مُرقَّمة صفحاتٍ، فتصفيةٌ في
   * المتصفّح تبحث في الصفحة المعروضة وحدها وتنفي وجود ما هو موجود.
   */
  async listPublished(
    page = 1,
    pageSize = 10,
    categoryId?: string,
    search?: string,
    authorId?: string,
    excludeId?: string,
  ): Promise<PaginatedResult<unknown>> {
    const p = Math.max(1, Number.isFinite(page) ? page : 1);
    const size = Math.min(50, Math.max(1, Number.isFinite(pageSize) ? pageSize : 10));
    const term = search?.trim();
    const where: Prisma.BlogPostWhereInput = {
      status: 'PUBLISHED',
      deletedAt: null,
      ...(categoryId ? { categoryId } : {}),
      ...(authorId ? { authorId } : {}),
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(term
        ? {
            OR: [
              { title: { contains: term, mode: 'insensitive' } },
              { excerpt: { contains: term, mode: 'insensitive' } },
              { content: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({
        where,
        orderBy: { publishedAt: 'desc' },
        skip: (p - 1) * size,
        take: size,
        select: CARD_SELECT,
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { items, total, page: p, pageSize: size, totalPages: Math.ceil(total / size) };
  }

  /** المقال المميّز — يختاره الأدمن، وإلا فالأحدث. */
  async featured() {
    return (
      (await this.prisma.blogPost.findFirst({
        where: { status: 'PUBLISHED', deletedAt: null, isFeatured: true },
        orderBy: { publishedAt: 'desc' },
        select: CARD_SELECT,
      })) ??
      (await this.prisma.blogPost.findFirst({
        where: { status: 'PUBLISHED', deletedAt: null },
        orderBy: { publishedAt: 'desc' },
        select: CARD_SELECT,
      }))
    );
  }

  async getBySlug(slug: string) {
    const post = await this.prisma.blogPost.findFirst({
      where: { slug, status: 'PUBLISHED', deletedAt: null },
      select: { ...PUBLIC_POST_SELECT, categoryId: true },
    });
    if (!post) throw new NotFoundException('المقال غير موجود');
    await this.prisma.blogPost.update({
      where: { id: post.id },
      data: { viewCount: { increment: 1 } },
    });
    // «اقرأ أيضاً»: من التصنيف نفسه أولاً، ثم الأحدث تكملةً.
    const sameCategory = post.categoryId
      ? await this.prisma.blogPost.findMany({
          where: { status: 'PUBLISHED', deletedAt: null, categoryId: post.categoryId, id: { not: post.id } },
          orderBy: { publishedAt: 'desc' },
          take: 3,
          select: CARD_SELECT,
        })
      : [];
    const filler =
      sameCategory.length < 3
        ? await this.prisma.blogPost.findMany({
            where: {
              status: 'PUBLISHED',
              deletedAt: null,
              id: { notIn: [post.id, ...sameCategory.map((r) => r.id)] },
            },
            orderBy: { publishedAt: 'desc' },
            take: 3 - sameCategory.length,
            select: CARD_SELECT,
          })
        : [];
    const { categoryId: _categoryId, ...rest } = post;
    return { ...rest, blocks: post.blocks ? parseBlocks(post.blocks) : null, related: [...sameCategory, ...filler] };
  }

  listCategories() {
    return this.prisma.blogCategory.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, description: true },
    });
  }

  // ───────────────────────────── الكاتب (المرشد) ─────────────────────────────

  listMine(authorId: string) {
    return this.prisma.blogPost.findMany({
      where: { authorId, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        coverImageUrl: true,
        status: true,
        viewCount: true,
        publishedAt: true,
        submittedAt: true,
        updatedAt: true,
        reviewNote: true,
        revisionSubmittedAt: true,
        revisionNote: true,
        revision: true,
        category: { select: { id: true, name: true } },
      },
    });
  }

  /** المقال للتحرير — بنسخة التعديل المقترح إن وُجدت، فالمحرّر يكمل منها. */
  async getMine(authorId: string, id: string) {
    const post = await this.ownPost(authorId, id);
    const revision = post.revision as Revision | null;
    return {
      ...this.editorView(post),
      editing: revision
        ? { ...revision, blocks: parseBlocks(revision.blocks) }
        : null,
    };
  }

  async createMine(authorId: string, input: BlogPostInput) {
    const data = this.contentData(input);
    const post = await this.prisma.blogPost.create({
      data: {
        ...data,
        authorId,
        slug: await this.uniqueSlug(input.title),
        status: 'DRAFT',
      },
    });
    return this.editorView(post);
  }

  async updateMine(authorId: string, id: string, input: BlogPostInput) {
    const post = await this.ownPost(authorId, id);
    await this.ensureCategory(input.categoryId);
    if (post.status === 'PUBLISHED') {
      // المنشور يبقى كما هو؛ التعديل ينتظر المراجعة.
      const revision: Revision = {
        title: input.title,
        excerpt: input.excerpt ?? '',
        coverImageUrl: input.coverImageUrl ?? '',
        categoryId: input.categoryId ?? null,
        blocks: input.blocks,
      };
      const updated = await this.prisma.blogPost.update({
        where: { id },
        data: { revision: revision as unknown as Prisma.InputJsonValue },
      });
      return this.editorView(updated);
    }
    if (post.status === 'ARCHIVED') throw new BadRequestException('المقال مؤرشف — لا يُعدَّل.');
    const updated = await this.prisma.blogPost.update({ where: { id }, data: this.contentData(input) });
    return this.editorView(updated);
  }

  /** إرسال للمراجعة — المقال الجديد أو التعديل على المنشور. */
  async submitMine(authorId: string, id: string) {
    const post = await this.ownPost(authorId, id);
    const author = await this.prisma.user.findUnique({ where: { id: authorId }, select: { fullName: true } });

    if (post.status === 'PUBLISHED') {
      const revision = post.revision as Revision | null;
      if (!revision) throw new BadRequestException('لا تعديل محفوظ لإرساله.');
      this.assertReady({ ...revision, blocks: parseBlocks(revision.blocks) });
      const updated = await this.prisma.blogPost.update({
        where: { id },
        data: { revisionSubmittedAt: new Date(), revisionNote: null },
      });
      await this.notifyReviewers(updated, `${author?.fullName ?? 'مرشد'} اقترح تعديلاً على «${updated.title}».`, 'revision');
      return this.editorView(updated);
    }
    if (post.status !== 'DRAFT' && post.status !== 'CHANGES_REQUESTED') {
      throw new ConflictException('المقال قيد المراجعة بالفعل.');
    }
    this.assertReady(this.editable(post));
    const updated = await this.prisma.blogPost.update({
      where: { id },
      data: { status: 'PENDING_REVIEW', submittedAt: new Date(), reviewNote: null },
    });
    await this.notifyReviewers(updated, `${author?.fullName ?? 'مرشد'} أرسل مقالاً للمراجعة: «${updated.title}».`, 'post');
    return this.editorView(updated);
  }

  /** سحب من المراجعة للعودة إلى التحرير. */
  async withdrawMine(authorId: string, id: string) {
    const post = await this.ownPost(authorId, id);
    if (post.status === 'PENDING_REVIEW') {
      return this.editorView(
        await this.prisma.blogPost.update({ where: { id }, data: { status: 'DRAFT', submittedAt: null } }),
      );
    }
    if (post.status === 'PUBLISHED' && post.revisionSubmittedAt) {
      return this.editorView(
        await this.prisma.blogPost.update({ where: { id }, data: { revisionSubmittedAt: null } }),
      );
    }
    throw new BadRequestException('لا شيء قيد المراجعة لسحبه.');
  }

  /** التخلّي عن تعديل غير معتمد على مقال منشور. */
  async discardRevision(authorId: string, id: string) {
    await this.ownPost(authorId, id);
    return this.editorView(
      await this.prisma.blogPost.update({
        where: { id },
        data: { revision: Prisma.DbNull, revisionSubmittedAt: null, revisionNote: null },
      }),
    );
  }

  /** الكاتب يحذف ما لم يُنشر؛ حذف المنشور للأدمن وحده. */
  async deleteMine(authorId: string, id: string) {
    const post = await this.ownPost(authorId, id);
    if (post.status === 'PUBLISHED') {
      throw new ForbiddenException('المقال منشور — اطلب من الإدارة إلغاء نشره.');
    }
    await this.prisma.blogPost.update({ where: { id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  // ───────────────────────────── الأدمن ─────────────────────────────

  listAllForAdmin() {
    return this.prisma.blogPost.findMany({
      where: { deletedAt: null },
      orderBy: [{ updatedAt: 'desc' }],
      take: 300,
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        coverImageUrl: true,
        status: true,
        viewCount: true,
        isFeatured: true,
        publishedAt: true,
        submittedAt: true,
        updatedAt: true,
        reviewNote: true,
        revisionSubmittedAt: true,
        revisionNote: true,
        category: { select: { id: true, name: true } },
        author: { select: { id: true, fullName: true, email: true, role: true, avatarUrl: true } },
      },
    });
  }

  async getForAdmin(id: string) {
    const post = await this.prisma.blogPost.findFirst({
      where: { id, deletedAt: null },
      include: {
        author: { select: { id: true, fullName: true, email: true, role: true, avatarUrl: true, bio: true } },
        category: { select: { id: true, name: true } },
      },
    });
    if (!post) throw new NotFoundException('المقال غير موجود');
    const revision = post.revision as Revision | null;
    return {
      ...this.editorView(post),
      author: post.author,
      category: post.category,
      isFeatured: post.isFeatured,
      viewCount: post.viewCount,
      editing: revision ? { ...revision, blocks: parseBlocks(revision.blocks) } : null,
    };
  }

  /** الأدمن يكتب وينشر مباشرة — هو المراجِع. */
  async createPost(authorId: string, dto: AdminPostDto): Promise<BlogPost> {
    await this.ensureCategory(dto.categoryId);
    const slug = dto.slug ? await this.assertSlugFree(dto.slug) : await this.uniqueSlug(dto.title);
    const status = dto.status ?? 'DRAFT';
    const data = this.contentData(dto, dto.content);
    if (status === 'PUBLISHED' && dto.blocks.length) this.assertReady(this.editable({ ...data, blocks: dto.blocks }));
    return this.prisma.blogPost.create({
      data: {
        ...data,
        slug,
        authorId,
        status,
        ...(status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      },
    });
  }

  async updatePost(id: string, dto: Partial<AdminPostDto>): Promise<BlogPost> {
    const post = await this.ensurePost(id);
    if (dto.categoryId !== undefined) await this.ensureCategory(dto.categoryId);
    if (dto.slug && dto.slug !== post.slug) await this.assertSlugFree(dto.slug);

    const hasContent =
      dto.title !== undefined || dto.blocks !== undefined || dto.content !== undefined || dto.excerpt !== undefined;
    const content = hasContent
      ? this.contentData(
          {
            title: dto.title ?? post.title,
            excerpt: dto.excerpt ?? post.excerpt ?? '',
            coverImageUrl: dto.coverImageUrl ?? post.coverImageUrl ?? '',
            categoryId: dto.categoryId !== undefined ? dto.categoryId : post.categoryId,
            blocks: dto.blocks ?? (post.blocks ? parseBlocks(post.blocks) : []),
          },
          dto.content ?? (dto.blocks === undefined && !post.blocks ? post.content : undefined),
        )
      : {
          ...(dto.coverImageUrl !== undefined ? { coverImageUrl: dto.coverImageUrl || null } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId ?? null } : {}),
        };

    const publishing = dto.status === 'PUBLISHED' && post.status !== 'PUBLISHED';
    // المقال القديم بلا كتل يُنشر بنصّه كما كان؛ مقال الكتل يُفحص اكتماله.
    const blocks = dto.blocks ?? (post.blocks ? parseBlocks(post.blocks) : null);
    if (publishing && blocks?.length) {
      this.assertReady({
        title: dto.title ?? post.title,
        excerpt: dto.excerpt ?? post.excerpt,
        coverImageUrl: dto.coverImageUrl ?? post.coverImageUrl,
        blocks,
      });
    }
    return this.prisma.blogPost.update({
      where: { id },
      data: {
        ...content,
        ...(dto.slug ? { slug: dto.slug } : {}),
        ...(dto.status ? { status: dto.status } : {}),
        ...(publishing ? { publishedAt: post.publishedAt ?? new Date(), reviewedAt: new Date() } : {}),
        ...(dto.status && dto.status !== 'PUBLISHED' ? { isFeatured: false } : {}),
      },
    });
  }

  async deletePost(id: string): Promise<BlogPost> {
    await this.ensurePost(id);
    return this.prisma.blogPost.update({
      where: { id },
      data: { deletedAt: new Date(), isFeatured: false },
    });
  }

  /**
   * قرار المراجعة — على مقال جديد أو على تعديل مقال منشور. طلب التعديل يحتاج
   * ملاحظة: الكاتب لا يعرف ما يصلحه بلا سبب.
   */
  async reviewPost(id: string, dto: ReviewPostDto, adminId: string) {
    const note = dto.note?.trim() || null;
    if (dto.decision === 'REQUEST_CHANGES' && !note) {
      throw new BadRequestException('اكتب للكاتب ما يحتاج تعديله.');
    }
    const post = await this.ensurePost(id);

    if (post.status === 'PUBLISHED' && post.revisionSubmittedAt) {
      const revision = post.revision as Revision;
      let updated: BlogPost;
      if (dto.decision === 'APPROVE') {
        const blocks = parseBlocks(revision.blocks);
        this.assertReady({ ...revision, blocks });
        await this.ensureCategory(revision.categoryId);
        updated = await this.prisma.blogPost.update({
          where: { id },
          data: {
            ...this.contentData({ ...revision, blocks }),
            revision: Prisma.DbNull,
            revisionSubmittedAt: null,
            revisionNote: null,
            reviewedById: adminId,
            reviewedAt: new Date(),
          },
        });
      } else {
        updated = await this.prisma.blogPost.update({
          where: { id },
          data: { revisionSubmittedAt: null, revisionNote: note, reviewedById: adminId, reviewedAt: new Date() },
        });
      }
      await this.notifyAuthor(updated, dto.decision, note, true);
      return updated;
    }

    if (post.status !== 'PENDING_REVIEW') throw new ConflictException('المقال ليس بانتظار المراجعة.');
    let updated: BlogPost;
    if (dto.decision === 'APPROVE') {
      this.assertReady(this.editable(post));
      updated = await this.prisma.blogPost.update({
        where: { id },
        data: {
          status: 'PUBLISHED',
          publishedAt: post.publishedAt ?? new Date(),
          reviewNote: note,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      });
    } else {
      updated = await this.prisma.blogPost.update({
        where: { id },
        data: { status: 'CHANGES_REQUESTED', reviewNote: note, reviewedById: adminId, reviewedAt: new Date() },
      });
    }
    await this.notifyAuthor(updated, dto.decision, note, false);
    return updated;
  }

  /** مقال مميّز واحد في الواجهة — تمييز مقال يرفع التمييز عن غيره. */
  async setFeatured(id: string, featured: boolean) {
    const post = await this.ensurePost(id);
    if (featured && post.status !== 'PUBLISHED') throw new BadRequestException('يُميَّز المقال المنشور فقط.');
    return this.prisma.$transaction(async (tx) => {
      if (featured) await tx.blogPost.updateMany({ where: { isFeatured: true }, data: { isFeatured: false } });
      return tx.blogPost.update({ where: { id }, data: { isFeatured: featured } });
    });
  }

  // ───── التصنيفات ─────

  async createCategory(dto: CategoryDto) {
    const name = dto.name.trim();
    const clash = await this.prisma.blogCategory.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null },
    });
    if (clash) throw new ConflictException('تصنيف بهذا الاسم موجود.');
    return this.prisma.blogCategory.create({
      data: { name, description: dto.description?.trim() || null, slug: await this.uniqueCategorySlug(name) },
    });
  }

  async updateCategory(id: string, dto: CategoryDto) {
    const category = await this.prisma.blogCategory.findFirst({ where: { id, deletedAt: null } });
    if (!category) throw new NotFoundException('التصنيف غير موجود');
    return this.prisma.blogCategory.update({
      where: { id },
      data: { name: dto.name.trim(), description: dto.description?.trim() || null },
    });
  }

  /** حذف التصنيف يُبقي مقالاته بلا تصنيف — لا يُحذف مقال بحذف وسم. */
  async deleteCategory(id: string) {
    const category = await this.prisma.blogCategory.findFirst({ where: { id, deletedAt: null } });
    if (!category) throw new NotFoundException('التصنيف غير موجود');
    await this.prisma.$transaction([
      this.prisma.blogPost.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
      this.prisma.blogCategory.update({ where: { id }, data: { deletedAt: new Date() } }),
    ]);
    return { deleted: true };
  }

  // ───────────────────────────── التعليقات ─────────────────────────────

  async addComment(userId: string, dto: CreateCommentDto): Promise<BlogComment> {
    const post = await this.ensurePost(dto.postId);
    if (post.status !== 'PUBLISHED') throw new NotFoundException('المقال غير موجود');

    // الفلترة تسبق الحفظ: التعليق المرفوض لا يصل قائمة المراجعة أصلاً
    const banned = await this.moderation.findBanned(dto.content);
    if (banned) {
      throw new BadRequestException('تعليقك يحتوي كلمة غير مسموح بها — عدّل النص وأعد الإرسال');
    }

    return this.prisma.blogComment.create({
      data: {
        postId: dto.postId,
        userId,
        parentId: dto.parentId,
        content: dto.content,
        isApproved: false, // يحتاج موافقة المشرف
      },
    });
  }

  listComments(postId: string) {
    return this.prisma.blogComment.findMany({
      where: { postId, isApproved: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { fullName: true, avatarUrl: true } } },
    });
  }

  /** التعليقات المنتظرة للمراجعة — الأقدم أولاً، فمن انتظر أطول يُقرأ أولاً. */
  listPendingComments() {
    return this.prisma.blogComment.findMany({
      where: { isApproved: false, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: {
        user: { select: { fullName: true, email: true } },
        post: { select: { title: true, slug: true } },
      },
    });
  }

  async approveComment(id: string): Promise<BlogComment> {
    return this.prisma.blogComment.update({
      where: { id },
      data: { isApproved: true },
    });
  }

  // ───────────────────────────── مساعدات ─────────────────────────────

  /** حقول المتن من مدخل الكاتب — `content` مشتقّ من الكتل، أو نصّ قديم كما هو. */
  private contentData(input: BlogPostInput, legacyContent?: string) {
    const blocks = input.blocks ?? [];
    const content = blocks.length ? blogBlocksToPlainText(blocks) : (legacyContent ?? '').trim();
    return {
      title: input.title.trim(),
      excerpt: input.excerpt?.trim() || null,
      coverImageUrl: input.coverImageUrl?.trim() || null,
      categoryId: input.categoryId ?? null,
      blocks: blocks.length ? (blocks as unknown as Prisma.InputJsonValue) : legacyContent ? Prisma.DbNull : ([] as Prisma.InputJsonValue),
      content,
    };
  }

  private editable(post: { title: string; excerpt: string | null; coverImageUrl: string | null; blocks: unknown }): Editable {
    return {
      title: post.title,
      excerpt: post.excerpt,
      coverImageUrl: post.coverImageUrl,
      blocks: parseBlocks(post.blocks),
    };
  }

  private assertReady(post: Editable | Revision) {
    const issues = blogPublishIssues(post);
    if (issues.length) {
      throw new BadRequestException({
        message: `المقال غير مكتمل: ${issues[0]!.message}`,
        issues,
      });
    }
  }

  private editorView(post: BlogPost) {
    return {
      id: post.id,
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt ?? '',
      coverImageUrl: post.coverImageUrl ?? '',
      categoryId: post.categoryId,
      status: post.status,
      // متن قديم بلا كتل يصل نصّاً، والمحرّر يحوّله كتلاً عند فتحه.
      blocks: post.blocks ? parseBlocks(post.blocks) : null,
      content: post.content,
      publishedAt: post.publishedAt,
      submittedAt: post.submittedAt,
      reviewNote: post.reviewNote,
      revisionSubmittedAt: post.revisionSubmittedAt,
      revisionNote: post.revisionNote,
      hasRevision: post.revision !== null,
      updatedAt: post.updatedAt,
    };
  }

  private async ownPost(authorId: string, id: string): Promise<BlogPost> {
    const post = await this.prisma.blogPost.findFirst({ where: { id, deletedAt: null } });
    if (!post || post.authorId !== authorId) throw new NotFoundException('المقال غير موجود');
    return post;
  }

  private async ensurePost(id: string): Promise<BlogPost> {
    const post = await this.prisma.blogPost.findFirst({ where: { id, deletedAt: null } });
    if (!post) throw new NotFoundException('المقال غير موجود');
    return post;
  }

  private async ensureCategory(categoryId: string | null | undefined) {
    if (!categoryId) return;
    const found = await this.prisma.blogCategory.findFirst({ where: { id: categoryId, deletedAt: null } });
    if (!found) throw new BadRequestException('التصنيف غير موجود');
  }

  private async assertSlugFree(slug: string) {
    const existing = await this.prisma.blogPost.findUnique({ where: { slug } });
    if (existing) throw new ConflictException('رابط المقال مستخدم مسبقاً');
    return slug;
  }

  /** رابط فريد: أساسه من العنوان ولاحقة قصيرة تمنع التصادم. */
  private async uniqueSlug(title: string): Promise<string> {
    const base = blogSlugBase(title);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const slug = `${base}-${randomBytes(3).toString('hex')}`;
      if (!(await this.prisma.blogPost.findUnique({ where: { slug } }))) return slug;
    }
    return `${base}-${randomBytes(6).toString('hex')}`;
  }

  private async uniqueCategorySlug(name: string): Promise<string> {
    const base = blogSlugBase(name) === 'article' ? 'category' : blogSlugBase(name);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const slug = attempt === 0 && base !== 'category' ? base : `${base}-${randomBytes(2).toString('hex')}`;
      if (!(await this.prisma.blogCategory.findUnique({ where: { slug } }))) return slug;
    }
    return `${base}-${randomBytes(4).toString('hex')}`;
  }

  private async notifyReviewers(post: BlogPost, message: string, kind: 'post' | 'revision') {
    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: kind === 'post' ? 'مقال بانتظار المراجعة' : 'تعديل مقترح على مقال منشور',
      message,
      data: { postId: post.id, path: '/admin/blog' },
      dedupeKey: `blog-review:${post.id}:${(post.revisionSubmittedAt ?? post.submittedAt ?? new Date()).getTime()}`,
    });
  }

  private async notifyAuthor(post: BlogPost, decision: 'APPROVE' | 'REQUEST_CHANGES', note: string | null, revision: boolean) {
    if (!post.authorId) return;
    const approved = decision === 'APPROVE';
    await this.notifications
      .create({
        userId: post.authorId,
        type: 'SYSTEM',
        title: approved
          ? revision
            ? 'اعتُمد تعديلك على المقال'
            : 'نُشر مقالك في مدوّنة إترا 🎉'
          : 'مقالك يحتاج تعديلاً قبل النشر',
        message: approved
          ? `«${post.title}» ${revision ? 'محدَّث الآن للقرّاء' : 'منشور الآن للقرّاء'}.${note ? ` ملاحظة: ${note}` : ''}`
          : `«${post.title}»: ${note}`,
        data: { postId: post.id, path: `/mentor/blog/${post.id}` },
        dedupeKey: `blog-decision:${post.id}:${post.reviewedAt?.getTime() ?? Date.now()}`,
      })
      .catch(() => undefined);
  }
}
