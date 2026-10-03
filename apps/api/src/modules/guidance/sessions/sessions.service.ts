import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuthUser } from '@etra/types';
import {
  GUIDANCE_SESSION_PURPOSE_LABELS,
  type BookGuidanceSessionInput,
  type CreateGuidanceMentorSlotsInput,
  type GuidanceSessionStatus,
  type RecordGuidanceSessionOutcomeInput,
} from '@etra/validators';
import { ROLES } from '@etra/constants';
import { NotificationsService } from '../../notifications/notifications.service';
import { SettingsService } from '../../settings/settings.service';
import { BOOKABLE_ENROLLMENT_STATUSES, overlapsWithin, purposeFor } from './session-rules';
import { GUIDANCE_SESSIONS_REPOSITORY, type GuidanceSessionsRepository, type Notices } from './sessions.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('الجلسة أو الموعد غير موجود'),
  NOT_ACTIVE: () => new ConflictException('اشتراكك لا يسمح بحجز جلسات الآن'),
  NO_MENTOR: () => new ConflictException('لم يُعيَّن لك مرشد بعد — نُبلغك فور تعيينه'),
  SLOT_UNAVAILABLE: () => new ConflictException('الموعد غير متاح للحجز — اختر موعداً آخر'),
  SLOT_TAKEN: () => new ConflictException('حُجز هذا الموعد للتو — اختر موعداً آخر'),
  TOO_LONG: () => new ConflictException('مدة هذا الموعد أطول مما تشمله باقتك'),
  AFTER_END: () => new ConflictException('هذا الموعد بعد نهاية مدة باقتك — اختر موعداً قبلها'),
  OPEN_BOOKING: () => new ConflictException('لديك جلسة محجوزة — أكملها أو ألغِها قبل حجز غيرها'),
  CONFLICT: () => new ConflictException('تزامن طلبك مع حجز آخر — حدّث الصفحة وأعد المحاولة'),
  NOT_BOOKED: () => new ConflictException('الجلسة لم تعد محجوزة'),
  TOO_LATE: () => new ConflictException('فات وقت إعادة الجدولة المجانية — يمكنك الإلغاء'),
  TOO_EARLY: () => new ConflictException('لم يحن وقت تسجيل هذه النتيجة بعد'),
  PAST: () => new ConflictException('لا يُلغى موعد بدأ أو مضى'),
  CANCELLED: () => new ConflictException('الموعد ملغى مسبقاً'),
  OVERLAP: () => new ConflictException('يتداخل أحد المواعيد مع موعد قائم لك (جلسة أو جلسة تعريفية)'),
};

const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

/**
 * جلسات الباقة (§30–§31): المرشد يفتح مواعيده، والطالب المعيَّن له يحجز من
 * رصيد باقته، والمرشد يسجّل النتيجة بعد الموعد، والأدمن يسجّل غياب المرشد.
 * كل تغيير في الرصيد يقع في معاملة الجلسة نفسها (المستودع والدفتر).
 */
@Injectable()
export class GuidanceSessionsService {
  private readonly logger = new Logger(GuidanceSessionsService.name);

