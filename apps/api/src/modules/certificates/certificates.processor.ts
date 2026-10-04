import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QUEUES } from '@etra/constants';
import { CertificatesService } from './certificates.service';
import { CertificateEligibilityError } from './certificate-eligibility.error';
import {
  CertificateDisabledError,
  RequiredWorkOutstandingError,
} from './required-work.error';

interface GenerateCertificateJob {
  enrollmentId: string;
  studentId: string;
  courseId: string;
}

/** عامل الطابور: يولّد الشهادات عند إتمام الدورة */
@Processor(QUEUES.CERTIFICATE)
export class CertificatesProcessor extends WorkerHost {
  private readonly logger = new Logger(CertificatesProcessor.name);

  constructor(private readonly certificates: CertificatesService) {
    super();
  }

  async process(job: Job<GenerateCertificateJob>): Promise<{ ok: boolean }> {
    this.logger.log(`Processing certificate job ${job.id}`);
    try {
      await this.certificates.generate(job.data);
    } catch (error) {
      if (error instanceof CertificateEligibilityError) return { ok: false };
      // حالة متوقّعة لا عطل: إعادة المحاولة لن تغيّرها، وآخر تسليم مطلوب
      // يُطلق التوليد من جديد.
      if (error instanceof RequiredWorkOutstandingError) {
        this.logger.log(
          `Certificate deferred for enrollment ${job.data.enrollmentId}: ${error.outstanding} required item(s) outstanding`,
        );
        return { ok: false };
      }
      if (error instanceof CertificateDisabledError) {
        this.logger.log(
          `No certificate for enrollment ${job.data.enrollmentId}: bootcamp has certificates turned off`,
        );
        return { ok: false };
      }
      throw error;
    }
    return { ok: true };
  }
}
