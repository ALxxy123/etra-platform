import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ForumCategory, ForumReply, ForumThread } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  COMMUNITY_REPOSITORY,
  type ICommunityRepository,
  type ThreadDetail,
} from './community.repository';
import type {
  CreateCategoryDto,
  CreateReplyDto,
  CreateThreadDto,
  ModerateThreadDto,
  UpdateCategoryDto,
  UpdateReplyDto,
  UpdateThreadDto,
} from './dto/community.dto';

const MAX_PAGE_SIZE = 50;

@Injectable()
export class CommunityService {
  constructor(
    @Inject(COMMUNITY_REPOSITORY)
    private readonly repository: ICommunityRepository,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────────────────────── الفئات ─────────────────────────────

  listCategories(user: AuthUser): Promise<ForumCategory[]> {
    return this.repository.listCategories(user.role === ROLES.ADMIN);
  }

  async createCategory(dto: CreateCategoryDto): Promise<ForumCategory> {
    const existing = await this.repository.findCategoryBySlug(dto.slug);
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    return this.repository.createCategory(dto);
  }

  async updateCategory(
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<ForumCategory> {
    await this.getCategoryOrThrow(id);
    if (dto.slug) {
      const clash = await this.repository.findCategoryBySlug(dto.slug);
      if (clash && clash.id !== id) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
    }
    return this.repository.updateCategory(id, dto);
  }

  async deleteCategory(id: string): Promise<ForumCategory> {
    await this.getCategoryOrThrow(id);
    return this.repository.updateCategory(id, { deletedAt: new Date() });
  }

  // ──────────────────────────── المواضيع ────────────────────────────

  async listThreads(
    user: AuthUser,
    query: { categoryId?: string; search?: string; page?: number; pageSize?: number },
  ) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, query.pageSize ?? 20));
    const [items, total] = await this.repository.listThreads({
      categoryId: query.categoryId,
      search: query.search?.trim() || undefined,
      skip: (page - 1) * pageSize,
      take: pageSize,
      includeHidden: user.role === ROLES.ADMIN,
    });
    return { items, total, page, pageSize };
  }

  async getThread(user: AuthUser, id: string): Promise<ThreadDetail> {
    const thread = await this.repository.findThread(id);
    if (!thread) throw new NotFoundException('الموضوع غير موجود');
    if (thread.status === 'HIDDEN' && !this.canModerate(user, thread.authorId)) {
      throw new NotFoundException('الموضوع غير موجود');
    }
    // المشاهدة لا تُحتسب لصاحب الموضوع — وإلا صار العدّاد مقياس تحديثه لصفحته
    if (thread.authorId !== user.id) {
      await this.repository.incrementViews(id);
    }
    return thread;
  }

  async createThread(user: AuthUser, dto: CreateThreadDto): Promise<ForumThread> {
    const category = await this.getCategoryOrThrow(dto.categoryId);
    if (!category.isActive) {
      throw new BadRequestException('هذه الفئة مغلقة للنشر');
    }
    await this.ensureClean(`${dto.title} ${dto.body}`);

    return this.repository.createThread({
      title: dto.title,
      body: dto.body,
      category: { connect: { id: dto.categoryId } },
      author: { connect: { id: user.id } },
    });
  }

  async updateThread(
    user: AuthUser,
    id: string,
    dto: UpdateThreadDto,
  ): Promise<ForumThread> {
    const thread = await this.getThreadMetaOrThrow(id);
    this.ensureOwnerOrModerator(user, thread.authorId);
    // موضوع مقفل لا يُعدّله كاتبه؛ الإقفال قرار إشرافي والمشرف وحده يتجاوزه
    if (thread.status === 'LOCKED' && user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('الموضوع مقفل');
    }
    await this.ensureClean(`${dto.title ?? ''} ${dto.body ?? ''}`);
    return this.repository.updateThread(id, dto);
  }

  async deleteThread(user: AuthUser, id: string): Promise<ForumThread> {
    const thread = await this.getThreadMetaOrThrow(id);
    this.ensureOwnerOrModerator(user, thread.authorId);
    return this.repository.updateThread(id, { deletedAt: new Date() });
  }

  /** تثبيت/إقفال/إخفاء ونقل بين الفئات — للمشرف وحده. */
  async moderateThread(id: string, dto: ModerateThreadDto): Promise<ForumThread> {
    await this.getThreadMetaOrThrow(id);
    if (dto.categoryId) await this.getCategoryOrThrow(dto.categoryId);
    return this.repository.updateThread(id, {
      ...(dto.status === undefined ? {} : { status: dto.status }),
      ...(dto.isPinned === undefined ? {} : { isPinned: dto.isPinned }),
      ...(dto.categoryId
        ? { category: { connect: { id: dto.categoryId } } }
        : {}),
    });
  }

  // ───────────────────────────── الردود ─────────────────────────────

  async createReply(
    user: AuthUser,
    threadId: string,
    dto: CreateReplyDto,
  ): Promise<ForumReply> {
    const thread = await this.getThreadMetaOrThrow(threadId);
    if (thread.status !== 'OPEN') {
      throw new ForbiddenException('الموضوع مقفل للردود');
    }
    await this.ensureClean(dto.body);

    if (dto.parentId) {
      const parent = await this.repository.findReply(dto.parentId);
      if (!parent || parent.threadId !== threadId) {
        throw new BadRequestException('الردّ الأصل لا ينتمي لهذا الموضوع');
      }
      // مستوى تداخل واحد: ردّ على ردّ فرعي يُسنَد إلى جدّه، وإلا صارت الشجرة
      // بلا عمق محدود وتعذّر عرضها.
      if (parent.parentId) dto.parentId = parent.parentId;
    }

    const reply = await this.repository.createReply({
      threadId,
      authorId: user.id,
      body: dto.body,
      parentId: dto.parentId,
    });

    if (thread.authorId !== user.id) {
      await this.notifications.create({
        userId: thread.authorId,
        type: 'SYSTEM',
        title: 'ردّ جديد على موضوعك',
        message: `وصل ردّ على «${thread.title}».`,
        data: { threadId },
      });
    }
    return reply;
  }

  async updateReply(
    user: AuthUser,
    id: string,
    dto: UpdateReplyDto,
  ): Promise<ForumReply> {
    const reply = await this.getReplyOrThrow(id);
    this.ensureOwnerOrModerator(user, reply.authorId);
    await this.ensureClean(dto.body);
    return this.repository.updateReply(id, { body: dto.body });
  }

  async deleteReply(user: AuthUser, id: string): Promise<void> {
    const reply = await this.getReplyOrThrow(id);
    this.ensureOwnerOrModerator(user, reply.authorId);
    await this.repository.softDeleteReply(id, reply.threadId);
  }

  /** اعتماد إجابة — كاتب الموضوع أو المشرف، وواحدة فقط لكل موضوع. */
  async acceptAnswer(user: AuthUser, replyId: string): Promise<ForumReply> {
    const reply = await this.getReplyOrThrow(replyId);
    const thread = await this.getThreadMetaOrThrow(reply.threadId);
    if (!this.canModerate(user, thread.authorId)) {
      throw new ForbiddenException('كاتب الموضوع وحده يعتمد الإجابة');
    }
    if (reply.authorId === thread.authorId) {
      throw new BadRequestException('لا يمكن اعتماد ردّك على موضوعك');
    }

    await this.repository.clearAcceptedAnswers(reply.threadId);
    const accepted = await this.repository.updateReply(replyId, { isAnswer: true });

    await this.notifications.create({
      userId: reply.authorId,
      type: 'SYSTEM',
      title: 'اعتُمدت إجابتك',
      message: `اعتُمد ردّك إجابةً على «${thread.title}».`,
      data: { threadId: thread.id },
    });
    return accepted;
  }

  // ─────────────────────────────── مساعدات ───────────────────────────────

  private canModerate(user: AuthUser, ownerId: string): boolean {
    return user.role === ROLES.ADMIN || user.id === ownerId;
  }

  private ensureOwnerOrModerator(user: AuthUser, ownerId: string): void {
    if (!this.canModerate(user, ownerId)) {
      throw new ForbiddenException('لا تملك صلاحية تعديل هذا المحتوى');
    }
  }

  /** فلتر الكلمات نفسه المستعمل في تعليقات المدونة — قائمة واحدة للمنصة. */
  private async ensureClean(text: string): Promise<void> {
    const banned = await this.moderation.findBanned(text);
    if (banned) {
      throw new BadRequestException('النص يحتوي كلمات غير مسموح بها');
    }
  }

  private async getCategoryOrThrow(id: string): Promise<ForumCategory> {
    const category = await this.repository.findCategory(id);
    if (!category) throw new NotFoundException('الفئة غير موجودة');
    return category;
  }

  private async getThreadMetaOrThrow(id: string): Promise<ForumThread> {
    const thread = await this.repository.findThreadMeta(id);
    if (!thread) throw new NotFoundException('الموضوع غير موجود');
    return thread;
  }

  private async getReplyOrThrow(id: string): Promise<ForumReply> {
    const reply = await this.repository.findReply(id);
    if (!reply) throw new NotFoundException('الردّ غير موجود');
    return reply;
  }
}