  constructor(
    @Inject(GUIDANCE_SESSIONS_REPOSITORY) private readonly repo: GuidanceSessionsRepository,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async rules() {
    const [cancelHours, minLeadHours, graceMinutes] = await Promise.all([
      this.settings.get('guidance.sessions.cancelHours'),
      this.settings.get('guidance.sessions.minLeadHours'),
      this.settings.get('guidance.sessions.noShowGraceMinutes'),
    ]);
    return { cancelHours, minLeadHours, graceMinutes };
  }

  /** الصفوف كُتبت في المعاملة؛ هنا البثّ اللحظي وحده — فشله لا يُفشل العملية. */
  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  private async ownMentor(user: AuthUser) {
    const mentor = await this.repo.mentorByUser(user.id);
    if (!mentor) throw new ForbiddenException('حسابك غير منضمّ لمرشدي الإرشاد بعد');
    return mentor;
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async studentView(userId: string, enrollmentId: string) {
    const ctx = await this.repo.studentContext(userId, enrollmentId);
    if (!ctx) throw new NotFoundException('الاشتراك غير موجود');
    const rules = await this.rules();
    const open = ctx.sessions.find((s) => s.status === 'BOOKED') ?? null;
    // بانتظار التعيين يُقال صراحة «لا مرشد بعد»، لا «اشتراكك لا يسمح».
    const blocked = ctx.status === 'PENDING_MATCH' || (!ctx.mentor && ctx.status === 'DIAGNOSIS')
      ? 'NO_MENTOR'
      : !(BOOKABLE_ENROLLMENT_STATUSES as readonly string[]).includes(ctx.status)
        ? 'NOT_ACTIVE'
        : !ctx.mentor
          ? 'NO_MENTOR'
          : open
          ? 'OPEN_BOOKING'
          : (ctx.balance?.available ?? 0) < 1
            ? 'NO_CREDIT'
            : null;
    const from = new Date(Date.now() + rules.minLeadHours * 3_600_000);
    // مواعيد إعادة الجدولة تُعرض أيضاً لصاحب حجز مفتوح.
    const slots = ctx.mentor && (blocked === null || blocked === 'OPEN_BOOKING')
      ? await this.repo.openSlots(ctx.mentor.id, ctx.minutesLimit, from)
      : [];
    const nextPurpose = purposeFor(ctx.status, ctx.diagnosisDone);
    return {
      ...ctx,
      blocked,
      slots,
      nextPurpose,
      nextPurposeLabel: GUIDANCE_SESSION_PURPOSE_LABELS[nextPurpose],
      cancelHours: rules.cancelHours,
      minLeadHours: rules.minLeadHours,
    };
  }

  async book(userId: string, enrollmentId: string, input: BookGuidanceSessionInput) {
    const { minLeadHours } = await this.rules();
    const result = await this.repo.book({ userId, enrollmentId, ...input, minLeadHours, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { sessionId: result.sessionId };
  }

  async cancel(userId: string, sessionId: string) {
    const { cancelHours } = await this.rules();
    const result = await this.repo.cancelByStudent({ userId, sessionId, cancelHours, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { late: result.late };
  }

  async reschedule(userId: string, sessionId: string, slotId: string) {
    const { cancelHours, minLeadHours } = await this.rules();
    const result = await this.repo.reschedule({ userId, sessionId, slotId, cancelHours, minLeadHours, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }

  // ─────────────────────────────── المرشد ───────────────────────────────

  async mentorSlots(user: AuthUser) {
    const mentor = await this.ownMentor(user);
    const { graceMinutes } = await this.rules();
    // أسبوعان للخلف: ما ينتظر تسجيل نتيجته يبقى ظاهراً.
    const slots = await this.repo.mentorSlots(mentor.id, new Date(Date.now() - 14 * 86_400_000));
    return { slots, graceMinutes, canOpenSlots: mentor.status === 'ACTIVE' || mentor.status === 'PAUSED' };
  }

  async createSlots(user: AuthUser, input: CreateGuidanceMentorSlotsInput) {
    const mentor = await this.ownMentor(user);
    if (mentor.status === 'RETIRED') throw new ForbiddenException('ملفك في الإرشاد متوقف');
    const starts = input.startsAt.map((s) => new Date(s));
    if (starts.some((d) => d.getTime() <= Date.now())) {
      throw new BadRequestException('كل المواعيد يجب أن تكون في المستقبل');
    }
    if (new Set(starts.map((d) => d.getTime())).size !== starts.length || overlapsWithin(starts, input.minutes)) {
      throw new BadRequestException('المواعيد المدخلة تتداخل فيما بينها');
    }
    const result = await this.repo.createSlots({
      mentorId: mentor.id,
      mentorUserId: user.id,
      starts,
      minutes: input.minutes,
      meetingUrl: input.meetingUrl,
      actorId: user.id,
    });
    if (!result.ok) return refuse(result.reason);
    return { created: result.count };
  }

  async cancelSlot(user: AuthUser, slotId: string, reason: string) {
    const mentorId = user.role === ROLES.ADMIN ? null : (await this.ownMentor(user)).id;
    const result = await this.repo.cancelSlot({ slotId, mentorId, reason, actorId: user.id, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
  }

  async sessionDetail(user: AuthUser, sessionId: string) {
    const detail = await this.repo.sessionForMentor(user.role === ROLES.ADMIN ? null : user.id, sessionId);
    if (!detail) throw new NotFoundException('الجلسة غير موجودة');
    const { graceMinutes } = await this.rules();
    return { ...detail, graceMinutes };
  }

  async recordOutcome(mentorUserId: string, sessionId: string, outcome: RecordGuidanceSessionOutcomeInput) {
    const { graceMinutes } = await this.rules();
    const result = await this.repo.recordOutcome({ mentorUserId, sessionId, outcome, graceMinutes, now: new Date() });
    if (!result.ok) {
      if (result.reason === 'TOO_EARLY') {
        throw new UnprocessableEntityException(
          outcome.outcome === 'STUDENT_NO_SHOW'
            ? `يُسجَّل غياب الطالب بعد ${graceMinutes.toLocaleString('ar-SA')} دقائق من بدء الموعد`
            : 'تُسجَّل النتيجة بعد بدء الموعد',
        );
      }
      return refuse(result.reason);
    }
    await this.broadcast(result.notices);
    return { ok: true };
  }

  // ─────────────────────────────── الأدمن ───────────────────────────────

  adminSessions(status?: GuidanceSessionStatus) {
    return this.repo.adminSessions(status);
  }

  async mentorNoShow(actorId: string, sessionId: string, reason: string) {
    const { graceMinutes } = await this.rules();
    const result = await this.repo.mentorNoShow({ sessionId, reason, actorId, graceMinutes, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }
}
