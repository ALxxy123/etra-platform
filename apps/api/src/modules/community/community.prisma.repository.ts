import { Injectable } from '@nestjs/common';
import type {
  ForumCategory,
  ForumReply,
  ForumThread,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  ICommunityRepository,
  ThreadDetail,
  ThreadListParams,
  ThreadSummary,
} from './community.repository';

const PUBLIC_AUTHOR = {
  id: true,
  fullName: true,
  avatarUrl: true,
  role: true,
} as const;

const THREAD_SUMMARY_INCLUDE = {
  author: { select: PUBLIC_AUTHOR },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ForumThreadInclude;

@Injectable()
export class PrismaCommunityRepository implements ICommunityRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────────── الفئات ─────────────────────────────

  listCategories(includeInactive: boolean): Promise<ForumCategory[]> {
    return this.prisma.forumCategory.findMany({
      where: { deletedAt: null, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });
  }

  findCategory(id: string): Promise<ForumCategory | null> {
    return this.prisma.forumCategory.findFirst({ where: { id, deletedAt: null } });
  }

  findCategoryBySlug(slug: string): Promise<ForumCategory | null> {
    return this.prisma.forumCategory.findFirst({
      where: { slug, deletedAt: null },
    });
  }

  createCategory(data: Prisma.ForumCategoryCreateInput): Promise<ForumCategory> {
    return this.prisma.forumCategory.create({ data });
  }

  updateCategory(
    id: string,
    data: Prisma.ForumCategoryUpdateInput,
  ): Promise<ForumCategory> {
    return this.prisma.forumCategory.update({ where: { id }, data });
  }

  // ──────────────────────────── المواضيع ────────────────────────────

  async listThreads(
    params: ThreadListParams,
  ): Promise<[ThreadSummary[], number]> {
    const where: Prisma.ForumThreadWhereInput = {
      deletedAt: null,
      ...(params.includeHidden ? {} : { status: { not: 'HIDDEN' } }),
      ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      ...(params.authorId ? { authorId: params.authorId } : {}),
      ...(params.search
        ? {
            OR: [
              { title: { contains: params.search, mode: 'insensitive' } },
              { body: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.forumThread.findMany({
        where,
        include: THREAD_SUMMARY_INCLUDE,
        // المثبّت أولاً، ثم الأحدث نشاطاً — `lastReplyAt` فارغ لموضوع بلا ردود
        // فنستعمل `createdAt` كسند ثانٍ حتى لا تسقط المواضيع الجديدة للقاع.
        orderBy: [
          { isPinned: 'desc' },
          { lastReplyAt: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
        ],
        skip: params.skip,
        take: params.take,
      }),
      this.prisma.forumThread.count({ where }),
    ]);
    return [items as ThreadSummary[], total];
  }

  findThread(id: string): Promise<ThreadDetail | null> {
    return this.prisma.forumThread.findFirst({
      where: { id, deletedAt: null },
      include: {
        ...THREAD_SUMMARY_INCLUDE,
        replies: {
          where: { deletedAt: null },
          include: { author: { select: PUBLIC_AUTHOR } },
          orderBy: { createdAt: 'asc' },
        },
      },
    }) as Promise<ThreadDetail | null>;
  }

  findThreadMeta(id: string): Promise<ForumThread | null> {
    return this.prisma.forumThread.findFirst({ where: { id, deletedAt: null } });
  }

  createThread(data: Prisma.ForumThreadCreateInput): Promise<ForumThread> {
    return this.prisma.forumThread.create({ data });
  }

  updateThread(
    id: string,
    data: Prisma.ForumThreadUpdateInput,
  ): Promise<ForumThread> {
    return this.prisma.forumThread.update({ where: { id }, data });
  }

  async incrementViews(id: string): Promise<void> {
    await this.prisma.forumThread.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });
  }

  // ───────────────────────────── الردود ─────────────────────────────

  findReply(id: string): Promise<ForumReply | null> {
    return this.prisma.forumReply.findFirst({ where: { id, deletedAt: null } });
  }

  async createReply(params: {
    threadId: string;
    authorId: string;
    body: string;
    parentId?: string;
  }): Promise<ForumReply> {
    const [reply] = await this.prisma.$transaction([
      this.prisma.forumReply.create({
        data: {
          threadId: params.threadId,
          authorId: params.authorId,
          body: params.body,
          parentId: params.parentId,
        },
      }),
      this.prisma.forumThread.update({
        where: { id: params.threadId },
        data: { replyCount: { increment: 1 }, lastReplyAt: new Date() },
      }),
    ]);
    return reply;
  }

  updateReply(id: string, data: Prisma.ForumReplyUpdateInput): Promise<ForumReply> {
    return this.prisma.forumReply.update({ where: { id }, data });
  }

  async softDeleteReply(id: string, threadId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.forumReply.update({
        where: { id },
        data: { deletedAt: new Date() },
      }),
      this.prisma.forumThread.update({
        where: { id: threadId },
        data: { replyCount: { decrement: 1 } },
      }),
    ]);
  }

  async clearAcceptedAnswers(threadId: string): Promise<void> {
    await this.prisma.forumReply.updateMany({
      where: { threadId, isAnswer: true },
      data: { isAnswer: false },
    });
  }
}
