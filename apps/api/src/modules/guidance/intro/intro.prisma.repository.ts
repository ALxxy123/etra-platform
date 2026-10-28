import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { GuidanceIntroOutcome } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import type {
  BookResult,
  BookingWrite,
  GuidanceIntroRepository,
  IntroBookingRecord,
  IntroSlotRecord,
} from './intro.repository';
import { overlappingStarts } from './intro-rules';
import { hasGuidanceBookingOverlap, lockGuidanceSchedules } from '../sessions/schedule-locks';

type Tx = Prisma.TransactionClient;

/** الحالات التي «تشغل» الموعد أو تُحتسب في الحدّ اليومي. */
const TAKING = ['BOOKED', 'COMPLETED', 'NO_SHOW'] as const;

const SLOT_SELECT = {
  id: true,
  hostId: true,
  startAt: true,
  endAt: true,
  meetingUrl: true,
  cancelledAt: true,
  host: { select: { fullName: true } },
} satisfies Prisma.GuidanceIntroSlotSelect;

type SlotRow = Prisma.GuidanceIntroSlotGetPayload<{ select: typeof SLOT_SELECT }>;

const BOOKING_SELECT = {
  id: true,
  slotId: true,
  userId: true,
  status: true,
  reason: true,
  outcome: true,
  outcomeNotes: true,
  cancelledAt: true,
  markedAt: true,
  createdAt: true,
  slot: { select: SLOT_SELECT },
  user: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.GuidanceIntroBookingSelect;

type BookingRow = Prisma.GuidanceIntroBookingGetPayload<{ select: typeof BOOKING_SELECT }>;

function toSlot(row: SlotRow): IntroSlotRecord {
  const { host, ...rest } = row;
  return { ...rest, hostName: host.fullName };
}

function toBooking(row: BookingRow): IntroBookingRecord {
  const { slot, user, ...rest } = row;
  return { ...rest, slot: toSlot(slot), student: user };
}

/** قفل استشاري ينتهي بانتهاء المعاملة — يسلسل الفحص-ثم-الكتابة لمفتاح واحد. */
function lock(tx: Tx, key: string) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

@Injectable()
export class GuidanceIntroPrismaRepository implements GuidanceIntroRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listOpenSlots(from: Date, to: Date): Promise<IntroSlotRecord[]> {
    const rows = await this.prisma.guidanceIntroSlot.findMany({
      where: {
        cancelledAt: null,
        startAt: { gte: from, lt: to },
        bookings: { none: { status: { in: [...TAKING] } } },
      },
      select: SLOT_SELECT,
      orderBy: { startAt: 'asc' },
      take: 200,
    });
    return rows.map(toSlot);
  }

  async findSlot(id: string): Promise<IntroSlotRecord | null> {
    const row = await this.prisma.guidanceIntroSlot.findUnique({ where: { id }, select: SLOT_SELECT });
    return row ? toSlot(row) : null;
  }

  createSlots(hostId: string, createdById: string, starts: Date[], meetingUrl: string, durationMinutes: number) {
    return this.prisma.$transaction(async (tx) => {
      await lockGuidanceSchedules(tx, [hostId]);
      const span = durationMinutes * 60_000;
      const min = new Date(Math.min(...starts.map((s) => s.getTime())) - span);
      const max = new Date(Math.max(...starts.map((s) => s.getTime())) + span);
      const existing = await tx.guidanceIntroSlot.findMany({
        where: { hostId, cancelledAt: null, startAt: { lt: max }, endAt: { gt: min } },
        select: { startAt: true, endAt: true },
      });
      const paid = await tx.guidanceMentorSlot.findMany({
        where: { mentor: { userId: hostId }, cancelledAt: null, startAt: { lt: max }, endAt: { gt: min } },
        select: { startAt: true, endAt: true },
      });
      const conflicts = overlappingStarts(starts, [...existing, ...paid], durationMinutes);
      if (conflicts.length > 0) return { created: [], conflicts };

      const created: IntroSlotRecord[] = [];
      for (const start of starts) {
        const row = await tx.guidanceIntroSlot.create({
          data: { hostId, createdById, startAt: start, endAt: new Date(start.getTime() + span), meetingUrl },
          select: SLOT_SELECT,
        });
        created.push(toSlot(row));
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: createdById,
          action: 'intro.slots.create',
          entityType: 'user',
          entityId: hostId,
          metadata: { count: created.length },
        },
      });
      return { created, conflicts: [] };
    });
  }

  cancelSlot(id: string, actorId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.guidanceIntroSlot.updateMany({
        where: { id, cancelledAt: null },
        data: { cancelledAt: new Date() },
      });
      if (updated.count === 0) return 'already_cancelled' as const;
      await tx.guidanceIntroBooking.updateMany({
        where: { slotId: id, status: 'BOOKED' },
        data: { status: 'CANCELLED_BY_STAFF', cancelledAt: new Date() },
      });
      await tx.guidanceAudit.create({
        data: { actorId, action: 'intro.slot.cancel', entityType: 'intro_slot', entityId: id, reason },
      });
      return 'ok' as const;
    });
  }

  async listStaffSlots(hostId: string | null, from: Date, to: Date) {
    const rows = await this.prisma.guidanceIntroSlot.findMany({
      where: { ...(hostId ? { hostId } : {}), startAt: { gte: from, lt: to } },
      select: { ...SLOT_SELECT, bookings: { select: BOOKING_SELECT, orderBy: { createdAt: 'desc' } } },
      orderBy: { startAt: 'asc' },
      take: 300,
    });
    return rows.map(({ bookings, ...slot }) => ({ ...toSlot(slot), bookings: bookings.map(toBooking) }));
  }

  async bookingsForUser(userId: string): Promise<IntroBookingRecord[]> {
    const rows = await this.prisma.guidanceIntroBooking.findMany({
      where: { userId },
      select: BOOKING_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toBooking);
  }

  async findBooking(id: string): Promise<IntroBookingRecord | null> {
    const row = await this.prisma.guidanceIntroBooking.findUnique({ where: { id }, select: BOOKING_SELECT });
    return row ? toBooking(row) : null;
  }

  async book(input: {
    userId: string;
    slotId: string;
    reason: string;
    dailyCap: number;
    dayFrom: Date;
    dayTo: Date;
    minStart: Date;
  }): Promise<BookResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const candidate = await tx.guidanceIntroSlot.findUnique({ where: { id: input.slotId }, select: { hostId: true, startAt: true, endAt: true } });
        if (!candidate) return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        await lockGuidanceSchedules(tx, [input.userId, candidate.hostId]);
        // الحدّ اليومي: الفحص ثم الإدراج تحت قفل اليوم، فلا يتجاوزه حجزان متزامنان.
        await lock(tx, `guidance-intro-day:${input.dayFrom.toISOString()}`);
        const slot = await tx.$queryRaw<{ startAt: Date; cancelledAt: Date | null }[]>`
          SELECT "startAt", "cancelledAt" FROM guidance_intro_slots WHERE id = ${input.slotId}::uuid FOR UPDATE`;
        const row = slot[0];
        if (!row || row.cancelledAt || row.startAt < input.minStart) {
          return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };
        }
        const taken = await tx.guidanceIntroBooking.count({
          where: { slotId: input.slotId, status: { in: [...TAKING] } },
        });
        if (taken > 0) return { ok: false as const, reason: 'SLOT_TAKEN' as const };
        if (await hasGuidanceBookingOverlap(tx, { userIds: [input.userId, candidate.hostId], startAt: candidate.startAt, endAt: candidate.endAt })) return { ok: false as const, reason: 'SLOT_UNAVAILABLE' as const };

        const today = await tx.guidanceIntroBooking.count({
          where: {
            status: { in: [...TAKING] },
            slot: { startAt: { gte: input.dayFrom, lt: input.dayTo } },
          },
        });
        if (today >= input.dailyCap) return { ok: false as const, reason: 'DAILY_CAP' as const };

        const created = await tx.guidanceIntroBooking.create({
          data: { slotId: input.slotId, userId: input.userId, reason: input.reason },
          select: BOOKING_SELECT,
        });
        return { ok: true as const, booking: toBooking(created) };
      });
    } catch (error) {
      // الفهارس الجزئية: حجز مفتوح ثانٍ للطالب أو جلسة مكتملة سابقة بطلب متزامن.
      if ((error as { code?: string }).code === 'P2002') return { ok: false, reason: 'CONFLICT' };
      throw error;
    }
  }

  async cancelBooking(id: string, status: 'CANCELLED' | 'LATE_CANCELLED'): Promise<BookingWrite> {
    const updated = await this.prisma.guidanceIntroBooking.updateMany({
      where: { id, status: 'BOOKED' },
      data: { status, cancelledAt: new Date() },
    });
    return updated.count === 1 ? 'ok' : 'not_booked';
  }

  async recordOutcome(
    id: string,
    data: { status: 'COMPLETED' | 'NO_SHOW'; outcome: GuidanceIntroOutcome | null; notes: string | null; markedById: string },
  ): Promise<BookingWrite> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.guidanceIntroBooking.updateMany({
        where: { id, status: 'BOOKED' },
        data: {
          status: data.status,
          outcome: data.status === 'COMPLETED' ? data.outcome : null,
          outcomeNotes: data.notes,
          markedById: data.markedById,
          markedAt: new Date(),
        },
      });
      if (updated.count !== 1) return 'not_booked' as const;
      await tx.guidanceAudit.create({
        data: {
          actorId: data.markedById,
          action: `intro.booking.${data.status.toLowerCase()}`,
          entityType: 'intro_booking',
          entityId: id,
          metadata: data.outcome ? { outcome: data.outcome } : undefined,
        },
      });
      return 'ok' as const;
    });
  }

  async latestBriefFor(userId: string) {
    const row = await this.prisma.guidanceAssessmentResult.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { attemptId: true, createdAt: true, brief: true },
    });
    return row ?? null;
  }
}
