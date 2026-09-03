import type {
  ForumCategory,
  ForumReply,
  ForumThread,
  Prisma,
} from '@prisma/client';

export const COMMUNITY_REPOSITORY = Symbol('COMMUNITY_REPOSITORY');

/** كاتب معروض للعامة — بلا بريد ولا هاتف. */
export type PublicAuthor = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  role: string;
};

export type ThreadSummary = ForumThread & {
  author: PublicAuthor;
  category: { id: string; name: string; slug: string };
};

export type ThreadDetail = ThreadSummary & {
  replies: Array<ForumReply & { author: PublicAuthor }>;
};

export type ThreadListParams = {
  categoryId?: string;
  /**
   * حصر النتائج في مساحات بعينها.
   *
   * تُستعمل حين لا يطلب المستخدم مساحةً محدّدة: تُملأ بما يملك دخوله، فلا
   * تختلط مواضيع معسكرٍ لم يشترِه بقائمته.
   */
  categoryIds?: string[];
  authorId?: string;
  search?: string;
  skip: number;
  take: number;
  /** المشرف وحده يرى المخفيّ */
  includeHidden: boolean;
};

/**
 * عقد التخزين لوحدة المجتمع. الخدمة لا تعرف Prisma — تعرف هذه العمليات فقط،
 * فتبقى قواعد الإشراف والملكية قابلة للاختبار بلا قاعدة بيانات.
 */
/** فئة مع مرشد معسكرها — ما تحتاجه قاعدة الوصول بالضبط، لا أكثر. */
export type CategoryWithOwner = ForumCategory & {
  course: { mentorId: string | null } | null;
};

export interface ICommunityRepository {
  // ---- الفئات ----
  listCategories(includeInactive: boolean): Promise<ForumCategory[]>;
  /**
   * الفئات مع مرشد المعسكر — تُستعمل لتقرير من يرى ماذا.
   * منفصلة عن `listCategories` لأنها تجلب علاقة إضافية لا يحتاجها كل نداء.
   */
  listCategoriesWithOwner(includeInactive: boolean): Promise<CategoryWithOwner[]>;
  findCategoryWithOwner(id: string): Promise<CategoryWithOwner | null>;
  /** معرّفات الدورات التي للمستخدم فيها تسجيل حيّ. */
  liveEnrollmentCourseIds(userId: string): Promise<string[]>;
  /**
   * معرّفات كل معسكر حيّ — مصدر المساحات من منظور الأدمن.
   *
   * الأدمن لا تسجيل له، فلا يملك قائمةً يُشتقّ منها ما يُنشأ. وبدونها كان
   * المعسكر الجديد يبقى بلا مساحة حتى يفتح **طالبٌ** صفحة المجتمع، فيرى
   * المشرف شاشة فارغة لا تفسّر نفسها.
   */
  liveBootcampIds(): Promise<string[]>;
  /** ينشئ مساحة لكل معسكر من هذه الدورات لا مساحة له. */
  ensureSpacesFor(courseIds: string[]): Promise<void>;
  findCategory(id: string): Promise<ForumCategory | null>;
  findCategoryBySlug(slug: string): Promise<ForumCategory | null>;
  createCategory(data: Prisma.ForumCategoryCreateInput): Promise<ForumCategory>;
  updateCategory(
    id: string,
    data: Prisma.ForumCategoryUpdateInput,
  ): Promise<ForumCategory>;

  // ---- المواضيع ----
  listThreads(params: ThreadListParams): Promise<[ThreadSummary[], number]>;
  findThread(id: string): Promise<ThreadDetail | null>;
  findThreadMeta(id: string): Promise<ForumThread | null>;
  createThread(data: Prisma.ForumThreadCreateInput): Promise<ForumThread>;
  updateThread(
    id: string,
    data: Prisma.ForumThreadUpdateInput,
  ): Promise<ForumThread>;
  incrementViews(id: string): Promise<void>;

  // ---- الردود ----
  findReply(id: string): Promise<ForumReply | null>;
  /**
   * ينشئ الردّ ويحدّث عدّاد الموضوع وآخر ردّ في معاملة واحدة — العدّاد
   * المخزَّن يفقد معناه لو كُتب خارج معاملة الإنشاء.
   */
  createReply(params: {
    threadId: string;
    authorId: string;
    body: string;
    parentId?: string;
  }): Promise<ForumReply>;
  updateReply(id: string, data: Prisma.ForumReplyUpdateInput): Promise<ForumReply>;
  /** حذف ناعم مع إنقاص عدّاد الموضوع في المعاملة نفسها. */
  softDeleteReply(id: string, threadId: string): Promise<void>;
  clearAcceptedAnswers(threadId: string): Promise<void>;
}
