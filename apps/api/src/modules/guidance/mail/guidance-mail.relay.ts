import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { LifecycleService, type LifecycleIntent } from '../../lifecycle/lifecycle.service';
import { GuidanceAvailabilityService } from '../core/guidance-availability.service';
import { GUIDANCE_NOTICE_PREFIX, RELAY_WINDOW_MS, toMailIntent } from './guidance-mail.rules';
import { GuidanceAccessService } from '../core/guidance-access.service';

const BATCH = 500;

/**
 * ينسخ إشعارات الإرشاد التي تصل الطلاب إلى صندوق رسائل الرحلة (§41): المنصة والبريد قناتان،
 * والإشعار هو المصدر. جدول الإشعارات صندوقٌ صادر — يُكتب في معاملة الحدث نفسها — وهذه
 * المهمة ناقله: لا يستدعي مسارُ عملٍ البريدَ، فلا يُفشله ولا يُبطئه عطل مزوّد.
 *
 * تُعاد بأمان: مفتاح منع التكرار من معرّف الإشعار. والإرسال نفسه في `LifecycleDispatcher`
 * بسجلّه ومحاولاته وتفضيلات المستخدم. المرشد والمشرف يعملان من لوحاتهما فلا يُنسخ لهما.
 */
@Injectable()
export class GuidanceMailRelay {
  private readonly logger = new Logger(GuidanceMailRelay.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: LifecycleService,
    private readonly availability: GuidanceAvailabilityService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  @Cron('20 * * * * *', { name: 'guidance-mail-relay' })
  async tick(): Promise<void> {
    // مفتاح الإيقاف عام: والإرشاد مطفأ لا تعمل مهامه أيضاً. ومحرك الرسائل مطفأ لا صندوق يُكتب فيه.
    if (this.running || this.lifecycle.mode === 'off' || !(await this.availability.isAvailable())) return;
    this.running = true;
    try {
      const queued = await this.run(new Date());
      if (queued) this.logger.log(`نُسخ ${queued} إشعار إرشاد إلى صندوق البريد`);
    } catch (error) {
      this.logger.error(`تعذّر نسخ إشعارات الإرشاد إلى البريد: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }

  /** @returns عدد الرسائل الجديدة فعلاً — ما سبق نسخه يُتجاهل بقيد التفرّد. */
  async run(now: Date): Promise<number> {
    // لا رسائل بأثر رجعي: ما سبق تشغيل المحرك، وما فات أوانه بتعطّل طويل، لا يُرسل.
    const launchedAt = await this.lifecycle.launchedAt();
    const since = new Date(Math.max(launchedAt.getTime(), now.getTime() - RELAY_WINDOW_MS));
    let queued = 0;
    let cursor: string | undefined;
    for (;;) {
      const notices = await this.prisma.notification.findMany({
        where: {
          dedupeKey: { startsWith: GUIDANCE_NOTICE_PREFIX },
          createdAt: { gte: since, lte: now },
          user: { role: 'STUDENT' },
        },
        orderBy: { id: 'asc' },
        take: BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, userId: true, title: true, message: true, dedupeKey: true, data: true },
      });
      const permitted = [];
      for (const notice of notices) {
        if (this.access) {
          const actor = { id: notice.userId, role: 'STUDENT' };
          if (!(await this.access.isVisible(actor))) continue;
          const data = notice.data && typeof notice.data === 'object' ? notice.data as Record<string, unknown> : {};
          if (typeof data.enrollmentId === 'string') {
            try { await this.access.assertEnrollment(actor, data.enrollmentId, true, now); }
            catch (error) { if (error instanceof NotFoundException) continue; throw error; }
          }
        }
        permitted.push(notice);
      }
      const intents = permitted.map(toMailIntent).filter((intent): intent is LifecycleIntent => intent !== null);
      queued += await this.lifecycle.enqueueMany(intents);
      if (notices.length < BATCH) break;
      cursor = notices[notices.length - 1]!.id;
    }
    return queued;
  }
}
