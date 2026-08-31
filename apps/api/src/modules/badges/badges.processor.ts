import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QUEUES } from '@etra/constants';
import { BadgesService, type BadgeEvent } from './badges.service';

/**
 * عامل الطابور: يقيّم الأوسمة خارج مسار المستخدم حين يوجد Redis.
 *
 * `evaluate` لا ترمي أصلاً (تكتب `ERROR` في التدقيق وتعود)، فالمهمة لا
 * تُعاد إلا حين يفشل شيء أعمق من التقييم نفسه — وذلك ما تريد إعادة محاولته.
 */
@Processor(QUEUES.BADGE)
export class BadgesProcessor extends WorkerHost {
  private readonly logger = new Logger(BadgesProcessor.name);

  constructor(private readonly badges: BadgesService) {
    super();
  }

  async process(job: Job<BadgeEvent>): Promise<{ ok: boolean }> {
    this.logger.log(`تقييم أوسمة ${job.data.eventType} — مهمة ${job.id}`);
    await this.badges.evaluate(job.data);
    return { ok: true };
  }
}
