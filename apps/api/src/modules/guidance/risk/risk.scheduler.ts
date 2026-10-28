import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { GUIDANCE_RISK_SEVERITY_LABELS } from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { detectRisks } from './risk-rules';
import { GUIDANCE_RISK_REPOSITORY, type GuidanceRiskRepository, type RecordedFlag } from './risk.repository';
import { GuidanceRiskService } from './risk.service';

const BATCH = 200;

/**
 * كاشف التعثّر (§33): يفحص الاشتراكات النشطة كل ساعة، فيفتح تنبيهاً للحدث الجديد ويحدّث
 * القائم — بلا تنبيه مكرر للحدث نفسه. المرشد مالك الإجراء يُبلَّغ بكل تنبيه، والمشرف بما
 * يحتاج تدخّلاً، والطالب تصله خطوة مساعدة بلا تسمية.
 *
 * تُعاد بأمان: التسجيل تحت قفل الاشتراك، ومفتاح الحدث ومفاتيح الإشعارات تمنع التكرار.
 */
@Injectable()
export class GuidanceRiskScheduler {
  private readonly logger = new Logger(GuidanceRiskScheduler.name);
  private running = false;

  constructor(
    @Inject(GUIDANCE_RISK_REPOSITORY) private readonly repo: GuidanceRiskRepository,
    private readonly risk: GuidanceRiskService,
    private readonly notifications: NotificationsService,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  @Cron('0 20 * * * *', { name: 'guidance-risk-scan' })
  async tick(): Promise<void> {
    // مفتاح الإيقاف عام: والإرشاد مطفأ لا تعمل مهامه أيضاً.
    if (this.running || !(await this.availability.isAvailable())) return;
    this.running = true;
    try {
      const result = await this.run(new Date());
      if (result.opened || result.escalated) this.logger.log(`فُتح ${result.opened} تنبيه تعثّر، وارتفعت درجة ${result.escalated}`);
    } catch (error) {
      this.logger.error(`تعذّرت مهمة كشف التعثّر: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async tellAdmins(flag: RecordedFlag) {
    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: `طالب إرشاد ${GUIDANCE_RISK_SEVERITY_LABELS.HIGH}`,
      message: `${flag.student.fullName}: ${flag.reason}`,
      data: { riskFlagId: flag.flagId },
      dedupeKey: `guidance-risk:${flag.flagId}:high`,
    });
  }

  async run(now: Date): Promise<{ scanned: number; opened: number; escalated: number }> {
    const excluded = await this.risk.excludedDays();
    let scanned = 0;
    let opened = 0;
    let escalated = 0;
    let after: string | null = null;
    for (;;) {
      const batch = await this.repo.candidates({ now, after, take: BATCH });
      for (const candidate of batch) {
        scanned += 1;
        const signals = detectRisks(candidate.facts, now, excluded);
        if (signals.length === 0) continue;
        const result = await this.repo.record({ enrollmentId: candidate.enrollmentId, signals, now });
        opened += result.opened.length;
        escalated += result.escalated.length;
        for (const notice of result.notices) {
          await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
        }
        // المشرف يُبلَّغ بما يحتاج تدخّلاً — عند فتحه بهذه الدرجة أو ارتفاعه إليها، مرة واحدة.
        for (const flag of [...result.opened, ...result.escalated]) {
          if (flag.severity === 'HIGH') await this.tellAdmins(flag);
        }
      }
      if (batch.length < BATCH) break;
      after = batch[batch.length - 1]!.enrollmentId;
    }
    return { scanned, opened, escalated };
  }
}
