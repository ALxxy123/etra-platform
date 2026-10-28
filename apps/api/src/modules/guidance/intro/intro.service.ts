import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  GUIDANCE_INTRO_DURATION_MINUTES,
  type BookGuidanceIntroInput,
  type CreateGuidanceIntroSlotsInput,
  type RecordGuidanceIntroOutcomeInput,
} from '@etra/validators';
import { ROLES, type Role } from '@etra/constants';
import { NotificationsService } from '../../notifications/notifications.service';
import { SettingsService } from '../../settings/settings.service';
import { GuidanceAccessService } from '../core/guidance-access.service';
import {
  GUIDANCE_INTRO_REPOSITORY,
  type GuidanceIntroRepository,
  type IntroBookingRecord,
  type IntroSlotRecord,
} from './intro.repository';
import {
  canRecordOutcome,
  classifyCancellation,
  introEligibility,
  riyadhDayKey,
  riyadhDayRange,
  type IntroEligibility,
  type IntroRuleSettings,
} from './intro-rules';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** نافذة المواعيد المعروضة للطالب. */
const BOOKING_WINDOW_DAYS = 21;

/** نطاق الجلسة كما يُعرض ويُرسل — لا مراجعة تقنية ولا وعد (§2.4). */
export const INTRO_SCOPE_NOTE =
  'جلسة تعريفية مجانية مدتها ١٥ دقيقة لمناقشة هدفك وتقريرك المجاني والباقات. لا تشمل مراجعة تقنية ولا بناء خطة، ولا تتضمّن وعداً بقبول أو وظيفة.';

type Actor = { id: string; role: Role };

/** سبب عدم الأهلية بالعربية — يصل الطالب كما هو. */
export function ineligibleMessage(eligibility: Exclude<IntroEligibility, { ok: true }>): string {
  if (eligibility.reason === 'COOLDOWN') {
    return `لا يمكن حجز جلسة مجانية قبل ${riyadhDayKey(eligibility.until)} بعد غياب أو إلغاء متأخر`;
  }
  if (eligibility.reason === 'TOO_MANY_BOOKINGS') {
    return 'بلغت حدّ حجوزات الجلسة التعريفية خلال ٣٠ يوماً — تواصل مع الدعم إن احتجت موعداً';
  }
  return eligibility.reason === 'ALREADY_COMPLETED'
    ? 'استفدت من جلستك التعريفية المجانية — الجلسات التالية ضمن الباقات'
    : 'لديك جلسة تعريفية محجوزة بالفعل';
}

/**
 * الجلسة التعريفية المجانية (§06، §2.4 من الخطة).
 *
 * - للطالب: المواعيد المتاحة، حجزه وإلغاؤه — وحجز غيره «غير موجود» (404).
 * - للمضيف (مرشد): مواعيده وحجوزاتها وتقرير الطالب ونتيجة الجلسة. الأدمن للجميع.
 * - رابط الاجتماع لا يصل إلا الحاجز والمضيف.
 */
@Injectable()
export class GuidanceIntroService {
  constructor(
    @Inject(GUIDANCE_INTRO_REPOSITORY)
    private readonly repo: GuidanceIntroRepository,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly access: GuidanceAccessService,
  ) {}

