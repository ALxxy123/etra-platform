import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { QUEUES } from '@etra/constants';
import { CertificatesService } from './certificates.service';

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
    await this.certificates.generate(job.data);
    return { ok: true };
  }
}
