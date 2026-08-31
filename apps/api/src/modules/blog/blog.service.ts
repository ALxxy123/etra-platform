import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { BlogComment, BlogPost } from '@prisma/client';
import type { PaginatedResult } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ModerationService } from '../moderation/moderation.service';
import type {
  CreateCommentDto,
  CreatePostDto,
  UpdatePostDto,
} from './dto/blog.dto';

@Injectable()
export class BlogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly moderation: ModerationService,
  ) {}

  /**
   * البحث على الخادم لا على العميل.
   *
   * القائمة مُرقَّمة صفحاتٍ، فتصفيةٌ في المتصفّح تبحث في **الصفحة المعروضة
   * وحدها** — يكتب القارئ كلمةً موجودة في مقال بالصفحة الثالثة فيُقال له «لا
   * نتائج». وهذا أسوأ من غياب البحث لأنه ينفي وجود ما هو موجود.
   */
  async listPublished(
    page = 1,
    pageSize = 10,
    categoryId?: string,
    search?: string,
  ): Promise<PaginatedResult<BlogPost>> {
    const p = Math.max(1, page);
    const size = Math.min(50, Math.max(1, pageSize));
    const term = search?.trim();
    const where = {
      status: 'PUBLISHED' as const,
      deletedAt: null,
      ...(categoryId ? { categoryId } : {}),
      // العنوان والملخّص والمتن: القارئ قد يتذكّر أيّها.
      ...(term
        ? {
            OR: [
              { title: { contains: term, mode: 'insensitive' as const } },
              { excerpt: { contains: term, mode: 'insensitive' as const } },
              { content: { contains: term, mode: 'insensitive' as const } },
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
        include: {
          category: true,
          author: { select: { fullName: true, avatarUrl: true } },
        },
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { items, total, page: p, pageSize: size, totalPages: Math.ceil(total / size) };
  }

  async getBySlug(slug: string): Promise<BlogPost> {
    const post = await this.prisma.blogPost.findFirst({
      where: { slug, status: 'PUBLISHED', deletedAt: null },
      include: {
        category: true,
        author: { select: { fullName: true, avatarUrl: true } },
        tags: { include: { tag: true } },
      },
    });
    if (!post) throw new NotFoundException('المقال غير موجود');
    await this.prisma.blogPost.update({
      where: { id: post.id },
      data: { viewCount: { increment: 1 } },
    });
    return post;
  }

  listAllForAdmin() {
    return this.prisma.blogPost.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        category: true,
        author: { select: { fullName: true, email: true } },
      },
    });
  }

  async createPost(authorId: string, dto: CreatePostDto): Promise<BlogPost> {
    const existing = await this.prisma.blogPost.findUnique({
      where: { slug: dto.slug },
    });
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    return this.prisma.blogPost.create({
      data: {
        ...dto,
        authorId,
        ...(dto.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      },
    });
  }

  async updatePost(id: string, dto: UpdatePostDto): Promise<BlogPost> {
    await this.ensurePost(id);
    return this.prisma.blogPost.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      },
    });
  }

  async deletePost(id: string): Promise<BlogPost> {
    await this.ensurePost(id);
    return this.prisma.blogPost.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  listCategories() {
    return this.prisma.blogCategory.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  // ---- Comments ----
  async addComment(
    userId: string,
    dto: CreateCommentDto,
  ): Promise<BlogComment> {
    await this.ensurePost(dto.postId);

    // الفلترة تسبق الحفظ: التعليق المرفوض لا يصل قائمة المراجعة أصلاً
    const banned = await this.moderation.findBanned(dto.content);
    if (banned) {
      throw new BadRequestException(
        'تعليقك يحتوي كلمة غير مسموح بها — عدّل النص وأعد الإرسال',
      );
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

  private async ensurePost(id: string): Promise<void> {
    const post = await this.prisma.blogPost.findFirst({
      where: { id, deletedAt: null },
    });
    if (!post) throw new NotFoundException('المقال غير موجود');
  }
}
