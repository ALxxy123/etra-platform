import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DiscordAccessService } from './discord-access.service';
import { DiscordApiClient, describeDiscordError } from './discord-api.client';
import { DISCORD_REPOSITORY, type IDiscordRepository } from './discord.repository';

const PAGE = 100;
const BUDGET_MS = 4 * 60 * 1000;

/**
 * مصالحة دورية — شبكة الأمان لكل ما لا يطلق حدثاً:
 *
 * - **انتهاء مدة الوصول** يُحسب من الوقت وحده، فلا نداء ينزع الدور لحظتها.
 * - إلغاء نشر المعسكر أو حذفه.
 * - مزامنة فورية فشلت (Discord معطّل) ← تُعاد بعد مهلتها.
 *
 * لا نداء Discord إلا حين يختلف السجلّ عن الصلاحية، فالدورة الهادئة قراءات
 * من القاعدة فقط.
 */
@Injectable()
export class DiscordSyncScheduler {
  private readonly logger = new Logger(DiscordSyncScheduler.name);
  private running = false;

  constructor(
    @Inject(DISCORD_REPOSITORY) private readonly repo: IDiscordRepository,
    private readonly access: DiscordAccessService,
    private readonly api: DiscordApiClient,
  ) {}

  /**
   * آخر مستخدم عولج حين انقطعت الدورة السابقة عند سقفها الزمني. الدورة التالية
   * **تستكمل بعده** لا من أول القائمة — وإلا فمع بطء مستمر لا يصل المسح أبداً
   * إلى آخر المستخدمين، ومنهم من انتهى اشتراكه وما زال يحمل الدور.
   * `null` = الدورة السابقة أتمّت القائمة، فتبدأ هذه من أولها.
   *
   * يعيش في ذاكرة العملية: إعادة التشغيل تبدأ المسح من أوله، وهذا آمن (المصالحة
   * متساوية الأثر) — الخطر المُعالَج هو التجويع المتكرّر لا دورة واحدة ضائعة.
   */
  private resumeAfter: string | null = null;
  /** قابل للاستبدال في الاختبارات. */
  clock: () => number = () => Date.now();

  @Cron('13 */10 * * * *', { name: 'discord-role-reconciliation' })
  async reconcileAll(): Promise<void> {
    if (!this.api.isBotConfigured || this.running) return;
    this.running = true;
    const started = this.clock();
    try {
      let cursor = this.resumeAfter;
      for (;;) {
        const userIds = await this.repo.listSyncCandidates(cursor, PAGE);
        for (const userId of userIds) {
          try {
            await this.access.reconcileUser(userId);
          } catch (error) {
            this.logger.error(`مصالحة Discord فشلت للمستخدم ${userId}: ${describeDiscordError(error)}`);
          }
          cursor = userId;
          if (this.clock() - started > BUDGET_MS) {
            this.resumeAfter = cursor;
            this.logger.warn('تجاوزت مصالحة Discord سقفها الزمني — تُستكمل من موضعها في الدورة التالية');
            return;
          }
        }
        if (userIds.length < PAGE) {
          this.resumeAfter = null;
          return;
        }
      }
    } finally {
      this.running = false;
    }
  }

  @Cron('0 20 4 * * *', { name: 'discord-oauth-state-cleanup' })
  async cleanupStates(): Promise<void> {
    await this.repo.deleteOAuthStatesBefore(new Date(Date.now() - 24 * 60 * 60 * 1000));
  }
}
