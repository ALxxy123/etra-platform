import { ConflictException, Inject, Injectable, Logger, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import { GuidanceAccessService } from '../core/guidance-access.service';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import { parseGuidanceHolidays, guidanceBusinessCalendarSchema, DEFAULT_GUIDANCE_BUSINESS_CALENDAR, type AskGuidanceInquiryInput, type GuidanceBusinessCalendarSnapshot } from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { SettingsService } from '../../settings/settings.service';
import { clockView, inquiryCalendar, packageInquiries, type InquiryClock } from './inquiry-rules';
import {
  GUIDANCE_INQUIRIES_REPOSITORY,
  type GuidanceInquiriesRepository,
  type InquiryRow,
  type InquiryThread,
  type Notices,
} from './inquiries.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ACTIVE: () => new ConflictException('اشتراكك غير نشط — الأسئلة للمرشد أثناء مدة الباقة'),
  EXPIRED: () => new ConflictException('انتهت مدة اشتراكك — أسئلتك السابقة محفوظة للقراءة'),
  NOT_INCLUDED: () => new ConflictException('باقتك لا تشمل أسئلة للمرشد خارج الجلسات'),
  NO_MENTOR: () => new ConflictException('لم يُعيَّن لك مرشد بعد'),
  MILESTONE_REQUIRED: () => new UnprocessableEntityException('اختر المرحلة التي يخصّها سؤالك — باقتك تشمل أسئلة مرتبطة بالمراحل'),
  BAD_MILESTONE: () => new UnprocessableEntityException('يُسأل عن مرحلة مفتوحة في خطتك'),
  TOO_MANY: () => new ConflictException('لديك أسئلة مفتوحة بالحدّ الأقصى — أغلق ما أُجيب منها أو انتظر الردّ'),
  CLOSED: () => new ConflictException('هذا السؤال مغلق — افتح سؤالاً جديداً'),
  NOT_ALLOWED: () => new ConflictException('هذه الخطوة غير متاحة في حالة السؤال الحالية'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? '';

/**
 * أسئلة الطالب لمرشده بمستوى خدمة معلن (§32): المهلة بساعات العمل من باقة الطالب،
 * والعدّاد يتوقف حين يُطلب منه معلومة. لا وعد بإرشاد على مدار الساعة — المهلة والموعد
 * المحسوب يُعرضان للطالب كما هما.
 */
@Injectable()
export class GuidanceInquiriesService {
  private readonly logger = new Logger(GuidanceInquiriesService.name);

  constructor(
    @Inject(GUIDANCE_INQUIRIES_REPOSITORY) private readonly repo: GuidanceInquiriesRepository,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  async holidays(): Promise<ReadonlySet<string>> {
    return new Set(parseGuidanceHolidays(await this.settings.get('guidance.sla.holidays')));
  }

  async calendar(): Promise<GuidanceBusinessCalendarSnapshot> {
    const [raw, holidays] = await Promise.all([this.settings.get('guidance.sla.calendar'), this.holidays()]);
    const parsed = guidanceBusinessCalendarSchema.safeParse(raw);
    return { ...(parsed.success ? parsed.data : DEFAULT_GUIDANCE_BUSINESS_CALENDAR), holidays: [...holidays] };
  }

  /** السؤال كما يُعرض: حالته وعدّاده الآن (إن كان عند المرشد) وزمن أول ردّ. */
  private summary(row: InquiryRow, now: Date, holidays: ReadonlySet<string>) {
    const clock: InquiryClock = row;
    const view = clockView(clock, now, holidays);
    return {
      id: row.id,
      enrollmentId: row.enrollmentId,
      subject: row.subject,
      status: row.status,
      milestoneTitle: row.milestoneTitle,
      trackTitle: row.trackTitle,
      student: row.student,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      sla: {
        hours: Math.round(row.slaMinutes / 60),
        calendar: inquiryCalendar(clock, holidays).calendar,
        remainingMinutes: view?.remainingMinutes ?? null,
        dueAt: view?.dueAt ?? null,
        overdue: view?.overdue ?? false,
        firstResponseMinutes: row.firstResponseMinutes,
        escalated: row.escalatedAt !== null,
        breached: row.breachedAt !== null,
      },
    };
  }

  private thread(t: InquiryThread, audience: 'student' | 'staff', now: Date, holidays: ReadonlySet<string>) {
    const mentorName = t.mentor ? (audience === 'student' ? firstName(t.mentor.fullName) : t.mentor.fullName) : null;
    return {
      ...this.summary(t, now, holidays),
      mentor: mentorName,
      canMessage: t.status !== 'CLOSED' && t.enrollmentStatus === 'ACTIVE' && (!t.endsAt || t.endsAt > now),
      messages: t.messages.map((m) => ({
        id: m.id,
        kind: m.kind,
        body: m.body,
        createdAt: m.createdAt,
        // من الطالب صاحب الاشتراك، وإلا فمن مرشده (الحالي أو السابق).
        from: m.authorId === t.userId ? ('STUDENT' as const) : ('MENTOR' as const),
      })),
    };
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async studentOverview(userId: string, enrollmentId: string) {
    const data = await this.repo.studentOverview(enrollmentId);
    if (!data || data.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    const [holidays, maxOpen] = await Promise.all([this.holidays(), this.settings.get('guidance.inquiries.maxOpen')]);
    const now = new Date();
    const pack = packageInquiries(data.entitlementSnapshot);
    const businessCalendar = await this.calendar();
    const open = data.inquiries.filter((i) => i.status === 'WAITING_MENTOR' || i.status === 'WAITING_STUDENT').length;
    const live = data.status === 'ACTIVE' && !(data.endsAt && data.endsAt <= now);
    return {
      enrollmentId: data.enrollmentId,
      trackTitle: data.trackTitle,
      package: pack,
      businessCalendar,
      milestones: data.milestones,
      inquiries: data.inquiries.map((row) => this.summary(row, now, holidays)),
      canAsk: live && pack.included && data.hasMentor && open < maxOpen && (pack.direct || data.milestones.length > 0),
      openLimit: { open, max: maxOpen },
    };
  }

  async studentThread(userId: string, inquiryId: string) {
    const t = await this.repo.thread(inquiryId);
    if (!t || t.userId !== userId) throw new NotFoundException('السؤال غير موجود');
    return this.thread(t, 'student', new Date(), await this.holidays());
  }

  async ask(userId: string, enrollmentId: string, question: AskGuidanceInquiryInput) {
    const [maxOpen, businessCalendar] = await Promise.all([this.settings.get('guidance.inquiries.maxOpen'), this.calendar()]);
    const result = await this.repo.ask({ userId, enrollmentId, question, maxOpen, businessCalendar, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { inquiryId: result.inquiryId };
  }

  async studentMessage(userId: string, inquiryId: string, body: string) {
    const result = await this.repo.studentMessage({ userId, inquiryId, body, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }

  async close(userId: string, inquiryId: string) {
    const result = await this.repo.close({ userId, inquiryId, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }

  // ─────────────────────────────── المرشد والأدمن ───────────────────────────────

  async mentorList(mentorUserId: string) {
    const [allRows, holidays] = await Promise.all([this.repo.mentorList(mentorUserId), this.holidays()]);
    const rows = this.access ? await this.access.filterEnrollmentRows({ id: mentorUserId, role: 'MENTOR' }, allRows) : allRows;
    const now = new Date();
    const list = rows.map((row) => this.summary(row, now, holidays));
    // ما عند المرشد أولاً بأقرب موعد، ثم الباقي بأحدث نشاط.
    const waiting = list.filter((i) => i.status === 'WAITING_MENTOR').sort((a, b) => (a.sla.remainingMinutes ?? 0) - (b.sla.remainingMinutes ?? 0));
    return [...waiting, ...list.filter((i) => i.status !== 'WAITING_MENTOR')];
  }

  async staffThread(user: AuthUser, inquiryId: string) {
    const t = await this.repo.thread(inquiryId);
    const allowed = t && (user.role === ROLES.ADMIN || t.mentorUserId === user.id);
    if (!t || !allowed) throw new NotFoundException('السؤال غير موجود');
    return this.thread(t, 'staff', new Date(), await this.holidays());
  }

  async mentorMessage(mentorUserId: string, inquiryId: string, kind: 'REPLY' | 'INFO_REQUEST', body: string) {
    const result = await this.repo.mentorMessage({ mentorUserId, inquiryId, kind, body, now: new Date(), holidays: await this.holidays() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }

  async adminList() {
    const [rows, holidays] = await Promise.all([this.repo.adminList(), this.holidays()]);
    const now = new Date();
    return rows.map((row) => ({ ...this.summary(row, now, holidays), mentor: row.mentor?.fullName ?? null }));
  }
}
