import type {
  LiveSession,
  MentorSchedule,
  Prisma,
  SessionActionItem,
  SessionParticipant,
} from '@prisma/client';

export const SESSIONS_REPOSITORY = Symbol('SESSIONS_REPOSITORY');

/**
 * حدود الوصول للتخزين في وحدة الجلسات (عكس الاعتماد — D في SOLID).
 * الخدمة تعتمد على هذا العقد لا على Prisma، فيبقى منطق الحجز والإنهاء قابلاً
 * للاختبار بلا قاعدة بيانات، ويبقى استبدال طبقة التخزين ممكناً بلا مساسٍ به.
 */
export interface ISessionsRepository {
  // ---- الجلسات ----
  findById(id: string, tx?: Prisma.TransactionClient): Promise<SessionWithRelations | null>;
  create(data: Prisma.LiveSessionCreateInput): Promise<LiveSession>;
  /** جدول معسكر كامل في معاملة واحدة: يُنشأ كلّه أو لا شيء. */
  createMany(rows: Prisma.LiveSessionCreateInput[]): Promise<LiveSession[]>;
  /** جلسات معسكر بعينه أيّاً كان منشئها — لجدول المرشد. */
  listForCourse(courseId: string): Promise<SessionWithRelations[]>;
  /**
   * حجز فتحة تقويم: ينشئ الجلسة ويضمّ الطالب في عملية واحدة.
   *
   * منفصلة عن `create` عمداً — الحجز يجب أن يُسنِد `scheduleId` كحقل قياسي لا
   * عبر `connect`. الأخير يفكّ ارتباط الجلسة السابقة بالفتحة بدل أن يصطدم
   * بقيد التفرّد، فيسرق حاجزٌ ثانٍ الموعدَ من الأول بلا خطأ.
   */
  createBooking(params: {
    schedule: MentorSchedule;
    studentId: string;
    goals?: string;
  }): Promise<LiveSession>;
  update(id: string, data: Prisma.LiveSessionUpdateInput): Promise<LiveSession>;
  /** Manual attendance and completion share a session row lock with self attendance. */
  completeWithAttendance(
    id: string,
    data: Prisma.LiveSessionUpdateInput,
    attendance: Array<[string, boolean]>,
  ): Promise<LiveSession | null>;
  listForMentor(
    mentorId: string,
    filter: SessionListFilter,
  ): Promise<SessionWithRelations[]>;
  listForStudent(
    studentId: string,
    filter: SessionListFilter,
  ): Promise<SessionWithRelations[]>;
  /** الجلسات الجماعية المفتوحة للانضمام (لم تمتلئ ولم يبدأ وقتها) */
  listOpenGroupSessions(now: Date): Promise<SessionWithRelations[]>;
  /**
   * من بين `studentIds`: من يملك الآن تسجيلاً نشطاً في الدورة.
   *
   * صفّ المشاركة في جلسة الدورة سجلٌّ تاريخي لا إذن — يبقى بعد سحب الوصول
   * لمن حضر. فكل قرار «هل يرى/يُشعَر هذا الطالب» في جلسة دورة يمرّ من هنا.
   */
  filterActiveCourseStudents(
    courseId: string,
    studentIds: string[],
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]>;
  /**
   * أقرب انتهاء وصول لمشترك حالي بمدة محددة في الدورة — جلسة معسكر لا تُحدَّد
   * بعده. راجع `earliestActiveTimedExpiry`.
   */
  earliestActiveTimedEnrollmentExpiry(
    courseId: string,
    now: Date,
  ): Promise<Date | null>;

  // ---- المشاركون ----
  findParticipant(
    sessionId: string,
    studentId: string,
  ): Promise<SessionParticipant | null>;
  /** Lock, recheck eligibility/capacity, then insert in one transaction. */
  joinGroupSession(
    sessionId: string,
    studentId: string,
    clock: () => Date,
    goals?: string,
  ): Promise<GroupSessionJoinResult>;
  removeParticipant(sessionId: string, studentId: string): Promise<void>;
  markSelfAttendanceIfScheduled(
    sessionId: string,
    studentId: string,
    clock: () => Date,
  ): Promise<boolean>;

  // ---- المهام والأهداف ----
  addActionItem(
    sessionId: string,
    text: string,
    order: number,
  ): Promise<SessionActionItem>;
  updateActionItem(
    id: string,
    data: { text?: string; done?: boolean; order?: number },
  ): Promise<SessionActionItem>;
  findActionItem(id: string): Promise<SessionActionItem | null>;
  deleteActionItem(id: string): Promise<void>;
  countActionItems(sessionId: string): Promise<number>;

  // ---- فتحات تقويم المرشد ----
  findSchedule(id: string): Promise<MentorSchedule | null>;
  createSchedule(data: Prisma.MentorScheduleCreateInput): Promise<MentorSchedule>;
  deleteSchedule(id: string): Promise<MentorSchedule>;
  listSchedules(
    mentorId: string,
    from: Date,
  ): Promise<Array<MentorSchedule & { session: LiveSession | null }>>;
  /** الفتحات الشاغرة لكل المرشدين ابتداءً من `from` — لشاشة حجز الطالب */
  listOpenSchedules(
    from: Date,
    mentorId?: string,
  ): Promise<Array<MentorSchedule & { mentor: { id: string; fullName: string } }>>;
}

export type GroupSessionJoinResult =
  | { status: 'JOINED'; participant: SessionParticipant }
  | { status: 'NOT_FOUND' | 'UNAVAILABLE' | 'PAST' | 'NOT_GROUP' | 'COURSE_BOUND' | 'FULL' };

export type SessionListFilter = {
  /** `upcoming` يشمل الجلسات المجدولة التي لم ينتهِ وقتها بعد */
  scope: 'upcoming' | 'past' | 'all';
  now: Date;
};

export type SessionWithRelations = LiveSession & {
  mentor: { id: string; fullName: string; avatarUrl: string | null };
  course: { id: string; title: string } | null;
  participants: Array<
    SessionParticipant & {
      student: { id: string; fullName: string; avatarUrl: string | null };
    }
  >;
  actionItems: SessionActionItem[];
};
