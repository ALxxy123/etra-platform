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

  /**
   * المساحات الحيّة.
   *
   * `course.deletedAt: null` ليس زخرفاً: أرشفة المعسكر حذفٌ ناعم لا يُشغّل
   * `onDelete: Cascade`، فتبقى مساحته حيّة. وأرشفتُه تحرّر الـslug فيُعاد
   * إنشاؤه صفّاً جديداً بالعنوان نفسه — و`ensureSpacesFor` ينسخ العنوان
   * اسماً للمساحة، فيرى الطالب **مساحتين بالاسم نفسه**. الشرط يُسقط القديمة.
   *
   * المساحات العامة (`courseId: null`) تبقى — لا معسكر لها يُؤرشف.
   */
  listCategoriesWithOwner(includeInactive: boolean) {
    return this.prisma.forumCategory.findMany({
      where: {
        deletedAt: null,
        ...(includeInactive ? {} : { isActive: true }),
        OR: [{ courseId: null }, { course: { is: { deletedAt: null } } }],
      },
      include: { course: { select: { mentorId: true } } },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });
  }

  findCategoryWithOwner(id: string) {
    return this.prisma.forumCategory.findFirst({
      where: { id, deletedAt: null },
      include: { course: { select: { mentorId: true } } },
    });
  }

  /**
   * التسجيلات الحيّة وحدها.
   *
   * `ACTIVE` و`COMPLETED` فقط: من أُلغي تسجيله أو انتهت صلاحيته لا يبقى في
   * مساحة زملائه، أمّا من أتمّ المعسكر فيبقى — الخرّيج جزء من دفعته.
   * و`deletedAt: null` لأن الحذف الناعم هو ما يستعمله الاسترداد.
   *
   * ومعسكرٌ مؤرشَف لا يُعدّ: تسجيلٌ حيٌّ في معسكر محذوف حذفاً ناعماً كان
   * يُبقي مساحته ظاهرة إلى جانب مساحة المعسكر المُعاد إنشاؤه.
   */
  async liveEnrollmentCourseIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.enrollment.findMany({
      where: {
        studentId: userId,
        deletedAt: null,
        status: { in: ['ACTIVE', 'COMPLETED'] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        course: { deletedAt: null },
      },
      select: { courseId: true },
    });
    return rows.map((row) => row.courseId);
  }

  /**
   * كل معسكر حيّ — المصدر الذي يضمن به الأدمن اكتمال المساحات.
   *
   * لا تُقيَّد بـ`status: PUBLISHED`: مساحة المسودّة لا يراها أحد سوى الأدمن
   * (لا تسجيلات فيها بعد)، ووجودها مسبقاً يعني أن المشرف يجدها جاهزة لحظة
   * النشر بدل أن تُخلق بأول زيارة طالب.
   */
  async liveBootcampIds(): Promise<string[]> {
    const rows = await this.prisma.course.findMany({
      where: { kind: 'BOOTCAMP', deletedAt: null },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * يضمن وجود مساحة لكل معسكر من هذه الدورات.
   *
   * الهجرة عبّأت المعسكرات القائمة، لكن معسكراً يُنشأ لاحقاً كان سيبقى بلا
   * مساحة. والإنشاء هنا — عند أول دخول — يغطّي كل مسارات الإنشاء (لوحة
   * الإدارة، البذرة، أي استيراد) بلا أن يعتمد موديول الدورات على المجتمع.
   *
   * `skipDuplicates` يجعلها آمنة عند التزامن: قيد التفرّد على `courseId` هو
   * الحكم، ونداءان متوازيان لا يُنشئان مساحتين.
   */
  async ensureSpacesFor(courseIds: string[]): Promise<void> {
    if (courseIds.length === 0) return;
    const missing = await this.prisma.course.findMany({
      where: {
        id: { in: courseIds },
        kind: 'BOOTCAMP',
        deletedAt: null,
        communitySpace: { is: null },
      },
      select: { id: true, title: true },
    });
    if (missing.length === 0) return;

    await this.prisma.forumCategory.createMany({
      data: missing.map((course) => ({
        courseId: course.id,
        name: course.title,
        slug: `bootcamp-${course.id.replace(/-/g, '')}`,
        description: `مساحة المشتركين في ${course.title}`,
      })),
      skipDuplicates: true,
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
      ...(params.categoryIds ? { categoryId: { in: params.categoryIds } } : {}),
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
