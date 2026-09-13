import type { Course, Prisma } from '@prisma/client';

export const COURSES_REPOSITORY = Symbol('COURSES_REPOSITORY');

export type CourseWithCategory = Prisma.CourseGetPayload<{
  include: { category: true };
}>;

/** ما انتقل فعلاً في معاملة نقل المرشد. */
export type MentorHandoverResult = {
  course: Course;
  moved: { enrollments: number; sessions: number };
};

/**
 * أثر تغيير المرشد قبل الحفظ — يُحسب بشروط التنفيذ نفسها
 * (`handoverEnrollmentsWhere` و`futureCourseSessionsWhere`) فلا تعد المعاينة
 * بشيء لا يفعله الحفظ.
 */
export type MentorHandoverPreview = {
  changes: boolean;
  from: { id: string; fullName: string } | null;
  to: { id: string; fullName: string } | null;
  enrollments: {
    /** طلاب بتسجيل نشط ينتقلون إلى الجديد. */
    moving: number;
    /** طلاب مسنَدون فردياً لمرشد ثالث — يبقون معه. */
    keptWithOtherMentor: number;
  };
  sessions: {
    /** جلسات مجدولة لم تنتهِ — تنتقل إلى الجديد. */
    futureMoving: number;
    /** جلسات منتهية أو مكتملة — تبقى لمن قدّمها. */
    pastStaying: number;
  };
};

export interface ICoursesRepository {
  findById(id: string): Promise<Course | null>;
  findBySlug(slug: string): Promise<Course | null>;
  /** أقرب انتهاء وصول لمشترك حالي بمدة محددة — راجع `earliestActiveTimedExpiry`. */
  earliestActiveTimedEnrollmentExpiry(
    courseId: string,
    now: Date,
  ): Promise<Date | null>;
  create(data: Prisma.CourseCreateInput): Promise<Course>;
  update(id: string, data: Prisma.CourseUpdateInput): Promise<Course>;
  /**
   * تعديلٌ يغيّر مرشد الدورة، ومعه في المعاملة نفسها:
   * - ينتقل إلى `mentorId` كل تسجيل كان يتبع المرشد السابق أو بلا مرشد
   *   (الإسناد الفردي لمرشد ثالث يبقى كما هو)؛
   * - وتنتقل الجلسات المجدولة التي لم تنتهِ بعد. الماضية تبقى لمن قدّمها،
   *   فيبقى قادراً على نشر تسجيلها وملخّصها.
   */
  updateWithMentorHandover(
    id: string,
    data: Prisma.CourseUpdateInput,
    mentorId: string | null,
  ): Promise<MentorHandoverResult>;
  /** `null` حين لا توجد الدورة. */
  previewMentorHandover(
    id: string,
    mentorId: string | null,
  ): Promise<MentorHandoverPreview | null>;
  softDelete(id: string): Promise<Course>;
  list(params: {
    skip: number;
    take: number;
    where?: Prisma.CourseWhereInput;
    orderBy?: Prisma.CourseOrderByWithRelationInput;
  }): Promise<[CourseWithCategory[], number]>;
  findStructure(id: string): Promise<Course | null>;
  /** الشركاء الموجودون من هذه المعرّفات وحالة أرشفتهم — للتحقّق قبل الربط. */
  findPartnersForLinking(
    ids: string[],
  ): Promise<Array<{ id: string; archivedAt: Date | null }>>;
  /** معرّفات الشركاء المرتبطين بالدورة الآن. */
  linkedPartnerIds(courseId: string): Promise<string[]>;
}