  private async rules(): Promise<IntroRuleSettings & { dailyCap: number }> {
    const [cancelHours, cooldownDays, minLeadHours, dailyCap] = await Promise.all([
      this.settings.get('guidance.intro.cancelHours'),
      this.settings.get('guidance.intro.noShowCooldownDays'),
      this.settings.get('guidance.intro.minLeadHours'),
      this.settings.get('guidance.intro.dailyCap'),
    ]);
    return { cancelHours, cooldownDays, minLeadHours, dailyCap };
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  /** المواعيد المتاحة وأهلية الطالب ونصّ النطاق — ما تحتاجه صفحة الحجز كله. */
  async overview(userId: string, now = new Date()) {
    const hosts = await this.access.introHostIds({ id: userId, role: 'STUDENT' });
    const rules = await this.rules();
    const bookings = await this.repo.bookingsForUser(userId);
    const eligibility = introEligibility(
      bookings.map((b) => ({ status: b.status, slotStartAt: b.slot.startAt, cancelledAt: b.cancelledAt, createdAt: b.createdAt })),
      now,
      rules,
    );
    const slots =
      eligibility.ok
        ? await this.repo.listOpenSlots(new Date(now.getTime() + rules.minLeadHours * HOUR), new Date(now.getTime() + BOOKING_WINDOW_DAYS * DAY))
        : [];
    return {
      scope: INTRO_SCOPE_NOTE,
      durationMinutes: GUIDANCE_INTRO_DURATION_MINUTES,
      cancelHours: rules.cancelHours,
      cooldownDays: rules.cooldownDays,
      eligibility,
      slots: slots.filter(slot => hosts.includes(slot.hostId)).map((s) => this.publicSlot(s)),
      bookings: bookings.filter(booking => hosts.includes(booking.slot.hostId)).map((b) => this.studentBooking(b, now, rules)),
    };
  }

  async book(userId: string, input: BookGuidanceIntroInput, now = new Date()) {
    const rules = await this.rules();
    const history = await this.repo.bookingsForUser(userId);
    const eligibility = introEligibility(
      history.map((b) => ({ status: b.status, slotStartAt: b.slot.startAt, cancelledAt: b.cancelledAt, createdAt: b.createdAt })),
      now,
      rules,
    );
    if (!eligibility.ok) throw new ConflictException(ineligibleMessage(eligibility));

    const slot = await this.repo.findSlot(input.slotId);
    if (!slot) throw new NotFoundException('الموعد غير موجود');
    const hosts = await this.access.introHostIds({ id: userId, role: 'STUDENT' });
    if (!hosts.includes(slot.hostId)) throw new NotFoundException('الموعد غير موجود');
    const { from, to } = riyadhDayRange(riyadhDayKey(slot.startAt));
    const result = await this.repo.book({
      userId,
      slotId: input.slotId,
      reason: input.reason,
      dailyCap: rules.dailyCap,
      dayFrom: from,
      dayTo: to,
      minStart: new Date(now.getTime() + rules.minLeadHours * HOUR),
    });
    if (!result.ok) {
      throw new ConflictException(
        result.reason === 'SLOT_TAKEN'
          ? 'حُجز هذا الموعد للتو — اختر موعداً آخر'
          : result.reason === 'DAILY_CAP'
            ? 'اكتملت جلسات هذا اليوم — اختر يوماً آخر'
            : result.reason === 'SLOT_UNAVAILABLE'
              ? 'الموعد لم يعد متاحاً للحجز'
              : 'لديك حجز آخر — أعد تحميل الصفحة',
      );
    }

    await this.notifications.create({
      userId,
      type: 'SYSTEM',
      title: 'حُجزت جلستك التعريفية المجانية',
      message: `جلسة ١٥ دقيقة مع ${result.booking.slot.hostName}. ${INTRO_SCOPE_NOTE}`,
      data: { kind: 'guidance-intro', bookingId: result.booking.id },
      dedupeKey: `guidance-intro:${result.booking.id}:booked`,
    });
    return this.studentBooking(result.booking, now, rules);
  }

  async cancel(userId: string, bookingId: string, now = new Date()) {
    const booking = await this.repo.findBooking(bookingId);
    if (!booking || booking.userId !== userId) throw new NotFoundException('الحجز غير موجود');
    if (booking.status !== 'BOOKED') throw new ConflictException('الحجز ليس مفتوحاً');
    if (booking.slot.startAt <= now) throw new ConflictException('بدأ الموعد — لا يمكن إلغاؤه الآن');
    const rules = await this.rules();
    const status = classifyCancellation(booking.slot.startAt, now, rules);
    if ((await this.repo.cancelBooking(bookingId, status)) !== 'ok') {
      throw new ConflictException('تغيّرت حالة الحجز — أعد التحميل');
    }
    return { status, late: status === 'LATE_CANCELLED', cooldownDays: rules.cooldownDays };
  }

  // ─────────────────────────────── المضيف ───────────────────────────────

  async createSlots(actor: Actor, input: CreateGuidanceIntroSlotsInput, now = new Date()) {
    const hostId = actor.role === ROLES.ADMIN && input.hostId ? input.hostId : actor.id;
    if (actor.role !== ROLES.ADMIN && input.hostId && input.hostId !== actor.id) {
      throw new ForbiddenException('يفتح المرشد مواعيده لنفسه');
    }
    const starts = [...new Set(input.startsAt)].map((s) => new Date(s));
    if (starts.some((s) => s <= now)) throw new UnprocessableEntityException('لا تُفتح مواعيد في الماضي');
    const { created, conflicts } = await this.repo.createSlots(
      hostId,
      actor.id,
      starts,
      input.meetingUrl,
      GUIDANCE_INTRO_DURATION_MINUTES,
    );
    if (conflicts.length > 0) {
      throw new ConflictException({ message: 'بعض المواعيد تتداخل مع مواعيد قائمة', conflicts });
    }
    return created;
  }

  async staffSlots(actor: Actor, now = new Date()) {
    const from = new Date(now.getTime() - 14 * DAY);
    const to = new Date(now.getTime() + 60 * DAY);
    const slots = await this.repo.listStaffSlots(actor.role === ROLES.ADMIN ? null : actor.id, from, to);
    return slots.map(({ bookings, ...slot }) => ({
      ...slot,
      bookings: bookings.map((b) => this.staffBooking(b)),
    }));
  }

  async cancelSlot(actor: Actor, slotId: string, reason: string) {
    const slot = await this.repo.findSlot(slotId);
    if (!slot || !this.canHost(actor, slot)) throw new NotFoundException('الموعد غير موجود');
    if ((await this.repo.cancelSlot(slotId, actor.id, reason)) !== 'ok') {
      throw new ConflictException('الموعد ملغى بالفعل');
    }
  }

  async staffBookingDetail(actor: Actor, bookingId: string) {
    const booking = await this.repo.findBooking(bookingId);
    if (!booking || !this.canHost(actor, booking.slot)) throw new NotFoundException('الحجز غير موجود');
    const brief = await this.repo.latestBriefFor(booking.userId);
    return { ...this.staffBooking(booking), scope: INTRO_SCOPE_NOTE, brief };
  }

  async recordOutcome(actor: Actor, bookingId: string, input: RecordGuidanceIntroOutcomeInput, now = new Date()) {
    const booking = await this.repo.findBooking(bookingId);
    if (!booking || !this.canHost(actor, booking.slot)) throw new NotFoundException('الحجز غير موجود');
    if (booking.status !== 'BOOKED') throw new ConflictException('سُجّلت نتيجة هذا الحجز أو أُلغي');
    if (!canRecordOutcome(booking.slot.startAt, now)) {
      throw new ConflictException('تُسجَّل النتيجة بعد بدء الموعد');
    }
    const written = await this.repo.recordOutcome(bookingId, {
      status: input.status,
      outcome: input.outcome ?? null,
      notes: input.notes?.trim() || null,
      markedById: actor.id,
    });
    if (written !== 'ok') throw new ConflictException('تغيّرت حالة الحجز — أعد التحميل');
    return this.staffBookingDetail(actor, bookingId);
  }

  // ─────────────────────────────── العرض ───────────────────────────────

  private canHost(actor: Actor, slot: IntroSlotRecord) {
    return actor.role === ROLES.ADMIN || slot.hostId === actor.id;
  }

  /** الموعد كما يراه الطالب قبل الحجز: بلا رابط الاجتماع، وباسم المضيف الأول. */
  private publicSlot(slot: IntroSlotRecord) {
    return {
      id: slot.id,
      startAt: slot.startAt,
      endAt: slot.endAt,
      hostName: slot.hostName.split(/\s+/)[0] ?? slot.hostName,
    };
  }

  private studentBooking(booking: IntroBookingRecord, now: Date, rules: IntroRuleSettings) {
    const open = booking.status === 'BOOKED';
    return {
      id: booking.id,
      status: booking.status,
      reason: booking.reason,
      createdAt: booking.createdAt,
      slot: {
        ...this.publicSlot(booking.slot),
        // الرابط للحجز المفتوح وحده — لا يبقى صالحاً في يد من ألغى.
        meetingUrl: open ? booking.slot.meetingUrl : null,
      },
      freeCancellation: open && classifyCancellation(booking.slot.startAt, now, rules) === 'CANCELLED',
    };
  }

  private staffBooking(booking: IntroBookingRecord) {
    return {
      id: booking.id,
      status: booking.status,
      reason: booking.reason,
      outcome: booking.outcome,
      outcomeNotes: booking.outcomeNotes,
      cancelledAt: booking.cancelledAt,
      markedAt: booking.markedAt,
      createdAt: booking.createdAt,
      slot: booking.slot,
      student: booking.student,
    };
  }
}
