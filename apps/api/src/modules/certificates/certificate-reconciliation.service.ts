import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CertificatesService } from './certificates.service';

@Injectable()
export class CertificateReconciliationService {
  private running = false;
  constructor(private readonly certificates: CertificatesService) {}

  @Cron('31 * * * * *', { name: 'certificate-completion-reconciliation' })
  async reconcile() {
    if (this.running) return;
    this.running = true;
    try {
      await this.certificates.reconcile();
    } finally {
      this.running = false;
    }
  }
}
