import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Queue } from 'bullmq';
import { QUEUES } from '@etra/constants';
import { CertificatesService } from './certificates.service';
import { CertificateEligibilityError } from './certificate-eligibility.error';
import {
  CertificateDisabledError,
  RequiredWorkOutstandingError,
} from './required-work.error';

export interface GenerateCertificatePayload {
  enrollmentId: string;
  studentId: string;
  courseId: string;
}

/**
 * يوجّه توليد الشهادة:
 * - مع Redis: يضيف مهمة لطابور BullMQ (معالجة غير متزامنة).
 * - بدون Redis: يولّد الشهادة مباشرةً (synchronously) — يعمل محلياً.
 */
@Injectable()
export class CertificateDispatcher {
  private readonly logger = new Logger(CertificateDispatcher.name);

  constructor(
    private readonly certificates: CertificatesService,
    @Optional()
    @InjectQueue(QUEUES.CERTIFICATE)
    private readonly queue?: Queue,
  ) {}

  async dispatch(payload: GenerateCertificatePayload): Promise<void> {
    if (this.queue) {
      await this.queue.add('generate-certificate', payload, {
        jobId: `certificate-${payload.enrollmentId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: true,
      });
      return;
    }
    // لا Redis → توليد مباشر
    try {
      await this.certificates.generate(payload);
    } catch (err) {
      if (err instanceof CertificateEligibilityError) return;
      if (err instanceof RequiredWorkOutstandingError) {
        this.logger.log(
          `تأجّلت الشهادة: ${err.outstanding} مهمة مطلوبة لم تُسلَّم بعد`,
        );
        return;
      }
      if (err instanceof CertificateDisabledError) {
        this.logger.log('لا شهادة: المعسكر بلا شهادة إتمام');
        return;
      }
      this.logger.error(
        'فشل توليد الشهادة مباشرةً',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}
