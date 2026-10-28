import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  GUIDANCE_SESSION_PURPOSE_LABELS,
  type GuidanceEnrollmentStatus,
  type GuidanceSessionStatus,
  type RecordGuidanceSessionOutcomeInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { riyadhDateTime } from '../../mail/mail.templates';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { lockEnrollment } from '../journey/journey.prisma.repository';
import { hasGuidanceBookingOverlap, lockGuidanceSchedules } from './schedule-locks';
import {
  BOOKABLE_ENROLLMENT_STATUSES,
  canReschedule,
  classifyStudentCancel,
  isSlotBookable,
  outcomeTooEarly,
  purposeFor,
  sessionMinutesLimit,
} from './session-rules';
import type {
  AdminSessionRow,
  BookFail,
  Fail,
  GuidanceSessionsRepository,
  MentorSlotView,
  Notices,
  OpenSlot,
  SessionDetail,
  StudentSessionsContext,
} from './sessions.repository';

type Tx = Prisma.TransactionClient;

const SESSIONS_KEY = 'mentor.sessions.total';
/** حالات تشغل الموعد (وتطابق الفهرس الجزئي `guidance_sessions_slot_taken`). */
const TAKING: GuidanceSessionStatus[] = ['BOOKED', 'COMPLETED', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW'];

const isUnique = (error: unknown) => (error as { code?: string }).code === 'P2002';
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const when = (d: Date) => riyadhDateTime(d) ?? d.toISOString();

interface SlotRow {
  id: string;
  mentorId: string;
  startAt: Date;
  endAt: Date;
  minutes: number;
  cancelledAt: Date | null;
}

interface SessionRow {
  id: string;
  status: GuidanceSessionStatus;
  startAt: Date;
  slotId: string;
  mentorId: string;
  reservationId: string;
  enrollmentId: string;
  userId: string;
  mentorUserId: string;
}

/** صفّ الجلسة مقفلاً مع صاحب الاشتراك ومستخدم المرشد — لفحص الملكية في المعاملة. */
async function lockSession(tx: Tx, sessionId: string): Promise<SessionRow | undefined> {
  const rows = await tx.$queryRaw<SessionRow[]>`
    SELECT s.id, s.status::text AS status, s."startAt", s."slotId", s."mentorId", s."reservationId",
           s."enrollmentId", e."userId", m."userId" AS "mentorUserId"
    FROM guidance_sessions s
    JOIN guidance_enrollments e ON e.id = s."enrollmentId"
    JOIN guidance_mentors m ON m.id = s."mentorId"
    WHERE s.id = ${sessionId}::uuid
    FOR UPDATE OF s`;
  return rows[0];
}

async function lockSlot(tx: Tx, slotId: string): Promise<SlotRow | undefined> {
  const rows = await tx.$queryRaw<SlotRow[]>`
    SELECT id, "mentorId", "startAt", "endAt", minutes, "cancelledAt"
    FROM guidance_mentor_slots WHERE id = ${slotId}::uuid FOR UPDATE`;
  return rows[0];
}

const slotTaken = (tx: Tx, slotId: string, exceptSessionId?: string) =>
  tx.guidanceSession.count({
    where: { slotId, status: { in: TAKING }, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
  });

async function writeNotices(tx: Tx, notices: Notices): Promise<Notices> {
  if (notices.length > 0) await tx.notification.createMany({ data: notices, skipDuplicates: true });
  return notices;
}

@Injectable()
export class GuidanceSessionsPrismaRepository implements GuidanceSessionsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: GuidanceEntitlementLedger,
  ) {}

  mentorByUser(userId: string) {
    return this.prisma.guidanceMentor.findUnique({
      where: { userId },
      select: { id: true, userId: true, status: true },
    });
  }

  // ─────────────────────────────── مواعيد المرشد ───────────────────────────────

  async createSlots(input: {
    mentorId: string;
    mentorUserId: string;
    starts: Date[];
    minutes: number;
    meetingUrl: string;
    actorId: string;
  }) {
    const span = input.minutes * 60_000;
    const first = Math.min(...input.starts.map((d) => d.getTime()));
    const last = Math.max(...input.starts.map((d) => d.getTime())) + span;
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; count: number } | Fail<'OVERLAP'>> => {
      // طلبان متزامنان من المرشد نفسه لا يفتحان موعدين متداخلين.
      await lockGuidanceSchedules(tx, [input.mentorUserId]);
      const window = { lt: new Date(last), gt: new Date(first - 2 * 3_600_000) };
      const [own, intro] = await Promise.all([
        tx.guidanceMentorSlot.findMany({
          where: { mentorId: input.mentorId, cancelledAt: null, startAt: window },
          select: { startAt: true, endAt: true },
        }),
        // ومع جلساته التعريفية: المرشد شخص واحد في الوقت نفسه.
        tx.guidanceIntroSlot.findMany({
          where: { hostId: input.mentorUserId, cancelledAt: null, startAt: window },
          select: { startAt: true, endAt: true },
        }),
      ]);
      const busy = [...own, ...intro];
      const clash = input.starts.some((s) =>
        busy.some((b) => b.startAt.getTime() < s.getTime() + span && b.endAt.getTime() > s.getTime()),
      );
      if (clash) return { ok: false, reason: 'OVERLAP' };
      await tx.guidanceMentorSlot.createMany({
        data: input.starts.map((startAt) => ({
          mentorId: input.mentorId,
          startAt,
          endAt: new Date(startAt.getTime() + span),
          minutes: input.minutes,
          meetingUrl: input.meetingUrl,
          createdById: input.actorId,
        })),
      });
      return { ok: true, count: input.starts.length };
    });
  }

  async mentorSlots(mentorId: string | null, from: Date): Promise<MentorSlotView[]> {
    const rows = await this.prisma.guidanceMentorSlot.findMany({
      where: { ...(mentorId ? { mentorId } : {}), startAt: { gte: from } },
      orderBy: { startAt: 'asc' },
      take: 300,
      select: {
        id: true,
        startAt: true,
        endAt: true,
        minutes: true,
        meetingUrl: true,
        cancelledAt: true,
        sessions: {
          where: { status: { in: TAKING } },
          take: 1,
          select: {
            id: true,
            status: true,
            purpose: true,
            agenda: true,
            enrollmentId: true,
            enrollment: { select: { user: { select: { fullName: true } }, track: { select: { title: true } } } },
          },
        },
      },
    });
    return rows.map(({ sessions, ...slot }) => {
      const s = sessions[0];
      return {
        ...slot,
        session: s
          ? {
              id: s.id,
              status: s.status,
              purpose: s.purpose,
              agenda: s.agenda,
              enrollmentId: s.enrollmentId,
              student: { fullName: s.enrollment.user.fullName },
              trackTitle: s.enrollment.track.title,
            }
          : null,
      };
    });
  }

  async cancelSlot(input: { slotId: string; mentorId: string | null; reason: string; actorId: string; now: Date }) {
    return this.prisma.$transaction(
      async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'PAST' | 'CANCELLED'>> => {
        const slot = await lockSlot(tx, input.slotId);
        if (!slot || (input.mentorId && slot.mentorId !== input.mentorId)) return { ok: false, reason: 'NOT_FOUND' };
        if (slot.cancelledAt) return { ok: false, reason: 'CANCELLED' };
        if (slot.startAt <= input.now) return { ok: false, reason: 'PAST' };
        await tx.guidanceMentorSlot.update({
          where: { id: slot.id },
          data: { cancelledAt: input.now, cancelReason: input.reason },
        });
        const booked = await tx.guidanceSession.findFirst({
          where: { slotId: slot.id, status: 'BOOKED' },
          select: { id: true },
        });
        const notices: Notices = [];
        if (booked) {
          const session = (await lockSession(tx, booked.id))!;
          await tx.guidanceSession.update({
            where: { id: session.id },
            data: { status: 'CANCELLED_BY_STAFF', cancelledAt: input.now, cancelReason: input.reason, cancelledById: input.actorId },
          });
          await this.ledger.settleInTx(tx, 'RELEASE', {
            reservationId: session.reservationId,
            idempotencyKey: `session:${session.id}:release`,
            reason: 'slot cancelled by staff',
            actorId: input.actorId,
          });
          notices.push({
            userId: session.userId,
            type: 'SYSTEM',
            title: 'أُلغيت جلستك مع المرشد',
            message: `أُلغي موعد ${when(slot.startAt)} من طرف الفريق، وعاد رصيد الجلسة لباقتك. احجز موعداً آخر من «إرشادي».`,
            data: { sessionId: session.id, enrollmentId: session.enrollmentId },
            dedupeKey: `guidance-session:${session.id}:staff-cancel:${session.userId}`,
          });
        }
        await tx.guidanceAudit.create({
          data: {
            actorId: input.actorId,
            action: 'session.slot.cancel',
            entityType: 'GuidanceMentorSlot',
            entityId: slot.id,
            reason: input.reason,
            metadata: { releasedSessionId: booked?.id ?? null },
          },
        });
        return { ok: true, notices: await writeNotices(tx, notices) };
      },
    );
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async studentContext(userId: string, enrollmentId: string): Promise<StudentSessionsContext | null> {
    const row = await this.prisma.guidanceEnrollment.findFirst({
      where: { id: enrollmentId, userId },
      select: {
        id: true,
        status: true,
        entitlementSnapshot: true,
        track: { select: { title: true } },
        balances: { where: { key: SESSIONS_KEY }, select: { granted: true, reserved: true, consumed: true } },
        assignments: {
          where: { status: 'ACTIVE' },
          take: 1,
          select: { mentor: { select: { id: true, user: { select: { fullName: true } } } } },
        },
        sessions: {
          orderBy: { startAt: 'desc' },
          select: {
            id: true,
            purpose: true,
            status: true,
            startAt: true,
            endAt: true,
            agenda: true,
            rescheduleCount: true,
            summary: true,
            nextSteps: true,
            cancelReason: true,
            slot: { select: { meetingUrl: true } },
          },
        },
      },
    });
    if (!row) return null;
    const balance = row.balances[0];
    const mentor = row.assignments[0]?.mentor;
    return {
      enrollmentId: row.id,
      status: row.status,
      trackTitle: row.track.title,
      minutesLimit: sessionMinutesLimit(row.entitlementSnapshot),
      mentor: mentor ? { id: mentor.id, firstName: firstName(mentor.user.fullName) } : null,
      balance: balance ? { ...balance, available: balance.granted - balance.reserved - balance.consumed } : null,
      diagnosisDone: row.sessions.some((s) => s.purpose === 'DIAGNOSIS' && s.status === 'COMPLETED'),
      sessions: row.sessions.map(({ slot, ...s }) => ({
        ...s,
        meetingUrl: s.status === 'BOOKED' ? slot.meetingUrl : null,
      })),
    };
  }

  async openSlots(mentorId: string, minutesLimit: number, from: Date): Promise<OpenSlot[]> {
    return this.prisma.guidanceMentorSlot.findMany({
      where: {
        mentorId,
        cancelledAt: null,
        startAt: { gte: from },
        minutes: { lte: minutesLimit },
        sessions: { none: { status: { in: TAKING } } },
      },
      orderBy: { startAt: 'asc' },
      take: 60,
      select: { id: true, startAt: true, endAt: true, minutes: true },
    });
  }

  async book(input: {
    userId: string;
    enrollmentId: string;
    slotId: string;
    agenda: string;
    minLeadHours: number;
    now: Date;
  }): Promise<{ ok: true; sessionId: string; notices: Notices } | Fail<BookFail>> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const candidate = await tx.guidanceMentorSlot.findUnique({ where: { id: input.slotId }, select: { mentor: { select: { userId: true } } } });
        if (!candidate) return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        await lockGuidanceSchedules(tx, [input.userId, candidate.mentor.userId]);
        // الترتيب: الموعد، ثم الاشتراك، ثم صفّ الرصيد (داخل الدفتر).
        const slot = await lockSlot(tx, input.slotId);
        if (!slot || !isSlotBookable(slot, input.now, input.minLeadHours)) {
          return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        }
        const enrollments = await tx.$queryRaw<{ id: string; status: GuidanceEnrollmentStatus; entitlementSnapshot: unknown; endsAt: Date | null }[]>`
          SELECT id, status::text AS status, "entitlementSnapshot", "endsAt" FROM guidance_enrollments
          WHERE id = ${input.enrollmentId}::uuid AND "userId" = ${input.userId}::uuid FOR UPDATE`;
        const enrollment = enrollments[0];
        if (!enrollment) return { ok: false as const, reason: 'NOT_FOUND' as const };
        if (enrollment.status === 'PENDING_MATCH') return { ok: false as const, reason: 'NO_MENTOR' as const };
        if (!(BOOKABLE_ENROLLMENT_STATUSES as readonly string[]).includes(enrollment.status)) {
          return { ok: false as const, reason: 'NOT_ACTIVE' as const };
        }
        // AC-13: الجلسة داخل مدة الباقة — موعد بعد نهايتها لا يُحجز ولو بقي رصيد.
        if (enrollment.endsAt && slot.startAt >= enrollment.endsAt) return { ok: false as const, reason: 'AFTER_END' as const };
        const assignment = await tx.guidanceMentorAssignment.findFirst({
          where: { enrollmentId: enrollment.id, status: 'ACTIVE' },
          select: { mentorId: true, mentor: { select: { userId: true } } },
        });
        if (!assignment) return { ok: false as const, reason: 'NO_MENTOR' as const };
        // موعد مرشد آخر لا يُكشف وجوده: «غير متاح» كأي موعد آخر.
        if (assignment.mentorId !== slot.mentorId) return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        if (slot.minutes > sessionMinutesLimit(enrollment.entitlementSnapshot)) {
          return { ok: false as const, reason: 'TOO_LONG' as const };
        }
        if ((await slotTaken(tx, slot.id)) > 0) return { ok: false as const, reason: 'SLOT_TAKEN' as const };
        if (await hasGuidanceBookingOverlap(tx, { userIds: [input.userId, candidate.mentor.userId], startAt: slot.startAt, endAt: slot.endAt })) return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        const open = await tx.guidanceSession.count({ where: { enrollmentId: enrollment.id, status: 'BOOKED' } });
        if (open > 0) return { ok: false as const, reason: 'OPEN_BOOKING' as const };
        const diagnosisDone =
          (await tx.guidanceSession.count({
            where: { enrollmentId: enrollment.id, purpose: 'DIAGNOSIS', status: 'COMPLETED' },
          })) > 0;
        const purpose = purposeFor(enrollment.status, diagnosisDone);

        const sessionId = randomUUID();
        // رصيد غير كافٍ يرمي 409 فتتراجع المعاملة كلها — لا جلسة بلا رصيد.
        const reservation = await this.ledger.reserveInTx(tx, {
          enrollmentId: enrollment.id,
          key: SESSIONS_KEY,
          quantity: 1,
          idempotencyKey: `session:${sessionId}:reserve`,
          reason: 'session booking',
          actorId: input.userId,
        });
        await tx.guidanceSession.create({
          data: {
            id: sessionId,
            enrollmentId: enrollment.id,
            mentorId: slot.mentorId,
            slotId: slot.id,
            purpose,
            startAt: slot.startAt,
            endAt: slot.endAt,
            agenda: input.agenda,
            reservationId: reservation.entryId,
          },
        });
        const student = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { fullName: true } });
        const notices: Notices = [
          {
            userId: assignment.mentor.userId,
            type: 'SYSTEM',
            title: 'حجز جديد في الإرشاد',
            message: `${student.fullName} حجز ${GUIDANCE_SESSION_PURPOSE_LABELS[purpose]} في ${when(slot.startAt)}. اقرأ ما يريد مناقشته قبل الموعد.`,
            data: { sessionId },
            dedupeKey: `guidance-session:${sessionId}:booked:${assignment.mentor.userId}`,
          },
        ];
        return { ok: true as const, sessionId, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      // موعد واحد لطالبين، أو حجزان مفتوحان للطالب نفسه، بطلبين متزامنين.
      if (isUnique(error)) return { ok: false, reason: 'CONFLICT' };
      throw error;
    }
  }

  async cancelByStudent(input: { userId: string; sessionId: string; cancelHours: number; now: Date }) {
    return this.prisma.$transaction(
      async (tx): Promise<{ ok: true; late: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED'>> => {
        const session = await lockSession(tx, input.sessionId);
        if (!session || session.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
        if (session.status !== 'BOOKED') return { ok: false, reason: 'NOT_BOOKED' };
        const status = classifyStudentCancel(session.startAt, input.now, input.cancelHours);
        const late = status === 'LATE_CANCELLED';
        await tx.guidanceSession.update({
          where: { id: session.id },
          data: { status, cancelledAt: input.now, cancelledById: input.userId },
        });
        await this.ledger.settleInTx(tx, late ? 'CONSUME' : 'RELEASE', {
          reservationId: session.reservationId,
          idempotencyKey: `session:${session.id}:${late ? 'consume' : 'release'}`,
          reason: late ? 'late cancellation by student' : 'cancelled by student',
          actorId: input.userId,
        });
        const notices: Notices = [
          {
            userId: session.mentorUserId,
            type: 'SYSTEM',
            title: 'أُلغيت جلسة في الإرشاد',
            message: `ألغى الطالب جلسة ${when(session.startAt)}${late ? ' (إلغاء متأخر)' : ''}. عاد الموعد متاحاً.`,
            data: { sessionId: session.id },
            dedupeKey: `guidance-session:${session.id}:cancel:${session.mentorUserId}`,
          },
        ];
        return { ok: true, late, notices: await writeNotices(tx, notices) };
      },
    );
  }

  async reschedule(input: {
    userId: string;
    sessionId: string;
    slotId: string;
    cancelHours: number;
    minLeadHours: number;
    now: Date;
  }) {
    type Out =
      | { ok: true; notices: Notices }
      | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_LATE' | 'SLOT_UNAVAILABLE' | 'SLOT_TAKEN' | 'TOO_LONG' | 'AFTER_END' | 'CONFLICT'>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const candidate = await tx.guidanceSession.findUnique({ where: { id: input.sessionId }, select: { enrollmentId: true, enrollment: { select: { userId: true } }, mentor: { select: { userId: true } } } });
        if (!candidate || candidate.enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
        await lockGuidanceSchedules(tx, [input.userId, candidate.mentor.userId]);
        const slot = await lockSlot(tx, input.slotId);
        const lockedEnrollment = await lockEnrollment(tx, candidate.enrollmentId);
        if (!lockedEnrollment || lockedEnrollment.status === 'PAUSED' || lockedEnrollment.status === 'CANCELLED') return { ok: false, reason: 'NOT_BOOKED' };
        const session = await lockSession(tx, input.sessionId);
        if (!session || session.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
        if (session.status !== 'BOOKED') return { ok: false, reason: 'NOT_BOOKED' };
        if (!canReschedule(session.startAt, input.now, input.cancelHours)) return { ok: false, reason: 'TOO_LATE' };
        if (
          !slot ||
          slot.id === session.slotId ||
          slot.mentorId !== session.mentorId ||
          !isSlotBookable(slot, input.now, input.minLeadHours)
        ) {
          return { ok: false, reason: 'SLOT_UNAVAILABLE' };
        }
        const enrollment = await tx.guidanceEnrollment.findUniqueOrThrow({
          where: { id: session.enrollmentId },
          select: { entitlementSnapshot: true, endsAt: true },
        });
        if (slot.minutes > sessionMinutesLimit(enrollment.entitlementSnapshot)) return { ok: false, reason: 'TOO_LONG' };
        if (enrollment.endsAt && slot.startAt >= enrollment.endsAt) return { ok: false, reason: 'AFTER_END' };
        if ((await slotTaken(tx, slot.id, session.id)) > 0) return { ok: false, reason: 'SLOT_TAKEN' };
        if (await hasGuidanceBookingOverlap(tx, { userIds: [input.userId, candidate.mentor.userId], startAt: slot.startAt, endAt: slot.endAt, exceptSessionId: session.id })) return { ok: false, reason: 'SLOT_UNAVAILABLE' };
        // الحجز نفسه ينتقل بقيده — لا تحرير ولا حجز جديد.
        await tx.guidanceSession.update({
          where: { id: session.id },
          data: { slotId: slot.id, startAt: slot.startAt, endAt: slot.endAt, rescheduleCount: { increment: 1 } },
        });
        const notices: Notices = [
          {
            userId: session.mentorUserId,
            type: 'SYSTEM',
            title: 'غيّر طالب موعد جلسته',
            message: `نُقلت جلسة ${when(session.startAt)} إلى ${when(slot.startAt)}.`,
            data: { sessionId: session.id },
            dedupeKey: `guidance-session:${session.id}:moved:${slot.id}`,
          },
        ];
        return { ok: true, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      if (isUnique(error)) return { ok: false as const, reason: 'CONFLICT' as const };
      throw error;
    }
  }

  // ─────────────────────────────── المرشد والأدمن ───────────────────────────────

  async sessionForMentor(mentorUserId: string | null, sessionId: string): Promise<SessionDetail | null> {
    const row = await this.prisma.guidanceSession.findFirst({
      where: { id: sessionId, ...(mentorUserId ? { mentor: { userId: mentorUserId } } : {}) },
      select: {
        id: true,
        enrollmentId: true,
        purpose: true,
        status: true,
        startAt: true,
        endAt: true,
        agenda: true,
        summary: true,
        nextSteps: true,
        internalNotes: true,
        slot: { select: { meetingUrl: true } },
        enrollment: {
          select: {
            user: { select: { id: true, fullName: true, email: true } },
            track: { select: { title: true } },
            package: { select: { name: true } },
            assessmentResult: { select: { brief: true } },
            sessions: {
              where: { id: { not: sessionId }, status: { in: ['COMPLETED', 'STUDENT_NO_SHOW', 'MENTOR_NO_SHOW'] } },
              orderBy: { startAt: 'desc' },
              select: { id: true, purpose: true, status: true, startAt: true, summary: true, nextSteps: true },
            },
          },
        },
      },
    });
    if (!row) return null;
    const { slot, enrollment, ...session } = row;
    return {
      ...session,
      meetingUrl: slot.meetingUrl,
      student: enrollment.user,
      track: enrollment.track,
      package: enrollment.package,
      brief: enrollment.assessmentResult?.brief ?? null,
      history: enrollment.sessions,
    };
  }

  async recordOutcome(input: {
    mentorUserId: string;
    sessionId: string;
    outcome: RecordGuidanceSessionOutcomeInput;
    graceMinutes: number;
    now: Date;
  }) {
    return this.prisma.$transaction(
      async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_EARLY'>> => {
        // Freeze/refund approval takes enrollment -> sessions -> balances. Take the
        // same order before consuming a paid session so eligibility cannot race use.
        const subject = await tx.guidanceSession.findUnique({ where: { id: input.sessionId }, select: { enrollmentId: true } });
        if (!subject) return { ok: false, reason: 'NOT_FOUND' };
        const enrollment = await lockEnrollment(tx, subject.enrollmentId);
        if (!enrollment) return { ok: false, reason: 'NOT_FOUND' };
        const session = await lockSession(tx, input.sessionId);
        if (!session || session.mentorUserId !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
        if (enrollment.status === 'PAUSED' || enrollment.status === 'CANCELLED') return { ok: false, reason: 'NOT_BOOKED' };
        if (session.status !== 'BOOKED') return { ok: false, reason: 'NOT_BOOKED' };
        const { outcome } = input;
        if (outcomeTooEarly(outcome.outcome, session.startAt, input.now, input.graceMinutes)) {
          return { ok: false, reason: 'TOO_EARLY' };
        }
        await tx.guidanceSession.update({
          where: { id: session.id },
          data: {
            status: outcome.outcome,
            summary: outcome.outcome === 'COMPLETED' ? outcome.summary : null,
            nextSteps: outcome.outcome === 'COMPLETED' ? outcome.nextSteps : null,
            internalNotes: outcome.internalNotes ?? null,
            outcomeAt: input.now,
            outcomeById: input.mentorUserId,
          },
        });
        await this.ledger.settleInTx(tx, 'CONSUME', {
          reservationId: session.reservationId,
          idempotencyKey: `session:${session.id}:consume`,
          reason: outcome.outcome === 'COMPLETED' ? 'session completed' : 'student no-show',
          actorId: input.mentorUserId,
        });
        const notices: Notices = [
          outcome.outcome === 'COMPLETED'
            ? {
                userId: session.userId,
                type: 'SYSTEM',
                title: 'ملخّص جلستك مع المرشد',
                message: `الخطوة التالية: ${outcome.nextSteps}`,
                data: { sessionId: session.id, enrollmentId: session.enrollmentId },
                dedupeKey: `guidance-session:${session.id}:summary:${session.userId}`,
              }
            : {
                userId: session.userId,
                type: 'SYSTEM',
                title: 'سُجّل غيابك عن جلسة الإرشاد',
                message: `لم تحضر جلسة ${when(session.startAt)}، واحتُسبت من رصيد باقتك وفق سياسة الحضور. إن كان لديك عذر فراسل الدعم.`,
                data: { sessionId: session.id, enrollmentId: session.enrollmentId },
                dedupeKey: `guidance-session:${session.id}:no-show:${session.userId}`,
              },
        ];
        return { ok: true, notices: await writeNotices(tx, notices) };
      },
    );
  }

  async adminSessions(status: GuidanceSessionStatus | undefined): Promise<AdminSessionRow[]> {
    const rows = await this.prisma.guidanceSession.findMany({
      where: status ? { status } : {},
      orderBy: { startAt: 'desc' },
      take: 200,
      select: {
        id: true,
        status: true,
        purpose: true,
        startAt: true,
        mentor: { select: { user: { select: { fullName: true } } } },
        enrollment: { select: { user: { select: { fullName: true } }, track: { select: { title: true } } } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      purpose: r.purpose,
      startAt: r.startAt,
      student: { fullName: r.enrollment.user.fullName },
      mentor: { fullName: r.mentor.user.fullName },
      trackTitle: r.enrollment.track.title,
    }));
  }

  async mentorNoShow(input: { sessionId: string; reason: string; actorId: string; graceMinutes: number; now: Date }) {
    return this.prisma.$transaction(
      async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_EARLY'>> => {
        const session = await lockSession(tx, input.sessionId);
        if (!session) return { ok: false, reason: 'NOT_FOUND' };
        if (session.status !== 'BOOKED') return { ok: false, reason: 'NOT_BOOKED' };
        if (outcomeTooEarly('STUDENT_NO_SHOW', session.startAt, input.now, input.graceMinutes)) {
          return { ok: false, reason: 'TOO_EARLY' };
        }
        await tx.guidanceSession.update({
          where: { id: session.id },
          data: { status: 'MENTOR_NO_SHOW', internalNotes: input.reason, outcomeAt: input.now, outcomeById: input.actorId },
        });
        // غياب المرشد لا يُحتسب على الطالب: يعود الرصيد (AC-08).
        await this.ledger.settleInTx(tx, 'RELEASE', {
          reservationId: session.reservationId,
          idempotencyKey: `session:${session.id}:release`,
          reason: 'mentor no-show',
          actorId: input.actorId,
        });
        await tx.guidanceAudit.create({
          data: {
            actorId: input.actorId,
            action: 'session.mentor-no-show',
            entityType: 'GuidanceSession',
            entityId: session.id,
            reason: input.reason,
          },
        });
        const notices: Notices = [
          {
            userId: session.userId,
            type: 'SYSTEM',
            title: 'نعتذر: لم يحضر المرشد جلستك',
            message: `عاد رصيد جلسة ${when(session.startAt)} لباقتك كاملاً. احجز موعداً آخر من «إرشادي».`,
            data: { sessionId: session.id, enrollmentId: session.enrollmentId },
            dedupeKey: `guidance-session:${session.id}:mentor-no-show:${session.userId}`,
          },
          {
            userId: session.mentorUserId,
            type: 'SYSTEM',
            title: 'سُجّل غيابك عن جلسة إرشاد',
            message: `سجّلت الإدارة غيابك عن جلسة ${when(session.startAt)}، وأُعيد الرصيد للطالب.`,
            data: { sessionId: session.id },
            dedupeKey: `guidance-session:${session.id}:mentor-no-show:${session.mentorUserId}`,
          },
        ];
        return { ok: true, notices: await writeNotices(tx, notices) };
      },
    );
  }
}
