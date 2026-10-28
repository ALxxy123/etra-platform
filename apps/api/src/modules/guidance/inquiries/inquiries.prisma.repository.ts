import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AskGuidanceInquiryInput, GuidanceInquiryStatus, GuidanceBusinessCalendarSnapshot } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { assignedMentorUser, lockActiveEnrollment, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { afterMentorMessage, afterStudentMessage, escalationDue, packageInquiries, type InquiryClock } from './inquiry-rules';
import type {
  AskFail,
  EscalationResult,
  Fail,
  GuidanceInquiriesRepository,
  InquiryRow,
  InquiryThread,
  Notices,
  StudentInquiries,
} from './inquiries.repository';

type Tx = Prisma.TransactionClient;

const ROW_SELECT = {
  id: true,
  enrollmentId: true,
  subject: true,
  status: true,
  slaMinutes: true,
  businessCalendar: true,
  cycleStartedAt: true,
  cycleElapsedMinutes: true,
  firstReplyAt: true,
  firstResponseMinutes: true,
  escalatedAt: true,
  breachedAt: true,
  createdAt: true,
  updatedAt: true,
  milestone: { select: { title: true } },
  enrollment: { select: { user: { select: { fullName: true } }, track: { select: { title: true } } } },
} satisfies Prisma.GuidanceInquirySelect;

type RowPayload = Prisma.GuidanceInquiryGetPayload<{ select: typeof ROW_SELECT }>;

const toRow = ({ milestone, enrollment, ...row }: RowPayload): InquiryRow => ({
  ...row,
  milestoneTitle: milestone?.title ?? null,
  student: enrollment.user,
  trackTitle: enrollment.track.title,
});

interface InquiryLock extends InquiryClock {
  id: string;
  enrollmentId: string;
  subject: string;
}

/** صفّ السؤال مقفلاً — بعد قفل الاشتراك دائماً. */
async function lockInquiry(tx: Tx, inquiryId: string): Promise<InquiryLock | undefined> {
  const rows = await tx.$queryRaw<(Omit<InquiryLock, 'status'> & { status: GuidanceInquiryStatus })[]>`
    SELECT id, "enrollmentId", subject, status::text AS status, "slaMinutes", "cycleStartedAt", "cycleElapsedMinutes",
           "firstReplyAt", "firstResponseMinutes", "escalatedAt", "breachedAt", "businessCalendar"
    FROM guidance_inquiries WHERE id = ${inquiryId}::uuid FOR UPDATE`;
  return rows[0];
}

@Injectable()
export class GuidanceInquiriesPrismaRepository implements GuidanceInquiriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async studentOverview(enrollmentId: string): Promise<StudentInquiries | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        endsAt: true,
        entitlementSnapshot: true,
        track: { select: { title: true } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { id: true } },
        progress: {
          where: { inPlan: true, status: { not: 'LOCKED' } },
          orderBy: { position: 'asc' },
          select: { milestoneId: true, status: true, milestone: { select: { title: true } } },
        },
        inquiries: { orderBy: { updatedAt: 'desc' }, take: 100, select: ROW_SELECT },
      },
    });
    if (!e) return null;
    return {
      enrollmentId: e.id,
      userId: e.userId,
      status: e.status,
      endsAt: e.endsAt,
      entitlementSnapshot: e.entitlementSnapshot,
      hasMentor: e.assignments.length > 0,
      trackTitle: e.track.title,
      milestones: e.progress.map((p) => ({ milestoneId: p.milestoneId, title: p.milestone.title, status: p.status })),
      inquiries: e.inquiries.map(toRow),
    };
  }

  async thread(inquiryId: string): Promise<InquiryThread | null> {
    const row = await this.prisma.guidanceInquiry.findUnique({
      where: { id: inquiryId },
      select: {
        ...ROW_SELECT,
        enrollment: {
          select: {
            userId: true,
            status: true,
            endsAt: true,
            user: { select: { fullName: true } },
            track: { select: { title: true } },
            assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true, user: { select: { fullName: true } } } } } },
          },
        },
        messages: { orderBy: { createdAt: 'asc' }, select: { id: true, kind: true, body: true, createdAt: true, authorId: true } },
      },
    });
    if (!row) return null;
    const { messages, enrollment, milestone, ...rest } = row;
    const mentor = enrollment.assignments[0]?.mentor;
    return {
      ...rest,
      milestoneTitle: milestone?.title ?? null,
      student: enrollment.user,
      trackTitle: enrollment.track.title,
      userId: enrollment.userId,
      enrollmentStatus: enrollment.status,
      endsAt: enrollment.endsAt,
      mentorUserId: mentor?.userId ?? null,
      mentor: mentor ? mentor.user : null,
      messages,
    };
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async ask(input: { userId: string; enrollmentId: string; question: AskGuidanceInquiryInput; businessCalendar?: GuidanceBusinessCalendarSnapshot; maxOpen: number; now: Date }) {
    type Out = { ok: true; inquiryId: string; notices: Notices } | Fail<AskFail>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const guard = await lockActiveEnrollment(tx, input.enrollmentId, input.userId, input.now);
      if ('fail' in guard) return { ok: false, reason: guard.fail };
      const detail = await tx.guidanceEnrollment.findUniqueOrThrow({
        where: { id: input.enrollmentId },
        select: { entitlementSnapshot: true, user: { select: { fullName: true } } },
      });
      const pack = packageInquiries(detail.entitlementSnapshot);
      if (!pack.included || !pack.slaHours) return { ok: false, reason: 'NOT_INCLUDED' };
      const mentorUserId = await assignedMentorUser(tx, input.enrollmentId);
      if (!mentorUserId) return { ok: false, reason: 'NO_MENTOR' };

      // بلا مراسلة مباشرة: السؤال عن مرحلة مفتوحة في خطة الطالب نفسه.
      const milestoneId = input.question.milestoneId ?? null;
      if (!milestoneId && !pack.direct) return { ok: false, reason: 'MILESTONE_REQUIRED' };
      if (milestoneId) {
        const progress = await tx.guidanceMilestoneProgress.findUnique({
          where: { enrollmentId_milestoneId: { enrollmentId: input.enrollmentId, milestoneId } },
          select: { status: true, inPlan: true },
        });
        if (!progress || !progress.inPlan || progress.status === 'LOCKED') return { ok: false, reason: 'BAD_MILESTONE' };
      }
      // العدّ تحت قفل الاشتراك: طلبات متزامنة لا تتجاوز الحدّ.
      const open = await tx.guidanceInquiry.count({ where: { enrollmentId: input.enrollmentId, status: { in: ['WAITING_MENTOR', 'WAITING_STUDENT'] } } });
      if (open >= input.maxOpen) return { ok: false, reason: 'TOO_MANY' };

      const inquiry = await tx.guidanceInquiry.create({
        data: {
          enrollmentId: input.enrollmentId,
          milestoneId,
          subject: input.question.subject,
          slaMinutes: pack.slaHours * 60,
          ...(input.businessCalendar ? { businessCalendar: input.businessCalendar as Prisma.InputJsonValue } : {}),
          cycleStartedAt: input.now,
          createdById: input.userId,
          messages: { create: { authorId: input.userId, kind: 'QUESTION', body: input.question.body } },
        },
        select: { id: true },
      });
      const notices: Notices = [
        {
          userId: mentorUserId,
          type: 'SYSTEM',
          title: 'سؤال جديد من طالبك',
          message: `${detail.user.fullName}: ${input.question.subject}`,
          data: { enrollmentId: input.enrollmentId, inquiryId: inquiry.id },
          dedupeKey: `guidance-inquiry:${inquiry.id}:asked`,
        },
      ];
      return { ok: true, inquiryId: inquiry.id, notices: await writeNotices(tx, notices) };
    });
  }

  async studentMessage(input: { userId: string; inquiryId: string; body: string; now: Date }) {
    type Out = { ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'CLOSED' | 'NOT_ACTIVE' | 'EXPIRED'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const found = await tx.guidanceInquiry.findUnique({ where: { id: input.inquiryId }, select: { enrollmentId: true } });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const guard = await lockActiveEnrollment(tx, found.enrollmentId, input.userId, input.now);
      if ('fail' in guard) return { ok: false, reason: guard.fail };
      const inquiry = (await lockInquiry(tx, input.inquiryId))!;
      const patch = afterStudentMessage(inquiry, input.now);
      if (!patch) return { ok: false, reason: 'CLOSED' };
      const message = await tx.guidanceInquiryMessage.create({
        data: { inquiryId: inquiry.id, authorId: input.userId, kind: 'FOLLOW_UP', body: input.body },
        select: { id: true },
      });
      // `updatedAt` يتحرّك مع كل رسالة حتى حين لا يتغيّر العدّاد.
      await tx.guidanceInquiry.update({ where: { id: inquiry.id }, data: { ...patch, updatedAt: input.now } });
      const mentorUserId = await assignedMentorUser(tx, inquiry.enrollmentId);
      const notices: Notices = mentorUserId
        ? [
            {
              userId: mentorUserId,
              type: 'SYSTEM',
              title: inquiry.status === 'WAITING_STUDENT' ? 'ردّ طالبك بالمعلومة التي طلبتها' : 'متابعة من طالبك على سؤاله',
              message: inquiry.subject,
              data: { enrollmentId: inquiry.enrollmentId, inquiryId: inquiry.id },
              dedupeKey: `guidance-inquiry-message:${message.id}`,
            },
          ]
        : [];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }

  async close(input: { userId: string; inquiryId: string; now: Date }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'CLOSED'>> => {
      const found = await tx.guidanceInquiry.findUnique({ where: { id: input.inquiryId }, select: { enrollmentId: true } });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = await lockEnrollment(tx, found.enrollmentId);
      if (!enrollment || enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
      const inquiry = (await lockInquiry(tx, input.inquiryId))!;
      if (inquiry.status === 'CLOSED') return { ok: false, reason: 'CLOSED' };
      await tx.guidanceInquiry.update({
        where: { id: inquiry.id },
        data: { status: 'CLOSED', closedAt: input.now, closedById: input.userId, cycleStartedAt: null },
      });
      return { ok: true };
    });
  }

  // ─────────────────────────────── المرشد ───────────────────────────────

  async mentorList(mentorUserId: string): Promise<InquiryRow[]> {
    const rows = await this.prisma.guidanceInquiry.findMany({
      // أسئلة طلابه المعيَّنين له الآن — تنتقل مع الطالب إن تغيّر مرشده.
      where: { enrollment: { assignments: { some: { status: 'ACTIVE', mentor: { userId: mentorUserId } } } } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      select: ROW_SELECT,
    });
    return rows.map(toRow);
  }

  async mentorMessage(input: {
    mentorUserId: string;
    inquiryId: string;
    kind: 'REPLY' | 'INFO_REQUEST';
    body: string;
    now: Date;
    holidays: ReadonlySet<string>;
  }) {
    type Out = { ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_ALLOWED'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const found = await tx.guidanceInquiry.findUnique({ where: { id: input.inquiryId }, select: { enrollmentId: true } });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      if ((await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      if (enrollment.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ALLOWED' };
      const term = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollment.id }, select: { endsAt: true } });
      if (term.endsAt && term.endsAt <= input.now) return { ok: false, reason: 'NOT_ALLOWED' };
      const inquiry = (await lockInquiry(tx, input.inquiryId))!;
      const patch = afterMentorMessage(inquiry, input.kind, input.now, input.holidays);
      if (!patch) return { ok: false, reason: 'NOT_ALLOWED' };
      const message = await tx.guidanceInquiryMessage.create({
        data: { inquiryId: inquiry.id, authorId: input.mentorUserId, kind: input.kind, body: input.body },
        select: { id: true },
      });
      await tx.guidanceInquiry.update({ where: { id: inquiry.id }, data: { ...patch, updatedAt: input.now } });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: input.kind === 'INFO_REQUEST' ? 'مرشدك يحتاج معلومة ليجيب سؤالك' : 'أجاب مرشدك عن سؤالك',
          message: inquiry.subject,
          data: { enrollmentId: enrollment.id, inquiryId: inquiry.id },
          dedupeKey: `guidance-inquiry-message:${message.id}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }

  // ─────────────────────────────── الأدمن والتصعيد ───────────────────────────────

  async adminList() {
    const rows = await this.prisma.guidanceInquiry.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 300,
      select: {
        ...ROW_SELECT,
        enrollment: {
          select: {
            user: { select: { fullName: true } },
            track: { select: { title: true } },
            assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { user: { select: { fullName: true } } } } } },
          },
        },
      },
    });
    return rows.map((row) => ({ ...toRow(row), mentor: row.enrollment.assignments[0]?.mentor.user ?? null }));
  }

  async waitingIds(): Promise<string[]> {
    const rows = await this.prisma.guidanceInquiry.findMany({
      where: { status: 'WAITING_MENTOR', OR: [{ escalatedAt: null }, { breachedAt: null }] },
      orderBy: { cycleStartedAt: 'asc' },
      take: 500,
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async escalate(input: { inquiryId: string; now: Date; holidays: ReadonlySet<string> }): Promise<EscalationResult | null> {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.guidanceInquiry.findUnique({
        where: { id: input.inquiryId },
        select: { enrollmentId: true, enrollment: { select: { user: { select: { fullName: true } } } } },
      });
      if (!found) return null;
      await lockEnrollment(tx, found.enrollmentId);
      const inquiry = await lockInquiry(tx, input.inquiryId);
      // الفحص تحت القفل: ربما أجاب المرشد بين القراءة والقفل.
      const kind = inquiry ? escalationDue(inquiry, input.now, input.holidays) : null;
      if (!inquiry || !kind || !inquiry.cycleStartedAt) return null;
      await tx.guidanceInquiry.update({
        where: { id: inquiry.id },
        // من تجاوز المهلة بلا تصعيد سابق يُسجَّل له الاثنان: لا تصعيد «قبل الحدّ» بعد فواته.
        data: kind === 'BREACH' ? { breachedAt: input.now, escalatedAt: inquiry.escalatedAt ?? input.now } : { escalatedAt: input.now },
      });
      return {
        kind,
        inquiryId: inquiry.id,
        subject: inquiry.subject,
        student: found.enrollment.user,
        mentorUserId: await assignedMentorUser(tx, found.enrollmentId),
        cycleStartedAt: inquiry.cycleStartedAt,
      };
    });
  }
}
