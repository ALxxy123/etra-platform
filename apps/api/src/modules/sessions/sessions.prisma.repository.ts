import { Injectable } from '@nestjs/common';
import type {
  LiveSession,
  MentorSchedule,
  Prisma,
  SessionActionItem,
  SessionParticipant,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  activeEnrollmentWhere,
  earliestActiveTimedExpiry,
} from '../enrollments/enrollment-active';
import { isSessionJoinable } from '../courses/bootcamp-status';
import type {
  GroupSessionJoinResult,
  ISessionsRepository,
  SessionListFilter,
  SessionWithRelations,
} from './sessions.repository';

/** الحقول المعروضة عن أي مستخدم داخل الجلسة — لا بريد ولا هاتف. */
const PUBLIC_USER = { id: true, fullName: true, avatarUrl: true } as const;

const SESSION_INCLUDE = {
  mentor: { select: PUBLIC_USER },
  course: { select: { id: true, title: true } },
  participants: {
    include: { student: { select: PUBLIC_USER } },
    orderBy: { createdAt: 'asc' },
  },
  actionItems: { orderBy: { order: 'asc' } },
} satisfies Prisma.LiveSessionInclude;

/**
 * جلسات يراها الطالب **الآن**: جلسة بلا دورة يكفيها صفّ المشاركة، وجلسة
 * الدورة تشترط معه تسجيلاً نشطاً. صفّ المشاركة يبقى بعد سحب الوصول لمن حضر
 * (للتاريخ والمقاييس)، فلو كفى وحده لبقي المسحوب يقرأ الملخّص والتسجيل.
 */
function visibleToStudentWhere(
  studentId: string,
  now: Date,
): Prisma.LiveSessionWhereInput {
  return {
    participants: { some: { studentId } },
    OR: [
      { courseId: null },
      {
        course: {
          enrollments: { some: { studentId, ...activeEnrollmentWhere(now) } },
        },
      },
    ],
  };
}

