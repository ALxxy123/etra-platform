import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Queue } from 'bullmq';
import { QUEUES } from '@etra/constants';
import { BadgesService, type BadgeEvent } from './badges.service';

/**
 * يوجّه تقييم الأوسمة:
 * - مع Redis: مهمة في طابور BullMQ (خارج مسار المستخدم).
 * - بدونه: تقييم مباشر — وهو ما يعمل محلياً وفي الاختبارات، إذ
 *   `REDIS_ENABLED` افتراضه `false`.
 *
 * نفس بنية `CertificateDispatcher` عمداً: لا يوجد `@nestjs/event-emitter` في
 * المستودع، وهذا هو نمط الأحداث المعتمد فيه.
 *
 * ### `dispatch` لا يرمي أبداً
 *
 * كل مُنتِج للأحداث ينادي هذا من داخل مسار حسّاس — إكمال دورة، تسوية دفعة،
 * إنشاء حساب. ووسامٌ لا يُمنح خسارة يسيرة تُصلَح بإعادة التشغيل، أما دفعة
 * تفشل بعد أن دُفع المال فخسارة لا تُصلَح. فالفشل يُبتلع هنا في المصدر، ولا
 * يُترك اعتماداً على أن ينادي كل مُستدعٍ `.catch()`.
 */
@Injectable()
export class BadgeDispatcher {
  private readonly logger = new Logger(BadgeDispatcher.name);

  constructor(
    private readonly badges: BadgesService,
    @Optional()
    @InjectQueue(QUEUES.BADGE)
    private readonly queue?: Queue,
  ) {}

  async dispatch(event: BadgeEvent): Promise<void> {
    try {
      if (this.queue) {
        await this.queue.add('evaluate-badges', event, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
        });
        return;
      }
      await this.badges.evaluate(event);
    } catch (error) {
      this.logger.error(
        `تعذّر إرسال حدث وسام ${event.eventType} للمستخدم ${event.userId}: ${String(error)}`,
      );
    }
  }
}
