import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationsService } from '../../notifications/notifications.service';
import type { SettingsService } from '../../settings/settings.service';
import type {
  BookResult,
  GuidanceIntroRepository,
  IntroBookingRecord,
  IntroSlotRecord,
} from './intro.repository';
import { GuidanceIntroService } from './intro.service';

const NOW = new Date('2026-10-05T09:00:00.000Z');
const h = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

const STUDENT = { id: 's1', fullName: 'طالب', email: 's1@t.test' };
const OTHER_STUDENT = 's2';
const MENTOR = { id: 'm1', role: 'MENTOR' as const };
const OTHER_MENTOR = { id: 'm2', role: 'MENTOR' as const };
const ADMIN = { id: 'a1', role: 'ADMIN' as const };

class FakeRepo implements GuidanceIntroRepository {
  slots = new Map<string, IntroSlotRecord>();
  bookings = new Map<string, IntroBookingRecord>();
  private seq = 0;

  addSlot(startAt: Date, hostId = MENTOR.id): IntroSlotRecord {
    const id = `slot-${++this.seq}`;
    const slot = { id, hostId, hostName: 'أحمد المرشد', startAt, endAt: new Date(startAt.getTime() + 900_000), meetingUrl: 'https://meet.test/secret', cancelledAt: null };
    this.slots.set(id, slot);
    return slot;
  }

  addBooking(slot: IntroSlotRecord, status: IntroBookingRecord['status'], userId = STUDENT.id, cancelledAt: Date | null = null) {
    const id = `b-${++this.seq}`;
    const booking: IntroBookingRecord = {
      id, slotId: slot.id, userId, status, reason: 'أريد فهم الباقات', outcome: null, outcomeNotes: null,
      cancelledAt, markedAt: null, createdAt: NOW, slot, student: { ...STUDENT, id: userId },
    };
    this.bookings.set(id, booking);
    return booking;
  }

  async listOpenSlots(from: Date, to: Date) {
    const taken = new Set([...this.bookings.values()].filter((b) => ['BOOKED', 'COMPLETED', 'NO_SHOW'].includes(b.status)).map((b) => b.slotId));
    return [...this.slots.values()].filter((s) => !s.cancelledAt && s.startAt >= from && s.startAt < to && !taken.has(s.id));
  }
  async findSlot(id: string) { return this.slots.get(id) ?? null; }
  async createSlots(hostId: string, _createdById: string, starts: Date[]) {
    return { created: starts.map((s) => this.addSlot(s, hostId)), conflicts: [] };
  }
  async cancelSlot(id: string) {
    const slot = this.slots.get(id)!;
    if (slot.cancelledAt) return 'already_cancelled' as const;
    slot.cancelledAt = NOW;
    for (const b of this.bookings.values()) if (b.slotId === id && b.status === 'BOOKED') b.status = 'CANCELLED_BY_STAFF';
    return 'ok' as const;
  }
  async listStaffSlots(hostId: string | null) {
    return [...this.slots.values()]
      .filter((s) => !hostId || s.hostId === hostId)
      .map((s) => ({ ...s, bookings: [...this.bookings.values()].filter((b) => b.slotId === s.id) }));
  }
  async bookingsForUser(userId: string) { return [...this.bookings.values()].filter((b) => b.userId === userId); }
  async findBooking(id: string) { return this.bookings.get(id) ?? null; }
  bookResult: BookResult | null = null;
  async book(input: { userId: string; slotId: string; reason: string }): Promise<BookResult> {
    if (this.bookResult) return this.bookResult;
    const booking = this.addBooking(this.slots.get(input.slotId)!, 'BOOKED', input.userId);
    return { ok: true, booking };
  }
  async cancelBooking(id: string, status: 'CANCELLED' | 'LATE_CANCELLED') {
    const b = this.bookings.get(id)!;
    if (b.status !== 'BOOKED') return 'not_booked' as const;
    Object.assign(b, { status, cancelledAt: NOW });
    return 'ok' as const;
  }
  async recordOutcome(id: string, data: { status: 'COMPLETED' | 'NO_SHOW'; outcome: IntroBookingRecord['outcome'] }) {
    const b = this.bookings.get(id)!;
    if (b.status !== 'BOOKED') return 'not_booked' as const;
    Object.assign(b, { status: data.status, outcome: data.outcome, markedAt: NOW });
    return 'ok' as const;
  }
  async latestBriefFor() { return { attemptId: 'att', createdAt: NOW, brief: { track: { title: 'Backend' } } }; }
}