@Injectable()
export class PrismaSessionsRepository implements ISessionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** شرط النطاق الزمني — `upcoming` يقيس بنهاية الجلسة لا ببدايتها، فجلسة
   *  جارية الآن ما زالت «قادمة» بالنسبة لمن سيلتحق بها. */
  private scopeWhere(filter: SessionListFilter): Prisma.LiveSessionWhereInput {
    if (filter.scope === 'upcoming') return { endAt: { gte: filter.now } };
    if (filter.scope === 'past') return { endAt: { lt: filter.now } };
    return {};
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<SessionWithRelations | null> {
    return (tx ?? this.prisma).liveSession.findFirst({
      where: { id, deletedAt: null },
      include: SESSION_INCLUDE,
    }) as Promise<SessionWithRelations | null>;
  }

  create(data: Prisma.LiveSessionCreateInput): Promise<LiveSession> {
    return this.prisma.liveSession.create({ data });
  }

  createMany(rows: Prisma.LiveSessionCreateInput[]): Promise<LiveSession[]> {
    return this.prisma.$transaction(
      rows.map((data) => this.prisma.liveSession.create({ data })),
    );
  }

  listForCourse(courseId: string): Promise<SessionWithRelations[]> {
    return this.prisma.liveSession.findMany({
      where: { courseId, deletedAt: null },
      include: SESSION_INCLUDE,
      orderBy: { startAt: 'asc' },
      take: 200,
    }) as Promise<SessionWithRelations[]>;
  }

  createBooking(params: {
    schedule: MentorSchedule;
    studentId: string;
    goals?: string;
  }): Promise<LiveSession> {
    const { schedule, studentId, goals } = params;
    // إسناد قياسي لـ`scheduleId` و`mentorId` (unchecked create): يصدر INSERT
    // واحداً بالقيمة كما هي، فيحكم فيه فهرس التفرّد ويرتدّ التكرار بـP2002.
    // استعمال `connect` هنا يجعل Prisma تفصل الجلسة القائمة عن الفتحة أولاً.
    return this.prisma.liveSession.create({
      data: {
        mentorId: schedule.mentorId,
        scheduleId: schedule.id,
        title: schedule.title,
        description: schedule.description,
        kind: 'ONE_ON_ONE',
        capacity: 1,
        startAt: schedule.startAt,
        endAt: schedule.endAt,
        meetingUrl: schedule.meetingUrl,
        participants: { create: { studentId, goals } },
      },
    });
  }

  update(id: string, data: Prisma.LiveSessionUpdateInput): Promise<LiveSession> {
    return this.prisma.liveSession.update({ where: { id }, data });
  }

  completeWithAttendance(
    id: string,
    data: Prisma.LiveSessionUpdateInput,
    attendance: Array<[string, boolean]>,
  ): Promise<LiveSession | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockSession(tx, id);
      const session = await tx.liveSession.findFirst({ where: { id, deletedAt: null } });
      if (!session || session.status === 'CANCELLED') return null;
      for (const [studentId, attended] of attendance) {
        await tx.sessionParticipant.update({
          where: { sessionId_studentId: { sessionId: id, studentId } },
          data: { attended },
        });
      }
      return tx.liveSession.update({ where: { id }, data });
    });
  }

  private async lockSession(tx: Prisma.TransactionClient, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM live_sessions WHERE id = ${id}::uuid FOR UPDATE`;
  }

  listForMentor(
    mentorId: string,
    filter: SessionListFilter,
  ): Promise<SessionWithRelations[]> {
    return this.prisma.liveSession.findMany({
      where: { mentorId, deletedAt: null, ...this.scopeWhere(filter) },
      include: SESSION_INCLUDE,
      orderBy: { startAt: filter.scope === 'past' ? 'desc' : 'asc' },
      take: 100,
    }) as Promise<SessionWithRelations[]>;
  }

  listForStudent(
    studentId: string,
    filter: SessionListFilter,
  ): Promise<SessionWithRelations[]> {
    return this.prisma.liveSession.findMany({
      where: {
        deletedAt: null,
        ...visibleToStudentWhere(studentId, filter.now),
        ...this.scopeWhere(filter),
      },
      include: SESSION_INCLUDE,
      orderBy: { startAt: filter.scope === 'past' ? 'desc' : 'asc' },
      take: 100,
    }) as Promise<SessionWithRelations[]>;
  }

  /**
   * الورش المفتوحة للانضمام المجاني.
   *
   * `courseId: null` شرط أمني لا تجميلي: جلسة مرتبطة بدورة أو معسكر وصولُها
   * يتبع الشراء، وبدون هذا الشرط كانت جلسات المعسكر المدفوعة تُعرض لكل طالب
   * مسجَّل دخول في «ورش مفتوحة للانضمام» ويستطيع حجزها مجاناً.
   */
  listOpenGroupSessions(now: Date): Promise<SessionWithRelations[]> {
    return this.prisma.liveSession.findMany({
      where: {
        deletedAt: null,
        kind: 'GROUP',
        status: 'SCHEDULED',
        startAt: { gte: now },
        courseId: null,
      },
      include: SESSION_INCLUDE,
      orderBy: { startAt: 'asc' },
      take: 50,
    }) as Promise<SessionWithRelations[]>;
  }

  async filterActiveCourseStudents(
    courseId: string,
    studentIds: string[],
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    if (studentIds.length === 0) return [];
    const rows = await (tx ?? this.prisma).enrollment.findMany({
      where: {
        courseId,
        studentId: { in: studentIds },
        ...activeEnrollmentWhere(now),
      },
      select: { studentId: true },
    });
    return rows.map((row) => row.studentId);
  }

  earliestActiveTimedEnrollmentExpiry(
    courseId: string,
    now: Date,
  ): Promise<Date | null> {
    return earliestActiveTimedExpiry(this.prisma, courseId, now);
  }

  findParticipant(
    sessionId: string,
    studentId: string,
  ): Promise<SessionParticipant | null> {
    return this.prisma.sessionParticipant.findUnique({
      where: { sessionId_studentId: { sessionId, studentId } },
    });
  }

  joinGroupSession(
    sessionId: string,
    studentId: string,
    clock: () => Date,
    goals?: string,
  ): Promise<GroupSessionJoinResult> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockSession(tx, sessionId);
      const session = await tx.liveSession.findFirst({
        where: { id: sessionId, deletedAt: null },
      });
      if (!session) return { status: 'NOT_FOUND' };
      if (session.status !== 'SCHEDULED') return { status: 'UNAVAILABLE' };
      // A request can wait across the booking deadline while acquiring the lock.
      if (session.startAt <= clock()) return { status: 'PAST' };
      if (session.kind !== 'GROUP') return { status: 'NOT_GROUP' };
      if (session.courseId !== null) return { status: 'COURSE_BOUND' };
      const taken = await tx.sessionParticipant.count({ where: { sessionId } });
      if (taken >= session.capacity) return { status: 'FULL' };
      const participant = await tx.sessionParticipant.create({
        data: { sessionId, studentId, goals },
      });
      return { status: 'JOINED', participant };
    });
  }

  async removeParticipant(sessionId: string, studentId: string): Promise<void> {
    await this.prisma.sessionParticipant.delete({
      where: { sessionId_studentId: { sessionId, studentId } },
    });
  }

  markSelfAttendanceIfScheduled(
    sessionId: string,
    studentId: string,
    clock: () => Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Completion acquires this lock before any attendance writes. Whichever
      // operation starts first, an explicit mentor decision remains final.
      await this.lockSession(tx, sessionId);
      const session = await tx.liveSession.findFirst({
        where: { id: sessionId, deletedAt: null },
      });
      if (!session || session.status !== 'SCHEDULED' || !isSessionJoinable(session, clock())) {
        return false;
      }
      await tx.sessionParticipant.updateMany({
        where: { sessionId, studentId, attended: false },
        data: { attended: true },
      });
      return true;
    });
  }

  addActionItem(
    sessionId: string,
    text: string,
    order: number,
  ): Promise<SessionActionItem> {
    return this.prisma.sessionActionItem.create({
      data: { sessionId, text, order },
    });
  }

  updateActionItem(
    id: string,
    data: { text?: string; done?: boolean; order?: number },
  ): Promise<SessionActionItem> {
    return this.prisma.sessionActionItem.update({ where: { id }, data });
  }

  findActionItem(id: string): Promise<SessionActionItem | null> {
    return this.prisma.sessionActionItem.findUnique({ where: { id } });
  }

  async deleteActionItem(id: string): Promise<void> {
    await this.prisma.sessionActionItem.delete({ where: { id } });
  }

  countActionItems(sessionId: string): Promise<number> {
    return this.prisma.sessionActionItem.count({ where: { sessionId } });
  }

  findSchedule(id: string): Promise<MentorSchedule | null> {
    return this.prisma.mentorSchedule.findFirst({
      where: { id, deletedAt: null },
    });
  }

  createSchedule(data: Prisma.MentorScheduleCreateInput): Promise<MentorSchedule> {
    return this.prisma.mentorSchedule.create({ data });
  }

  deleteSchedule(id: string): Promise<MentorSchedule> {
    return this.prisma.mentorSchedule.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  listSchedules(
    mentorId: string,
    from: Date,
  ): Promise<Array<MentorSchedule & { session: LiveSession | null }>> {
    return this.prisma.mentorSchedule.findMany({
      where: { mentorId, deletedAt: null, endAt: { gte: from } },
      include: { session: true },
      orderBy: { startAt: 'asc' },
      take: 200,
    });
  }

  listOpenSchedules(
    from: Date,
    mentorId?: string,
  ): Promise<Array<MentorSchedule & { mentor: { id: string; fullName: string } }>> {
    return this.prisma.mentorSchedule.findMany({
      where: {
        deletedAt: null,
        startAt: { gte: from },
        // فتحة شاغرة = لا جلسة مرتبطة بها. القيد @unique على scheduleId يضمن
        // أن الارتباط واحد لواحد، فغياب السجل كافٍ للحكم بالشغور.
        session: { is: null },
        ...(mentorId ? { mentorId } : {}),
      },
      include: { mentor: { select: { id: true, fullName: true } } },
      orderBy: { startAt: 'asc' },
      take: 200,
    });
  }
}
