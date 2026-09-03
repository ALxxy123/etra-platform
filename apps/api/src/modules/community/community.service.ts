import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ForumCategory, ForumReply, ForumThread } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canAccessSpace, visibleSpaces } from './community-access';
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

  /**
   * المساحات التي يراها هذا المستخدم.
   *
   * المجتمع مقصور على مشتركي المعسكرات: لكل معسكر مساحته، يدخلها من اشترك
   * فيه ومرشده والإدارة. والفئات العامة القديمة تبقى أرشيفاً للأدمن.
   */
  async listCategories(user: AuthUser): Promise<ForumCategory[]> {
    const isAdmin = user.role === ROLES.ADMIN;
    const enrolled = isAdmin
      ? []
      : await this.repository.liveEnrollmentCourseIds(user.id);

    /*
     * معسكرٌ أُنشئ بعد الهجرة قد يكون بلا مساحة؛ تُنشأ هنا.
     *
     * ⚠️ للأدمن نضمن **كل** المعسكرات لا ما هو مسجَّل فيه: لا تسجيل له، فكان
     * الشرط `enrolled.length > 0` يتخطّى الإنشاء دائماً في مساره — فيفتح
     * «المجتمع» بعد نشر معسكر جديد فلا يجد له مساحة، ولا شيء يشرح السبب.
     * المساحة كانت تُخلق فعلياً بأول زيارة **طالب**، وهو ترتيب مقلوب.
     */
    const toEnsure = isAdmin
      ? await this.repository.liveBootcampIds()
      : enrolled;
    if (toEnsure.length > 0) await this.repository.ensureSpacesFor(toEnsure);

    const spaces = await this.repository.listCategoriesWithOwner(isAdmin);
    return visibleSpaces(user, spaces, enrolled);
  }

  /**
   * حارس الوصول لمساحة بعينها — **في الخدمة لا في الواجهة**.
   *
   * إخفاء زرّ ليس صلاحية: من يعرف المسار يناديه مباشرة. ولذلك تمرّ عليه كل
   * قراءة وكتابة: قائمة المواضيع، وفتح موضوع، وإنشاء موضوع، والردّ.
   *
   * ويرمي «غير موجودة» لا «ممنوع»: وجودُ مساحةٍ لمعسكرٍ بعينه معلومةٌ لا
   * داعي لتسريبها لمن ليس فيه.
   */
  private async ensureSpaceAccess(
    user: AuthUser,
    categoryId: string,
  ): Promise<void> {
    if (user.role === ROLES.ADMIN) return;
    const space = await this.repository.findCategoryWithOwner(categoryId);
    if (!space) throw new NotFoundException('المساحة غير موجودة');
    const enrolled = await this.repository.liveEnrollmentCourseIds(user.id);
    if (!canAccessSpace(user, space, enrolled)) {
      throw new NotFoundException('المساحة غير موجودة');
    }
  }

  async createCategory(dto: CreateCategoryDto): Promise<ForumCategory> {
    const existing = await this.repository.findCategoryBySlug(dto.slug);
    if (existing) throw new ConflictException('الـ slug مستخدم مسبقاً');
    return this.guardSlug(() => this.repository.createCategory(dto));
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
    return this.guardSlug(() => this.repository.updateCategory(id, dto));
  }

  /**
   * حذف ناعم يُحرّر الـslug.
   *
   * القيد `@unique` على `slug` يشمل الصفوف المحذوفة ناعماً، بينما فحص التكرار
   * يستثنيها — فلو بقي الـslug كما هو لظلّ محجوزاً إلى الأبد: يمرّ الفحص ثم
   * ينفجر الإدراج بـP2002. إعادة تسميته تُبقي السجل للتاريخ وتُعيد الاسم
   * متاحاً لمن يريد إنشاء الفئة من جديد.
   */
  async deleteCategory(id: string): Promise<ForumCategory> {
    const category = await this.getCategoryOrThrow(id);
    return this.repository.updateCategory(id, {
      deletedAt: new Date(),
      isActive: false,
      slug: `${category.slug}-deleted-${Date.now().toString(36)}`,
    });
  }

  /**
   * شبكة أمان لسباق التفرّد: فحصٌ ثم إدراج ليس ذرّياً، وطلبان متزامنان بنفس
   * الـslug قد يجتازان الفحص معاً. القيد يوقف الثاني، ونحوّله إلى 409 مفهومة
   * بدل 500.
   */
  private async guardSlug<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('الـ slug مستخدم مسبقاً');
      }
      throw error;
    }
  }

  // ──────────────────────────── المواضيع ────────────────────────────

  async listThreads(
    user: AuthUser,
    query: { categoryId?: string; search?: string; page?: number; pageSize?: number },
  ) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, query.pageSize ?? 20));

    /*
     * قائمة المواضيع تُقصر على مساحة يملك المستخدم دخولها.
     *
     * بلا `categoryId` كانت تُعيد مواضيع كل المساحات مختلطةً — أي محتوى
     * معسكر لم يشترِه. فتُطلب المساحة صراحةً، ويُحرس دخولها.
     */
    if (!query.categoryId) {
      const visible = await this.listCategories(user);
      if (visible.length === 0) return { items: [], total: 0, page, pageSize };
      const [rows, count] = await this.repository.listThreads({
        categoryIds: visible.map((space) => space.id),
        search: query.search?.trim() || undefined,
        skip: (page - 1) * pageSize,
        take: pageSize,
        includeHidden: user.role === ROLES.ADMIN,
      });
      return { items: rows, total: count, page, pageSize };
    }

    await this.ensureSpaceAccess(user, query.categoryId);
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
    // موضوعٌ في مساحة معسكر لم يشترِه المستخدم لا يُفتح برابطه المباشر.
    await this.ensureSpaceAccess(user, thread.categoryId);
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
    // لا يكتب في مساحة معسكر إلا من فيه.
    await this.ensureSpaceAccess(user, dto.categoryId);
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
    // ولا يردّ في مساحة معسكر إلا من فيه.
    await this.ensureSpaceAccess(user, thread.categoryId);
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