const SETTINGS: Record<string, number> = {
  'guidance.intro.cancelHours': 24,
  'guidance.intro.noShowCooldownDays': 30,
  'guidance.intro.minLeadHours': 3,
  'guidance.intro.dailyCap': 20,
};

describe('GuidanceIntroService', () => {
  let repo: FakeRepo;
  let notify: ReturnType<typeof vi.fn>;
  let service: GuidanceIntroService;
  let introHosts: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    repo = new FakeRepo();
    notify = vi.fn().mockResolvedValue({});
    introHosts = vi.fn().mockResolvedValue([MENTOR.id, OTHER_MENTOR.id, ADMIN.id]);
    service = new GuidanceIntroService(
      repo,
      { get: async (key: string) => SETTINGS[key] } as unknown as SettingsService,
      { create: notify } as unknown as NotificationsService,
      { introHostIds: introHosts } as unknown as import('../core/guidance-access.service').GuidanceAccessService,
    );
  });

  describe('الطالب', () => {
    it('does not list or book an introductory host outside the learner accessible tracks', async () => {
      introHosts.mockResolvedValue([MENTOR.id]);
      const foreign = repo.addSlot(h(30), OTHER_MENTOR.id);
      expect((await service.overview(STUDENT.id, NOW)).slots).toEqual([]);
      await expect(service.book(STUDENT.id, { slotId: foreign.id, reason: 'اختبار حجز مسار غير ممنوح' }, NOW)).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.bookings.size).toBe(0);
    });
    it('المواعيد المتاحة بلا رابط الاجتماع وباسم المضيف الأول، ومع نصّ النطاق', async () => {
      repo.addSlot(h(30));
      const view = await service.overview(STUDENT.id, NOW);
      expect(view.slots).toHaveLength(1);
      expect(JSON.stringify(view.slots)).not.toContain('meet.test');
      expect(view.slots[0]!.hostName).toBe('أحمد');
      expect(view.scope).toMatch(/لا تشمل مراجعة تقنية/);
    });

    it('الحجز يُرسل إشعاراً للطالب وحده ويكشف له الرابط', async () => {
      const slot = repo.addSlot(h(30));
      const booking = await service.book(STUDENT.id, { slotId: slot.id, reason: 'أريد فهم الباقات المناسبة' }, NOW);
      expect(booking.slot.meetingUrl).toBe('https://meet.test/secret');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify.mock.calls[0]![0]).toMatchObject({ userId: STUDENT.id });
    });

    it('جلسة مكتملة سابقة ⇒ 409 ولا حجز', async () => {
      repo.addBooking(repo.addSlot(h(-500)), 'COMPLETED');
      const slot = repo.addSlot(h(30));
      await expect(service.book(STUDENT.id, { slotId: slot.id, reason: 'أريد جلسة ثانية' }, NOW)).rejects.toBeInstanceOf(ConflictException);
      expect((await service.overview(STUDENT.id, NOW)).slots).toEqual([]);
    });

    it('غياب قبل ١٠ أيام ⇒ 409 برسالة التاريخ', async () => {
      repo.addBooking(repo.addSlot(h(-240)), 'NO_SHOW');
      const slot = repo.addSlot(h(30));
      await expect(service.book(STUDENT.id, { slotId: slot.id, reason: 'أريد جلسة أخرى' }, NOW)).rejects.toThrow(/لا يمكن حجز جلسة مجانية قبل/);
    });

    it('نتائج المستودع المتعارضة تصل رسائل مفهومة', async () => {
      const slot = repo.addSlot(h(30));
      repo.bookResult = { ok: false, reason: 'DAILY_CAP' };
      await expect(service.book(STUDENT.id, { slotId: slot.id, reason: 'أريد فهم الباقات' }, NOW)).rejects.toThrow(/اكتملت جلسات هذا اليوم/);
      repo.bookResult = { ok: false, reason: 'SLOT_TAKEN' };
      await expect(service.book(STUDENT.id, { slotId: slot.id, reason: 'أريد فهم الباقات' }, NOW)).rejects.toThrow(/حُجز هذا الموعد للتو/);
    });

    it('الإلغاء قبل ٢٤ ساعة في وقته، وبعدها متأخر', async () => {
      const early = repo.addBooking(repo.addSlot(h(48)), 'BOOKED');
      expect(await service.cancel(STUDENT.id, early.id, NOW)).toMatchObject({ status: 'CANCELLED', late: false });
      const late = repo.addBooking(repo.addSlot(h(5)), 'BOOKED');
      expect(await service.cancel(STUDENT.id, late.id, NOW)).toMatchObject({ status: 'LATE_CANCELLED', late: true });
    });

    it('حجز طالب آخر ⇒ 404 لا 403', async () => {
      const booking = repo.addBooking(repo.addSlot(h(48)), 'BOOKED', OTHER_STUDENT);
      await expect(service.cancel(STUDENT.id, booking.id, NOW)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('الرابط لا يبقى في يد من ألغى', async () => {
      const booking = repo.addBooking(repo.addSlot(h(48)), 'CANCELLED', STUDENT.id, NOW);
      const view = await service.overview(STUDENT.id, NOW);
      expect(view.bookings.find((b) => b.id === booking.id)!.slot.meetingUrl).toBeNull();
    });
  });

  describe('المضيف', () => {
    it('المرشد يفتح مواعيده لنفسه فقط، والأدمن لأي مرشد', async () => {
      await expect(
        service.createSlots(MENTOR, { hostId: OTHER_MENTOR.id, startsAt: [h(30).toISOString()], meetingUrl: 'https://meet.test/x' }, NOW),
      ).rejects.toBeInstanceOf(ForbiddenException);
      const [slot] = await service.createSlots(ADMIN, { hostId: MENTOR.id, startsAt: [h(30).toISOString()], meetingUrl: 'https://meet.test/x' }, NOW);
      expect(slot!.hostId).toBe(MENTOR.id);
    });

    it('لا مواعيد في الماضي', async () => {
      await expect(
        service.createSlots(MENTOR, { startsAt: [h(-1).toISOString()], meetingUrl: 'https://meet.test/x' }, NOW),
      ).rejects.toThrow(/في الماضي/);
    });

    it('مرشد آخر لا يرى الحجز ولا يسجّل نتيجته ⇒ 404', async () => {
      const booking = repo.addBooking(repo.addSlot(h(-1)), 'BOOKED');
      await expect(service.staffBookingDetail(OTHER_MENTOR, booking.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.recordOutcome(OTHER_MENTOR, booking.id, { status: 'NO_SHOW' }, NOW)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('المضيف يرى تقرير الطالب المجاني ونصّ النطاق', async () => {
      const booking = repo.addBooking(repo.addSlot(h(10)), 'BOOKED');
      const detail = await service.staffBookingDetail(MENTOR, booking.id);
      expect(detail.brief).toMatchObject({ attemptId: 'att' });
      expect(detail.scope).toMatch(/١٥ دقيقة/);
    });

    it('لا نتيجة قبل بدء الموعد، ولا نتيجة ثانية', async () => {
      const future = repo.addBooking(repo.addSlot(h(2)), 'BOOKED');
      await expect(service.recordOutcome(MENTOR, future.id, { status: 'COMPLETED', outcome: 'INTERESTED' }, NOW)).rejects.toThrow(/بعد بدء الموعد/);
      const past = repo.addBooking(repo.addSlot(h(-1)), 'BOOKED');
      await service.recordOutcome(MENTOR, past.id, { status: 'COMPLETED', outcome: 'INTERESTED' }, NOW);
      expect(repo.bookings.get(past.id)!.status).toBe('COMPLETED');
      await expect(service.recordOutcome(MENTOR, past.id, { status: 'NO_SHOW' }, NOW)).rejects.toBeInstanceOf(ConflictException);
    });

    it('المرشد يرى مواعيده وحده، والأدمن الكل', async () => {
      repo.addSlot(h(10), MENTOR.id);
      repo.addSlot(h(11), OTHER_MENTOR.id);
      expect(await service.staffSlots(MENTOR, NOW)).toHaveLength(1);
      expect(await service.staffSlots(ADMIN, NOW)).toHaveLength(2);
    });
  });
});
