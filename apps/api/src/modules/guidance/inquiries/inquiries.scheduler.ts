import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from '../../notifications/notifications.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { GUIDANCE_INQUIRIES_REPOSITORY, type GuidanceInquiriesRepository } from './inquiries.repository';
import { GuidanceInquiriesService } from './inquiries.service';

/**
 * تصعيد الأسئلة قبل تجاوز مهلتها (§32): حين يبقى ربع المهلة يُذكَّر المرشد ويُبلَّغ المشرف،
 * وحين تُتجاوز يُسجَّل التجاوز ويُبلَّغ المشرف ليتدخّل (أو يعيّن مرشداً بديلاً).
 *
 * تُعاد بأمان: القرار يُعاد حسابه تحت قفل السؤال، ومفاتيح الإشعارات مربوطة بدورة السؤال.
 */
@Injectable()
export class GuidanceInquiryScheduler {
  private readonly logger = new Logger(GuidanceInquiryScheduler.name);
  private running = false;

  constructor(
    @Inject(GUIDANCE_INQUIRIES_REPOSITORY) private readonly repo: GuidanceInquiriesRepository,
    private readonly inquiries: GuidanceInquiriesService,
    private readonly notifications: NotificationsService,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  @Cron('0 */15 * * * *', { name: 'guidance-inquiry-sla' })
  async tick(): Promise<void> {
    // مفتاح الإيقاف عام: والإرشاد مطفأ لا تعمل مهامه أيضاً.
    if (this.running || !(await this.availability.isAvailable())) return;
    this.running = true;
    try {
      const result = await this.run(new Date());
      if (result.escalated || result.breached) this.logger.log(`صُعّد ${result.escalated} سؤالاً، وتجاوز ${result.breached} مهلته`);
    } catch (error) {
      this.logger.error(`تعذّرت مهمة مستوى خدمة الأسئلة: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  async run(now: Date): Promise<{ escalated: number; breached: number }> {
    const holidays = await this.inquiries.holidays();
    let escalated = 0;
    let breached = 0;
    for (const inquiryId of await this.repo.waitingIds()) {
      const result = await this.repo.escalate({ inquiryId, now, holidays });
      if (!result) continue;
      const cycle = result.cycleStartedAt.getTime();
      const data = { inquiryId: result.inquiryId };
      if (result.kind === 'BREACH') {
        breached += 1;
        await this.notifications.notifyAdmins({
          type: 'SYSTEM',
          title: 'سؤال طالب تجاوز مهلة الردّ',
          message: `${result.student.fullName}: ${result.subject} — راجِع المرشد أو عيّن بديلاً.`,
          data,
          dedupeKey: `guidance-inquiry:${result.inquiryId}:breach:${cycle}`,
        });
      } else {
        escalated += 1;
        await this.notifications.notifyAdmins({
          type: 'SYSTEM',
          title: 'سؤال طالب يقترب من مهلة الردّ',
          message: `${result.student.fullName}: ${result.subject}`,
          data,
          dedupeKey: `guidance-inquiry:${result.inquiryId}:escalate:${cycle}`,
        });
      }
      if (result.mentorUserId) {
        await this.notifications
          .create({
            userId: result.mentorUserId,
            type: 'SYSTEM',
            title: result.kind === 'BREACH' ? 'تجاوز سؤال طالبك مهلة الردّ' : 'سؤال طالبك يقترب من مهلة الردّ',
            message: `${result.student.fullName}: ${result.subject}`,
            data,
            dedupeKey: `guidance-inquiry:${result.inquiryId}:${result.kind.toLowerCase()}:${cycle}:${result.mentorUserId}`,
          })
          .catch((error: unknown) => this.logger.warn(String(error)));
      }
    }
    return { escalated, breached };
  }
}
